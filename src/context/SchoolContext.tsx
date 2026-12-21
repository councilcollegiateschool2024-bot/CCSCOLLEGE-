import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  browserPopupRedirectResolver,
  createGoogleProvider,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  DEFAULT_CAMPUS_GEOFENCE_RADIUS_METERS,
  DEFAULT_CAMPUS_MAP_URL,
  evaluateCampusGeofence,
  normalizeCampusRadiusMeters,
  sanitizeCampusMapUrl,
} from '../lib/geofence';
import {
  BOOTSTRAPPED_HEADTEACHER_EMAIL,
  buildAttendanceDocId,
  calculateOverallResult,
  calculateWorkAndOvertime,
  evaluateAttendanceCutoffState,
  extractEducationYear,
  findDuplicateClassSessionRollStudent,
  findLinkedStudentsForProfile,
  formatDateDMY,
  formatDuplicateClassSessionRollError,
  formatTime12h,
  generateSafeId,
  getApplicableAdmissionFee,
  getApplicableMonthlyFee,
  getCachedSchoolLogo,
  getCurrentHHMM,
  getStudentSessionYear,
  getTodayISO,
  compareStudentsByMerit,
  deduplicateAndCanonicalizeResults,
  deduplicateStudentProfiles,
  getStudentRosterSlotKey,
  isMeritEligiblePassed,
  isSameExamBucket,
  isSamePhoneNumber,
  isSchoolHolidayDate,
  makeExamSubjectKey,
  mergeExamResultLists,
  mergeSubjectMarksList,
  normalizeClassNameKey,
  normalizeClearedSubjectKey,
  normalizeExamKey,
  normalizeMarkSystemConfig,
  normalizePhone,
  normalizeSubjectKey,
  normalizeTimeTo24h,
  isBlockedTabassumName,
  parseSafeMarkNumber,
  parseTimeToMinutes,
  phoneToRegistryId,
  resolveAssignedClassTeacher,
  resolveOfficialSubject,
  resolvePreferredPhotoUrl,
  mergeAndRecalculateTabulationResults,
  resolveSchoolLogoUrl,
  sanitizeHeadteacherName,
  sanitizeHeadteacherNameBn,
  sanitizePermanentPhotoUrl,
  SCHOOL_ID,
  SCHOOL_LOGO_URL,
  scoreToGrade,
  setCachedSchoolLogo,
  validateAttendanceScheduleTimes,
} from '../lib/utils';
import {
  getSchoolHolidayInfoForDate,
  sanitizeGovernmentHolidayList,
} from '../lib/governmentHolidays';
import { sanitizeResultPublicationRules } from '../lib/resultPublication';
import {
  buildConsecutiveLateManagementNotice,
  buildConsecutiveLatePersonNotice,
  detectThreeDayConsecutiveLate,
} from '../lib/lateAlarm';
import {
  ALL_SCHOOL_ROLES,
  CCS_NOTIFICATIONS_STORAGE_KEY,
  CCS_SEEN_NOTIFICATION_IDS_KEY,
  isNotificationSeenByUser,
  isNotificationVisibleToUser,
  markAllNotificationsSeenInStore,
  markNotificationSeenInStore,
  mergeNotificationLists,
  NOTIFICATIONS_UPDATED_EVENT,
  readStoredNotifications,
  registerNotificationCloudSink,
  triggerNotification as triggerGlobalNotification,
  writeStoredNotifications,
  type TriggerNotificationInput,
} from '../lib/notificationEngine';
import {
  playNotificationChime,
  unlockNotificationAudio,
} from '../lib/notificationSound';
import {
  ACCOUNT_MATCH_REF_PREFIX,
  detectAccountMatches,
  extractMatchPairKeyFromRef,
  getMatchedFieldLabel,
  markAccountMatchAlerted,
  readAlertedAccountMatches,
  readDismissedAccountMatches,
  saveDismissedAccountMatch,
  type AccountEntityKind,
  type AccountMatchPair,
  type DismissedAccountMatchEntry,
} from '../lib/accountMatchDetector';
import {
  ADMIN_APPROVAL_EVENT_NAME,
  ADMIN_APPROVAL_STORAGE_KEY,
  getAdminApprovalActionLabel,
  getAllowedMarkEntryClasses,
  isDeleteApprovalAction,
  isHeadteacherOnlyApprovalAction,
  loadAdminApprovalRequests,
  mergeAdminApprovalRequests,
  requestAdminApproval,
  saveAdminApprovalRequests,
  type AdminApprovalActionType,
  type AdminApprovalPayload,
  type AdminApprovalRequest,
} from '../lib/adminApproval';
import {
  computeNextCertificateRefNumber,
  findExistingCertificateForStudent,
  getCertificateFixedIssueDateISO,
  normalizeEducationalYear,
} from '../lib/documentExport';
import { DOWNLOAD_TOAST_EVENT } from '../lib/universalDownload';
import { performInPlaceAppUpdate } from '../lib/appVersion';
import {
  getCurrentYYYYMM,
  isValidISODate,
  isValidYYYYMM,
} from '../lib/salaryUtils';

type RecordWithId = { id?: string; uid?: string; updatedAt?: unknown; createdAt?: unknown };

function getRecordStableKey(item: RecordWithId): string {
  return String(item.id || item.uid || '');
}

function getRecordTimestampMs(item: RecordWithId): number {
  const raw = item.updatedAt ?? item.createdAt;
  if (!raw) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof raw === 'object' && raw !== null) {
    const anyTs = raw as { toMillis?: () => number; seconds?: number };
    if (typeof anyTs.toMillis === 'function') {
      try {
        return anyTs.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof anyTs.seconds === 'number') {
      return anyTs.seconds * 1000;
    }
  }
  return 0;
}

/**
 * Compares two record arrays and returns the previous reference if identical,
 * or merges newly added / modified records cleanly without unnecessary React re-renders.
 */
function reconcileListIncremental<T extends RecordWithId>(
  prev: T[],
  incoming: T[],
  opts?: {
    preserveLocalMissing?: boolean;
    deletedIds?: Set<string>;
    explicitlyClearedPhotoIds?: Set<string>;
  }
): T[] {
  const deletedIds = opts?.deletedIds;
  const explicitlyClearedPhotoIds = opts?.explicitlyClearedPhotoIds;
  const filteredIncoming = deletedIds && deletedIds.size > 0
    ? incoming.filter((item) => {
        const key = getRecordStableKey(item);
        return !key || !deletedIds.has(key);
      })
    : incoming;

  if (prev.length === 0 && filteredIncoming.length === 0) return prev;

  const prevByKey = new Map<string, T>();
  for (const item of prev) {
    const key = getRecordStableKey(item);
    if (key) prevByKey.set(key, item);
  }

  // Deduplicate incoming items by stable key (keep newest timestamp if duplicate IDs exist in source)
  const dedupedIncoming: T[] = [];
  const incomingIndexByKey = new Map<string, number>();
  for (const item of filteredIncoming) {
    const key = getRecordStableKey(item);
    if (!key) {
      dedupedIncoming.push(item);
      continue;
    }
    const prevIdx = incomingIndexByKey.get(key);
    if (prevIdx === undefined) {
      incomingIndexByKey.set(key, dedupedIncoming.length);
      dedupedIncoming.push(item);
    } else {
      const existingTs = getRecordTimestampMs(dedupedIncoming[prevIdx]);
      const nextTs = getRecordTimestampMs(item);
      if (nextTs >= existingTs) {
        dedupedIncoming[prevIdx] = item;
      }
    }
  }

  const preservePhotoAcrossUpdate = (existingRec: T, incomingRec: T, key: string): T => {
    const exObj = existingRec as Record<string, unknown>;
    const inObj = incomingRec as Record<string, unknown>;
    if (
      !('avatarUrl' in exObj) &&
      !('photoDataUrl' in exObj) &&
      !('avatarUrl' in inObj) &&
      !('photoDataUrl' in inObj)
    ) {
      return incomingRec;
    }
    const exPhoto = resolvePreferredPhotoUrl(exObj.photoDataUrl, exObj.avatarUrl);
    const inPhoto = resolvePreferredPhotoUrl(inObj.photoDataUrl, inObj.avatarUrl);
    const wasExplicitlyCleared = Boolean(key && explicitlyClearedPhotoIds?.has(key));
    const finalPhoto = inPhoto || (wasExplicitlyCleared ? '' : exPhoto);
    if (!finalPhoto) {
      // Ensure invalid blob: URLs never enter state
      if (
        (typeof inObj.avatarUrl === 'string' && inObj.avatarUrl && !sanitizePermanentPhotoUrl(inObj.avatarUrl)) ||
        (typeof inObj.photoDataUrl === 'string' && inObj.photoDataUrl && !sanitizePermanentPhotoUrl(inObj.photoDataUrl))
      ) {
        return { ...incomingRec, avatarUrl: '', photoDataUrl: '' };
      }
      return incomingRec;
    }
    if (inObj.avatarUrl === finalPhoto && inObj.photoDataUrl === finalPhoto) {
      return incomingRec;
    }
    return {
      ...incomingRec,
      avatarUrl: finalPhoto,
      photoDataUrl: finalPhoto,
    };
  };

  let changed = false;
  const nextItems: T[] = [];
  const seenKeys = new Set<string>();

  for (const rawNextItem of dedupedIncoming) {
    const key = getRecordStableKey(rawNextItem);
    if (key) seenKeys.add(key);
    const existing = key ? prevByKey.get(key) : undefined;
    if (!existing) {
      changed = true;
      nextItems.push(rawNextItem);
      continue;
    }
    const nextItem = preservePhotoAcrossUpdate(existing, rawNextItem, key);
    const existingTs = getRecordTimestampMs(existing);
    const incomingTs = getRecordTimestampMs(nextItem);
    if (opts?.preserveLocalMissing && existingTs > incomingTs && incomingTs > 0) {
      nextItems.push(preservePhotoAcrossUpdate(nextItem, existing, key));
      continue;
    }
    if (existing === nextItem) {
      nextItems.push(existing);
      continue;
    }
    let sameContent = false;
    try {
      sameContent = JSON.stringify(existing) === JSON.stringify(nextItem);
    } catch {
      sameContent = false;
    }
    if (sameContent) {
      nextItems.push(existing);
    } else {
      changed = true;
      nextItems.push(nextItem);
    }
  }

  if (opts?.preserveLocalMissing) {
    for (const oldItem of prev) {
      const key = getRecordStableKey(oldItem);
      if (key && deletedIds?.has(key)) {
        changed = true;
        continue;
      }
      if (!key || !seenKeys.has(key)) {
        nextItems.push(oldItem);
      }
    }
  } else if (nextItems.length !== prev.length) {
    changed = true;
  } else if (!changed) {
    for (let i = 0; i < prev.length; i += 1) {
      if (prev[i] !== nextItems[i]) {
        changed = true;
        break;
      }
    }
  }

  return changed ? nextItems : prev;
}
import {
  ensureInitialMarksWipedAsync,
  ensureInitialMarksWipedSync,
  getDeletedAccountIdsSync,
  getExplicitDeletedIdsSync,
  getIndexedDbDeletedAccountIds,
  getIndexedDbExplicitDeletedIds,
  getIndexedDbMarkSystem,
  getAvatarMediaStorageKey,
  getIndexedDbProfileMedia,
  getIndexedDbResults,
  getIndexedDbSchoolSettings,
  getIndexedDbSchoolSnapshot,
  getLocalMarkSystemSync,
  getLocalProfileMediaSync,
  getLocalResultsSync,
  getLocalSchoolSettingsSync,
  getLocalSchoolSnapshotSync,
  getMergedProfileMediaAsync,
  getProfileMediaEntryForId,
  MARKS_WIPE_VERSION,
  persistMarkSystemLocally,
  persistProfileMediaLocally,
  persistResultsLocally,
  persistSchoolSettingsLocally,
  persistSchoolSnapshotLocally,
  pickNewestMarkSystem,
  recordDeletedAccountIdsLocally,
  recordExplicitDeletionLocally,
  removeExplicitDeletionIdsLocally,
  saveProfilePhotoLocally,
  type PermanentProfileMediaMap,
} from '../lib/markSystemStorage';
import {
  autoRestoreFromDriveApi,
  changePasswordApi,
  fetchSchoolStateApi,
  fetchSession,
  loginWithMobileApi,
  logoutApi,
  mirrorMergedSnapshotToLocalAuthStore,
  registerWithMobileApi,
  restoreInitialBackupApi,
  runLocalAuthStartupMigration,
  runSchoolActionApi,
  switchSiblingAccountApi,
  syncCredentialsApi,
  type LoginMobileResponse,
} from '../lib/authApi';
import {
  buildDeterministicMarkDocId,
  buildDeterministicResultDocId,
  deduplicateSchoolSnapshot,
  diffAndMergeDriveSnapshots,
  mergeAtomicMarksIntoResults,
  type CloudSnapshotCollections,
  type SubjectMarkCloudDoc,
} from '../lib/cloudSync';
import {
  findLinkedStaffForUser,
  findLinkedUserForStaff,
  findLinkedUserForStudent,
} from '../lib/performance';
import {
  ensureUniqueRecordIds,
  generateUniqueStudentId,
  syncStudentSiblingIds,
} from '../lib/siblings';
import {
  backupHasMeaningfulRecords,
  DEFAULT_GOOGLE_DRIVE_BACKUP_URL,
  fetchBackupFromGoogleDrive,
  getGdrivePendingSync,
  getStoredGdriveLastSyncAt,
  getStoredGdriveUrl,
  hasAutoRestoreAttempted,
  hasLocalDbSnapshot,
  isValidGoogleDriveWebhookUrl,
  markAutoRestoreAttempted,
  MASTER_DRIVE_BACKUP_FILE_NAME,
  MASTER_DRIVE_SYNC_FOLDER_NAME,
  parseBackupSnapshot,
  pushBackupToGoogleDrive,
  resolveEffectiveGdriveUrl,
  saveLocalDbSnapshot,
  setGdrivePendingSync,
  setStoredGdriveLastSyncAt,
  setStoredGdriveUrl,
} from '../lib/googleDriveSync';
import { clearPasswordChangeLocally, persistPasswordChangeLocally } from '../lib/credentialPersistence';
import {
  fmtDigits,
  getSavedUiLanguage,
  localizeToastMessage,
  saveUiLanguage,
  type AppLang,
} from '../lib/i18n';
import {
  createDefaultMarkSystem,
  type AdmissionRecord,
  type AttendanceRecord,
  type CertificateRecord,
  type ClassSubjectMarkRule,
  type CloudSyncStatus,
  type EntityProfileTarget,
  type ExamResultRecord,
  type ExamRoutineDateRow,
  type ExamRoutineRecord,
  type ExamScheduleDates,
  type ExamScheduleRecord,
  type FeeReceiptRecord,
  type LeaveRecord,
  type MarkSystemConfig,
  type MasterExamRoutineRecord,
  type NoticeRecord,
  type NotificationRecord,
  type PhoneRegistryRecord,
  type SalaryTransactionType,
  type SchoolExpenseCategory,
  type SchoolExpenseRecord,
  type SchoolSettings,
  type SiblingAccountSummary,
  type StaffMember,
  type StudentExtraDueItem,
  type StudentPromotionTransferItem,
  type StudentRecord,
  type SubjectMark,
  type TeacherSalaryTransaction,
  type UserProfile,
  type UserRole,
} from '../types';
import { getDayNameFromISO, sortRoutineRows } from '../lib/examRoutineUtils';

export interface SessionAuthUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  emailVerified: boolean;
  provider: 'mobile' | 'google';
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  schoolName: 'Council Collegiate School and College',
  schoolNameBn: 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
  eiin: '',
  schoolCode: '491957',
  emisCode: '0070240143',
  isActiveStatus: true,
  teachingApproved: true,
  division: '',
  divisionBn: '',
  district: 'Thakurgaon',
  districtBn: 'ঠাকুরগাঁও',
  upazila: 'Ranishankail',
  upazilaBn: 'রানীসংকৈল',
  cluster: 'Kadihat',
  clusterBn: 'কাদিহাট',
  unionWard: 'Council Bazar',
  unionWardBn: 'কাউন্সিল বাজার',
  schoolType: 'Kindergarten',
  schoolTypeBn: 'কিন্ডারগার্টেন',
  schoolGrade: 'Not Applicable',
  schoolGradeBn: 'প্রযোজ্য নয়',
  approvedPosts: 8,
  vacantPosts: 0,
  reservedPosts: 0,
  isModelSchool: false,
  establishedYear: '2024',
  address: 'Council Bazar, Ranishankail, Thakurgaon',
  schoolLogoUrl: SCHOOL_LOGO_URL,
  language: 'en',
  academicSession: '2026',
  defaultMonthlyFee: 1500,
  defaultExamFee: 600,
  schoolLat: 25.8856,
  schoolLng: 88.2672,
  geofenceRadiusMeters: DEFAULT_CAMPUS_GEOFENCE_RADIUS_METERS,
  campusMapUrl: DEFAULT_CAMPUS_MAP_URL,
  attendanceStartTime: '08:00',
  lateThresholdTime: '08:30',
  standardOutTime: '14:00',
  attendanceCutoffTime: '10:30',
  attendanceCutoffEnabled: true,
  schoolHolidays: [],
  governmentHolidays: [],
  governmentHolidaysCustomizedYears: [],
  resultPublications: [],
  overtimeEnabled: false,
  headteacherName: 'Md. Sohel Rana',
  headteacherNameBn: 'মোঃ সোহেল রানা',
  headteacherSignature: '',
  smsProvider: 'SMSGat',
  smsSenderId: 'CCS&C',
  smsApiUrl: 'https://api.smsgat.com/v1/send',
  smsAutoAttendance: true,
  smsAutoFees: true,
  smsAutoNotice: false,
  googleDriveBackupUrl: DEFAULT_GOOGLE_DRIVE_BACKUP_URL,
  schoolId: SCHOOL_ID,
};

interface SchoolContextValue {
  authUser: SessionAuthUser | null;
  authLoading: boolean;
  authSigningIn: boolean;
  needsInitialSetup: boolean;
  canInitialRestore: boolean;
  currentProfile: UserProfile | null;
  effectiveRole: UserRole;
  rolePreview: UserRole | null;
  setRolePreview: (role: UserRole | null) => void;
  language: AppLang;
  setLanguage: (lang: AppLang) => void;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  users: UserProfile[];
  students: StudentRecord[];
  linkedStudents: StudentRecord[];
  linkedStudent: StudentRecord | null;
  siblingAccounts: SiblingAccountSummary[];
  familySiblings: SiblingAccountSummary[];
  staff: StaffMember[];
  attendance: AttendanceRecord[];
  notices: NoticeRecord[];
  admissions: AdmissionRecord[];
  examRoutines: ExamRoutineRecord[];
  examRoutineSheets: MasterExamRoutineRecord[];
  examSchedules: ExamScheduleRecord[];
  results: ExamResultRecord[];
  fees: FeeReceiptRecord[];
  teacherSalaries: TeacherSalaryTransaction[];
  schoolExpenses: SchoolExpenseRecord[];
  leaves: LeaveRecord[];
  certificates: CertificateRecord[];
  notifications: NotificationRecord[];
  adminApprovalRequests: AdminApprovalRequest[];
  phoneRegistry: PhoneRegistryRecord[];
  toasts: ToastItem[];
  pushToast: (type: ToastItem['type'], message: string) => void;
  dismissToast: (id: string) => void;
  loginWithMobile: (input: {
    phoneCode: string;
    phoneNumber: string;
    password: string;
    targetUid?: string;
  }) => Promise<LoginMobileResponse>;
  switchSiblingAccount: (targetUid: string) => Promise<void>;
  registerWithMobile: (input: {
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
    presentAddress?: UserProfile['presentAddress'];
    permanentAddress?: UserProfile['permanentAddress'];
    sameAsPresentAddress?: boolean;
    identityDocType?: UserProfile['identityDocType'];
    identityDoc?: UserProfile['identityDoc'];
    fatherNidDoc?: UserProfile['fatherNidDoc'];
    motherNidDoc?: UserProfile['motherNidDoc'];
    nidDocuments?: UserProfile['nidDocuments'];
    academicCertificates?: UserProfile['academicCertificates'];
    trainingCertificates?: UserProfile['trainingCertificates'];
    avatarUrl?: string;
    signatureDataUrl?: string;
  }) => Promise<{ pendingApproval: boolean; message: string }>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (input: {
    currentPassword?: string;
    otpResetToken?: string;
    newPassword: string;
    confirmNewPassword: string;
  }) => Promise<string>;
  saveSettings: (patch: Partial<SchoolSettings>) => Promise<void>;
  markSystem: MarkSystemConfig;
  saveMarkSystem: (config: MarkSystemConfig, options?: { toastMessage?: string }) => Promise<void>;
  saveSubjectMarkRule: (className: string, rule: ClassSubjectMarkRule) => Promise<void>;
  saveExamSubjectMarkRule: (input: {
    examName: string;
    className: string;
    subjectName: string;
    fullMarks: number;
    passMarks: number;
    writtenMarks?: number;
    oralMarks?: number;
    practicalMarks?: number;
  }) => Promise<void>;
  updateOwnProfile: (patch: Partial<UserProfile> & { newPassword?: string }) => Promise<void>;
  updateUserAccount: (
    userId: string,
    patch: Partial<UserProfile> & { newPassword?: string }
  ) => Promise<void>;
  markHeadteacherResigned: (resignationDate: string, resignationReason?: string) => Promise<void>;
  transferHeadteacherRole: (targetUserId: string) => Promise<void>;
  rejectAndDeleteUser: (user: UserProfile) => Promise<void>;
  addStudent: (input: Omit<StudentRecord, 'id' | 'schoolId' | 'ownerId' | 'createdAt' | 'updatedAt' | 'normalizedPhone' | 'qrCodeValue'>) => Promise<void>;
  updateStudent: (studentId: string, patch: Partial<StudentRecord>) => Promise<void>;
  archiveStudentToStore: (student: StudentRecord, reason?: string) => Promise<void>;
  restoreStudentFromStore: (student: StudentRecord) => Promise<void>;
  deleteStudent: (student: StudentRecord) => Promise<void>;
  restoreHiddenClassStudents: (
    className: string,
    targetSession?: string
  ) => Promise<{
    restoredCount: number;
    normalizedSessionCount: number;
    reactivatedCount: number;
    totalVisibleInSession: number;
    otherSessionCount: number;
    pendingAdmissionsCount: number;
    archivedCount: number;
  }>;
  promoteStudents: (studentIds: string[], targetClass: string, targetSession: string) => Promise<void>;
  applyPromotionDemotion: (params: {
    mode: 'promote' | 'demote';
    updates: StudentPromotionTransferItem[];
    existingTargetRollUpdates?: Array<{ studentId: string; newRollNumber: string }>;
  }) => Promise<void>;
  addStaff: (input: Omit<StaffMember, 'id' | 'schoolId' | 'ownerId' | 'createdAt' | 'updatedAt' | 'normalizedPhone' | 'qrCodeValue'>) => Promise<void>;
  updateStaff: (staffId: string, patch: Partial<StaffMember>) => Promise<void>;
  archiveStaffToStore: (member: StaffMember, reason?: string) => Promise<void>;
  restoreStaffFromStore: (member: StaffMember) => Promise<void>;
  deleteStaff: (member: StaffMember) => Promise<void>;
  markStudentAttendance: (
    student: StudentRecord,
    date: string,
    status: AttendanceRecord['status'],
    geo?: { lat: number; lng: number; distanceMeters?: number; withinGeofence?: boolean }
  ) => Promise<void>;
  markStaffCheckIn: (
    memberId: string,
    memberName: string,
    roleType: string,
    lat: number,
    lng: number,
    distanceMeters: number,
    withinGeofence: boolean
  ) => Promise<void>;
  markStaffCheckOut: (
    record: AttendanceRecord,
    lat?: number,
    lng?: number,
    distanceMeters?: number,
    withinGeofence?: boolean
  ) => Promise<void>;
  markBypassPresent: (input: {
    targetType: 'student' | 'staff';
    targetId: string;
    targetName: string;
    date: string;
    bypassReason: string;
    className?: string;
    rollNumber?: string;
    roleType?: string;
  }) => Promise<void>;
  createNotice: (input: {
    title: string;
    body: string;
    category: string;
    attachmentLabel?: string;
    priority: NoticeRecord['priority'];
    isPinned?: boolean;
  }) => Promise<void>;
  toggleArchiveNotice: (notice: NoticeRecord) => Promise<void>;
  updateNotice: (
    noticeId: string,
    patch: {
      title?: string;
      body?: string;
      category?: string;
      attachmentLabel?: string;
      priority?: NoticeRecord['priority'];
      isPinned?: boolean;
    }
  ) => Promise<void>;
  togglePinNotice: (notice: NoticeRecord) => Promise<void>;
  deleteNotice: (noticeId: string) => Promise<void>;
  togglePostLike: (postType: 'notice' | 'exam_routine', postId: string) => Promise<void>;
  submitAdmission: (input: {
    applicantName: string;
    applicantNameBn?: string;
    fatherName?: string;
    fatherNameBn?: string;
    motherName?: string;
    motherNameBn?: string;
    birthCertificateNo?: string;
    fatherNidNo?: string;
    motherNidNo?: string;
    studentPhotoUrl?: string;
    appliedClass: string;
    guardianName: string;
    guardianNameBn?: string;
    guardianType?: AdmissionRecord['guardianType'];
    guardianRelation?: string;
    guardianPhoneCode?: string;
    guardianPhoneNumber?: string;
    phoneCode: string;
    phoneNumber: string;
    previousSchool?: string;
    previousClass?: string;
    previousRoll?: string;
    dateOfBirth?: string;
    gender?: string;
    address?: string;
    presentAddress?: AdmissionRecord['presentAddress'];
    permanentAddress?: AdmissionRecord['permanentAddress'];
    sameAsPresentAddress?: boolean;
    identityDocType?: AdmissionRecord['identityDocType'];
    identityDoc?: AdmissionRecord['identityDoc'];
    fatherNidDoc?: AdmissionRecord['fatherNidDoc'];
    motherNidDoc?: AdmissionRecord['motherNidDoc'];
    nidDocuments?: AdmissionRecord['nidDocuments'];
    admissionFeeAmount?: number;
    admissionFeePaidAmount?: number;
    admissionFeeStatus?: AdmissionRecord['admissionFeeStatus'];
    dafEnabled?: boolean;
    customAdmissionFee?: number | null;
    dmfEnabled?: boolean;
    customMonthlyFee?: number | null;
    admissionType?: AdmissionRecord['admissionType'];
    admissionYear?: string;
    verificationStatus?: AdmissionRecord['verificationStatus'];
    verificationMismatches?: AdmissionRecord['verificationMismatches'];
    verificationSummary?: string;
    verificationCheckedAt?: string;
  }) => Promise<AdmissionRecord | void>;
  updateAdmission: (
    admissionId: string,
    patch: Partial<
      Pick<
        AdmissionRecord,
        | 'applicantName'
        | 'applicantNameBn'
        | 'fatherName'
        | 'fatherNameBn'
        | 'motherName'
        | 'motherNameBn'
        | 'birthCertificateNo'
        | 'fatherNidNo'
        | 'motherNidNo'
        | 'appliedClass'
        | 'admissionYear'
        | 'guardianName'
        | 'guardianNameBn'
        | 'guardianType'
        | 'guardianRelation'
        | 'guardianPhoneCode'
        | 'guardianPhoneNumber'
        | 'dateOfBirth'
        | 'gender'
        | 'previousSchool'
        | 'previousClass'
        | 'previousRoll'
        | 'admissionFeeAmount'
        | 'admissionFeePaidAmount'
        | 'admissionFeeStatus'
        | 'address'
      >
    > & { markResolved?: boolean }
  ) => Promise<void>;
  approveAdmission: (
    admission: AdmissionRecord,
    options?: {
      rollNumber?: string;
      section?: string;
      session?: string;
      overrideReason?: string;
      admissionFeeAmount?: number;
      admissionFeeDiscount?: number;
      discountNote?: string;
      admissionFeePaidAmount?: number;
      admissionFeeStatus?: AdmissionRecord['admissionFeeStatus'];
      paymentMethod?: FeeReceiptRecord['paymentMethod'];
    }
  ) => Promise<{ receipt?: FeeReceiptRecord } | void>;
  rejectAndDeleteAdmission: (admission: AdmissionRecord) => Promise<void>;
  syncMarksheetSnapshot: (result: ExamResultRecord) => Promise<void>;
  addExamRoutine: (input: Omit<ExamRoutineRecord, 'id' | 'createdBy' | 'schoolId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  deleteExamRoutine: (id: string) => Promise<void>;
  saveExamRoutineSheet: (input: {
    id?: string;
    examKey: string;
    examName: string;
    session?: string;
    startTime: string;
    endTime: string;
    rows: ExamRoutineDateRow[];
    submitForApproval?: boolean;
  }) => Promise<MasterExamRoutineRecord>;
  approveExamRoutineSheet: (
    sheetId: string,
    edited?: { startTime?: string; endTime?: string; rows?: ExamRoutineDateRow[] }
  ) => Promise<void>;
  rejectExamRoutineSheet: (sheetId: string) => Promise<void>;
  deleteExamRoutineSheet: (sheetId: string) => Promise<void>;
  saveExamSchedule: (input: {
    id?: string;
    examKey: string;
    examName: string;
    session?: string;
    dates: ExamScheduleDates;
  }) => Promise<{ stage: 'pending_headteacher' | 'pending_admin' }>;
  approveExamScheduleInitial: (scheduleId: string, editedDates?: ExamScheduleDates) => Promise<void>;
  approveExamScheduleChange: (scheduleId: string) => Promise<void>;
  rejectExamSchedule: (scheduleId: string) => Promise<void>;
  saveExamResult: (input: {
    id?: string;
    examName: string;
    session: string;
    className: string;
    studentId: string;
    studentName: string;
    rollNumber: string;
    subjects: SubjectMark[];
    published: boolean;
  }) => Promise<void>;
  saveSubjectMarksBatch: (input: {
    examName: string;
    session?: string;
    className: string;
    subjectCode: string;
    subject: string;
    fullMarks: number;
    passMarks: number;
    writtenFull: number;
    oralFull: number;
    practicalFull: number;
    entries: Array<{
      studentId: string;
      studentName: string;
      rollNumber: string;
      writtenMarks: number;
      oralMarks: number;
      practicalMarks: number;
      obtainedMarks: number;
      grade: string;
      gpa: number;
    }>;
    clearStudentIds?: string[];
  }) => Promise<number>;
  collectFee: (input: {
    studentId: string;
    studentName: string;
    className: string;
    rollNumber?: string;
    feeType: string;
    month?: string;
    session?: string;
    amount: number;
    discountApplied?: number;
    discountNote?: string;
    paymentMethod: FeeReceiptRecord['paymentMethod'];
    notes?: string;
  }) => Promise<FeeReceiptRecord>;
  updateFee: (
    feeId: string,
    patch: {
      feeType?: string;
      month?: string;
      amount?: number;
      paymentMethod?: FeeReceiptRecord['paymentMethod'];
      notes?: string;
    }
  ) => Promise<void>;
  deleteFee: (feeId: string) => Promise<void>;
  addStudentExtraDue: (
    studentId: string,
    input: { amount: number; note: string; educationYear?: string }
  ) => Promise<void>;
  removeStudentExtraDue: (studentId: string, dueId: string) => Promise<void>;
  updateStaffMonthlySalary: (
    staffId: string,
    monthlySalary: number,
    salaryStartMonth?: string
  ) => Promise<void>;
  markStaffResigned: (
    staffId: string,
    resignationDate: string,
    resignationReason?: string
  ) => Promise<void>;
  reactivateResignedStaff: (staffId: string) => Promise<void>;
  recordTeacherSalary: (input: {
    staffId: string;
    type: SalaryTransactionType;
    salaryMonth: string;
    amount: number;
    advanceAdjusted?: number;
    paymentMethod: TeacherSalaryTransaction['paymentMethod'];
    paymentDate: string;
    notes?: string;
  }) => Promise<TeacherSalaryTransaction>;
  deleteTeacherSalary: (salaryId: string) => Promise<void>;
  addSchoolExpense: (input: {
    category: SchoolExpenseCategory;
    title: string;
    recipientName?: string;
    staffId?: string;
    periodMonth?: string;
    expenseDate: string;
    amount: number;
    paymentMethod: SchoolExpenseRecord['paymentMethod'];
    notes?: string;
    linkedSalaryId?: string;
  }) => Promise<SchoolExpenseRecord>;
  updateSchoolExpense: (
    expenseId: string,
    patch: {
      category?: SchoolExpenseCategory;
      title?: string;
      recipientName?: string;
      staffId?: string;
      periodMonth?: string;
      expenseDate?: string;
      amount?: number;
      paymentMethod?: SchoolExpenseRecord['paymentMethod'];
      notes?: string;
    }
  ) => Promise<void>;
  deleteSchoolExpense: (expenseId: string) => Promise<void>;
  submitLeave: (input: {
    leaveMode: LeaveRecord['leaveMode'];
    startDate: string;
    endDate: string;
    days: number;
    hours: number;
    reason: string;
  }) => Promise<void>;
  approveLeave: (leave: LeaveRecord) => Promise<void>;
  rejectAndDeleteLeave: (leave: LeaveRecord) => Promise<void>;
  issueCertificate: (input: {
    certType: CertificateRecord['certType'];
    student: StudentRecord;
    educationalYear?: string;
    issueDate?: string;
    remarks: string;
    includeResult?: boolean;
    gpa?: string;
    examName?: string;
  }) => Promise<CertificateRecord>;
  triggerNotification: (input: TriggerNotificationInput) => NotificationRecord;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: (targetIds?: string[]) => Promise<void>;
  submitLateAlarmReason: (notificationId: string, reason: string) => Promise<void>;
  submitAdminApprovalRequest: (input: {
    actionType: AdminApprovalActionType;
    targetId: string;
    details: string;
    payload?: AdminApprovalPayload;
  }) => Promise<AdminApprovalRequest>;
  approveAdminApprovalRequest: (
    requestId: string
  ) => Promise<{ receipt?: FeeReceiptRecord } | void>;
  rejectAdminApprovalRequest: (requestId: string) => Promise<void>;
  exportSchoolBackup: () => string;
  restoreSchoolBackup: (jsonString: string) => Promise<void>;
  cloudSyncStatus: CloudSyncStatus;
  cloudLastSyncAt: string;
  cloudSyncError: string;
  autoRestoringFromDrive: boolean;
  isOnline: boolean;
  saveAndTestGoogleDriveSync: (url: string) => Promise<void>;
  syncNowToGoogleDrive: () => Promise<void>;
  restoreFromGoogleDrive: (urlOverride?: string) => Promise<void>;
  isRefreshingAppData: boolean;
  homeSyncStatus: 'idle' | 'syncing' | 'synced';
  appUpdateStatus: 'idle' | 'checking' | 'updated';
  lastSyncedAt: string;
  marksSyncing: boolean;
  syncLiveMarksNow: (opts?: { force?: boolean }) => Promise<void>;
  syncLatestChanges: (opts?: {
    silentToast?: boolean;
    source?: 'home' | 'update' | 'pull' | 'auto';
  }) => Promise<void>;
  refreshAppData: (opts?: {
    silentToast?: boolean;
    source?: 'home' | 'update' | 'pull' | 'auto';
  }) => Promise<void>;
  checkAndApplyAppUpdate: () => Promise<void>;
  activeEntityProfile: EntityProfileTarget | null;
  openEntityProfile: (target: EntityProfileTarget) => void;
  closeEntityProfile: () => void;
  accountMatchPairs: AccountMatchPair[];
  activeAccountMatchPairKey: string | null;
  openAccountMatchReview: (pairKey: string) => void;
  closeAccountMatchReview: () => void;
  keepBothMatchedAccounts: (pairKey: string) => Promise<void>;
  manualMergeOrRemoveDuplicateAccount: (input: {
    mode: 'merge' | 'remove';
    keep: { kind: AccountEntityKind; id: string };
    remove: { kind: AccountEntityKind; id: string };
    confirmedByHeadteacher: boolean;
  }) => Promise<void>;
}

const SchoolContext = createContext<SchoolContextValue | null>(null);

export const SchoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [mobileUser, setMobileUser] = useState<UserProfile | null>(null);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [canInitialRestore, setCanInitialRestore] = useState<boolean>(() => !hasLocalDbSnapshot());
  const [sessionChecked, setSessionChecked] = useState(false);
  const [firebaseChecked, setFirebaseChecked] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authSigningIn, setAuthSigningIn] = useState(false);
  const signingInRef = useRef(false);
  const seedingRef = useRef(false);
  const [currentProfile, setCurrentProfile] = useState<UserProfile | null>(null);
  const [rolePreview, setRolePreview] = useState<UserRole | null>(null);
  const [settings, setSettings] = useState<SchoolSettings>(() => {
    const cached = getLocalSchoolSettingsSync();
    const cachedGdriveUrl = resolveEffectiveGdriveUrl(cached?.googleDriveBackupUrl);
    const cachedLastSync = cached?.googleDriveLastSyncAt || getStoredGdriveLastSyncAt();
    return {
      ...DEFAULT_SCHOOL_SETTINGS,
      ...(cached || {}),
      googleDriveBackupUrl: cachedGdriveUrl,
      googleDriveLastSyncAt: cachedLastSync,
      schoolLogoUrl: cached?.schoolLogoUrl || getCachedSchoolLogo(),
      markSystem: getLocalMarkSystemSync() || cached?.markSystem || createDefaultMarkSystem(),
    };
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [autoRestoringFromDrive, setAutoRestoringFromDrive] = useState(false);
  const [cloudLastSyncAt, setCloudLastSyncAt] = useState<string>(() => {
    const cached = getLocalSchoolSettingsSync();
    return cached?.googleDriveLastSyncAt || getStoredGdriveLastSyncAt() || '';
  });
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>(() => {
    const cached = getLocalSchoolSettingsSync();
    const hasUrl = Boolean(resolveEffectiveGdriveUrl(cached?.googleDriveBackupUrl));
    if (!hasUrl) return 'idle';
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
    if (getGdrivePendingSync()) return 'offline';
    return cached?.googleDriveLastSyncAt || getStoredGdriveLastSyncAt() ? 'synced' : 'idle';
  });
  const [cloudSyncError, setCloudSyncError] = useState<string>('');
  const [isRefreshingAppData, setIsRefreshingAppData] = useState(false);
  const [homeSyncStatus, setHomeSyncStatus] = useState<'idle' | 'syncing' | 'synced'>('idle');
  const [appUpdateStatus, setAppUpdateStatus] = useState<'idle' | 'checking' | 'updated'>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [marksSyncing, setMarksSyncing] = useState(false);
  const refreshInFlightRef = useRef(false);
  const appUpdateInFlightRef = useRef(false);
  const homeSyncResetTimerRef = useRef<number | null>(null);
  const appUpdateResetTimerRef = useRef<number | null>(null);
  const lastLiveSyncAtRef = useRef<number>(0);
  const syncHydratedRef = useRef(false);
  const lastSyncedFingerprintRef = useRef<string>('');
  const suppressAutoSyncUntilRef = useRef<number>(0);
  const syncInFlightRef = useRef(false);
  const marksBatchWriteInFlightRef = useRef(false);
  const latestSnapshotRef = useRef<string>('');
  const latestFingerprintRef = useRef<string>('');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [siblingAccounts, setSiblingAccounts] = useState<SiblingAccountSummary[]>([]);
  const [familySiblings, setFamilySiblings] = useState<SiblingAccountSummary[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [notices, setNotices] = useState<NoticeRecord[]>([]);
  const [admissions, setAdmissions] = useState<AdmissionRecord[]>([]);
  const [examRoutines, setExamRoutines] = useState<ExamRoutineRecord[]>([]);
  const [examRoutineSheets, setExamRoutineSheets] = useState<MasterExamRoutineRecord[]>([]);
  const [examSchedules, setExamSchedules] = useState<ExamScheduleRecord[]>([]);
  const [results, setResults] = useState<ExamResultRecord[]>(() => getLocalResultsSync());
  const [atomicMarks, setAtomicMarks] = useState<SubjectMarkCloudDoc[]>([]);
  const [fees, setFees] = useState<FeeReceiptRecord[]>([]);
  const [teacherSalaries, setTeacherSalaries] = useState<TeacherSalaryTransaction[]>([]);
  const [schoolExpenses, setSchoolExpenses] = useState<SchoolExpenseRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveRecord[]>([]);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>(() =>
    readStoredNotifications()
  );
  const [adminApprovalRequests, setAdminApprovalRequests] = useState<AdminApprovalRequest[]>(() =>
    loadAdminApprovalRequests()
  );
  const [phoneRegistry, setPhoneRegistry] = useState<PhoneRegistryRecord[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeEntityProfile, setActiveEntityProfile] = useState<EntityProfileTarget | null>(null);
  const openEntityProfile = useCallback((target: EntityProfileTarget) => {
    setActiveEntityProfile(target);
  }, []);
  const closeEntityProfile = useCallback(() => {
    setActiveEntityProfile(null);
  }, []);
  const [dismissedAccountMatches, setDismissedAccountMatches] = useState<
    Record<string, DismissedAccountMatchEntry>
  >(() => readDismissedAccountMatches());
  const [activeAccountMatchPairKey, setActiveAccountMatchPairKey] = useState<string | null>(null);
  const openAccountMatchReview = useCallback((pairKey: string) => {
    const clean = String(pairKey || '').trim();
    if (clean) setActiveAccountMatchPairKey(clean);
  }, []);
  const closeAccountMatchReview = useCallback(() => {
    setActiveAccountMatchPairKey(null);
  }, []);

  const isMobileMode = Boolean(mobileUser);
  const authLoading = !sessionChecked || (!mobileUser && !firebaseChecked);

  const mobileUid = mobileUser?.uid || '';
  const mobileDisplayName = mobileUser?.fullName || '';
  const mobileEmailOrPhone = mobileUser?.email || mobileUser?.normalizedPhone || null;
  const fbUid = firebaseUser?.uid || '';
  const fbDisplayName = firebaseUser?.displayName || null;
  const fbEmail = firebaseUser?.email || null;
  const fbEmailVerified = Boolean(firebaseUser?.emailVerified);

  const authUser: SessionAuthUser | null = useMemo(() => {
    if (mobileUid) {
      return {
        uid: mobileUid,
        displayName: mobileDisplayName,
        email: mobileEmailOrPhone,
        emailVerified: true,
        provider: 'mobile',
      };
    }
    if (fbUid) {
      return {
        uid: fbUid,
        displayName: fbDisplayName,
        email: fbEmail,
        emailVerified: fbEmailVerified,
        provider: 'google',
      };
    }
    return null;
  }, [
    fbDisplayName,
    fbEmail,
    fbEmailVerified,
    fbUid,
    mobileDisplayName,
    mobileEmailOrPhone,
    mobileUid,
  ]);

  const authUserUidRef = useRef<string>(authUser?.uid || 'anon');
  authUserUidRef.current = authUser?.uid || 'anon';

  const isMobileModeRef = useRef<boolean>(isMobileMode);
  isMobileModeRef.current = isMobileMode;

  const profileMediaCacheRef = useRef<PermanentProfileMediaMap>(getLocalProfileMediaSync());
  const explicitlyClearedPhotoIdsRef = useRef<Set<string>>(new Set());

  // Hydrate full profile photo cache from IndexedDB (including individual `avatar_${id}` keys) + localStorage on startup
  useEffect(() => {
    let active = true;
    void getMergedProfileMediaAsync()
      .then((merged) => {
        if (!active || !merged || Object.keys(merged).length === 0) return;
        profileMediaCacheRef.current = merged;
        setCurrentProfile((prev) => {
          if (!prev) return prev;
          const currentPhoto = resolvePreferredPhotoUrl(prev.photoDataUrl, prev.avatarUrl);
          if (currentPhoto) {
            return prev.photoDataUrl === currentPhoto && prev.avatarUrl === currentPhoto
              ? prev
              : { ...prev, avatarUrl: currentPhoto, photoDataUrl: currentPhoto };
          }
          const saved =
            getProfileMediaEntryForId(merged, prev.uid) ||
            getProfileMediaEntryForId(merged, prev.id);
          const savedPhoto = resolvePreferredPhotoUrl(saved?.photoDataUrl, saved?.avatarUrl);
          if (savedPhoto) {
            return { ...prev, avatarUrl: savedPhoto, photoDataUrl: savedPhoto };
          }
          return prev;
        });
        setMobileUser((prev) => {
          if (!prev) return prev;
          const currentPhoto = resolvePreferredPhotoUrl(prev.photoDataUrl, prev.avatarUrl);
          if (currentPhoto) {
            return prev.photoDataUrl === currentPhoto && prev.avatarUrl === currentPhoto
              ? prev
              : { ...prev, avatarUrl: currentPhoto, photoDataUrl: currentPhoto };
          }
          const saved =
            getProfileMediaEntryForId(merged, prev.uid) ||
            getProfileMediaEntryForId(merged, prev.id);
          const savedPhoto = resolvePreferredPhotoUrl(saved?.photoDataUrl, saved?.avatarUrl);
          if (savedPhoto) {
            return { ...prev, avatarUrl: savedPhoto, photoDataUrl: savedPhoto };
          }
          return prev;
        });
        setStudents((prev) => {
          let changed = false;
          const next = prev.map((s) => {
            const currentPhoto = resolvePreferredPhotoUrl(s.photoDataUrl, s.avatarUrl);
            if (currentPhoto) {
              if (s.photoDataUrl === currentPhoto && s.avatarUrl === currentPhoto) return s;
              changed = true;
              return { ...s, avatarUrl: currentPhoto, photoDataUrl: currentPhoto };
            }
            // Strictly look up photo by unique student.id ONLY (never ownerId or phone)
            const saved = getProfileMediaEntryForId(merged, s.id);
            const savedPhoto = resolvePreferredPhotoUrl(saved?.photoDataUrl, saved?.avatarUrl);
            if (savedPhoto) {
              changed = true;
              return { ...s, avatarUrl: savedPhoto, photoDataUrl: savedPhoto };
            }
            return s;
          });
          return changed ? next : prev;
        });
        setStaff((prev) => {
          let changed = false;
          const next = prev.map((m) => {
            const currentPhoto = resolvePreferredPhotoUrl(m.photoDataUrl, m.avatarUrl);
            if (currentPhoto) {
              if (m.photoDataUrl === currentPhoto && m.avatarUrl === currentPhoto) return m;
              changed = true;
              return { ...m, avatarUrl: currentPhoto, photoDataUrl: currentPhoto };
            }
            const saved = getProfileMediaEntryForId(merged, m.id);
            const savedPhoto = resolvePreferredPhotoUrl(saved?.photoDataUrl, saved?.avatarUrl);
            if (savedPhoto) {
              changed = true;
              return { ...m, avatarUrl: savedPhoto, photoDataUrl: savedPhoto };
            }
            return m;
          });
          return changed ? next : prev;
        });
        setUsers((prev) => {
          let changed = false;
          const next = prev.map((u) => {
            const currentPhoto = resolvePreferredPhotoUrl(u.photoDataUrl, u.avatarUrl);
            if (currentPhoto) {
              if (u.photoDataUrl === currentPhoto && u.avatarUrl === currentPhoto) return u;
              changed = true;
              return { ...u, avatarUrl: currentPhoto, photoDataUrl: currentPhoto };
            }
            const saved =
              getProfileMediaEntryForId(merged, u.uid) ||
              getProfileMediaEntryForId(merged, u.id);
            const savedPhoto = resolvePreferredPhotoUrl(saved?.photoDataUrl, saved?.avatarUrl);
            if (savedPhoto) {
              changed = true;
              return { ...u, avatarUrl: savedPhoto, photoDataUrl: savedPhoto };
            }
            return u;
          });
          return changed ? next : prev;
        });
      })
      .catch(() => {
        // Non-fatal IDB hydration error
      });
    return () => {
      active = false;
    };
  }, []);

  const areNotificationListsEquivalent = useCallback(
    (a: NotificationRecord[], b: NotificationRecord[]): boolean => {
      if (a === b) return true;
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        const na = a[i];
        const nb = b[i];
        if (na.id !== nb.id || Boolean(na.isRead) !== Boolean(nb.isRead)) return false;
        const sa = Array.isArray(na.seenByUserIds) ? na.seenByUserIds : [];
        const sb = Array.isArray(nb.seenByUserIds) ? nb.seenByUserIds : [];
        if (sa.length !== sb.length) return false;
        for (let j = 0; j < sa.length; j += 1) {
          if (sa[j] !== sb[j]) return false;
        }
        if ((na.lateReasonReply || '') !== (nb.lateReasonReply || '')) return false;
      }
      return true;
    },
    []
  );

  const setNotificationsIfChanged = useCallback(
    (next: NotificationRecord[]) => {
      setNotifications((prev) => (areNotificationListsEquivalent(prev, next) ? prev : next));
    },
    [areNotificationListsEquivalent]
  );

  const mergeIncomingNotifications = useCallback((incoming: NotificationRecord[]): NotificationRecord[] => {
    const stored = readStoredNotifications();
    const merged = mergeNotificationLists(incoming, stored);
    // Write silently so merging never re-dispatches NOTIFICATIONS_UPDATED_EVENT into setNotifications
    writeStoredNotifications(merged, { silent: true });
    return merged;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<NotificationRecord[]>).detail;
      if (Array.isArray(detail)) {
        setNotificationsIfChanged(detail);
      } else {
        setNotificationsIfChanged(readStoredNotifications());
      }
    };
    const handleStorage = (evt: StorageEvent) => {
      if (evt.key === CCS_NOTIFICATIONS_STORAGE_KEY || evt.key === CCS_SEEN_NOTIFICATION_IDS_KEY) {
        setNotificationsIfChanged(mergeNotificationLists(readStoredNotifications(), []));
      }
    };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, handleUpdated);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, handleUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, [setNotificationsIfChanged]);

  useEffect(() => {
    registerNotificationCloudSink(async (record) => {
      if (isMobileModeRef.current) {
        try {
          await runSchoolActionApi('pushNotification', {
            id: record.id,
            title: record.title,
            message: record.message,
            type: record.type || record.category,
            category: record.category,
            targetUid: record.targetUid,
            ...(record.targetRoles ? { targetRoles: record.targetRoles } : {}),
            ...(record.targetUserIds ? { targetUserIds: record.targetUserIds } : {}),
            ...(record.targetPhones ? { targetPhones: record.targetPhones } : {}),
            seenByUserIds: record.seenByUserIds || [],
            ...(record.actionTab ? { actionTab: record.actionTab } : {}),
            ...(record.referenceId ? { referenceId: record.referenceId } : {}),
            ...(record.relatedEntityType ? { relatedEntityType: record.relatedEntityType } : {}),
            ...(record.relatedEntityId ? { relatedEntityId: record.relatedEntityId } : {}),
            createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
          });
        } catch {
          // Notification already saved in ccs_notifications localStorage
        }
        return;
      }
      const uid = authUserUidRef.current;
      if (!uid || uid === 'anon') return;
      try {
        await setDoc(doc(db, 'notifications', record.id), {
          title: record.title.slice(0, 180),
          message: record.message.slice(0, 700),
          category: record.category,
          type: record.type || record.category,
          targetUid: record.targetUid.slice(0, 128),
          ...(record.targetRoles && record.targetRoles.length > 0 ? { targetRoles: record.targetRoles } : {}),
          ...(record.targetUserIds && record.targetUserIds.length > 0 ? { targetUserIds: record.targetUserIds } : {}),
          ...(record.targetPhones && record.targetPhones.length > 0 ? { targetPhones: record.targetPhones } : {}),
          seenByUserIds: record.seenByUserIds || [],
          ...(record.actionTab ? { actionTab: record.actionTab } : {}),
          ...(record.referenceId ? { referenceId: record.referenceId.slice(0, 128) } : {}),
          ...(record.relatedEntityType ? { relatedEntityType: record.relatedEntityType } : {}),
          ...(record.relatedEntityId ? { relatedEntityId: record.relatedEntityId.slice(0, 128) } : {}),
          isRead: false,
          createdBy: uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Notification already persisted in ccs_notifications localStorage
      }
    });
    return () => registerNotificationCloudSink(null);
  }, []);

  const triggerNotification = useCallback(
    (input: TriggerNotificationInput): NotificationRecord => {
      return triggerGlobalNotification({
        ...input,
        createdBy: input.createdBy || authUserUidRef.current || 'system',
      });
    },
    []
  );

  const resolveStudentTargetContacts = useCallback(
    (student?: Pick<StudentRecord, 'ownerId' | 'normalizedPhone'> | null, extraPhone?: string) => {
      const targetUserIds: string[] = [];
      const targetPhones: string[] = [];
      const phones = [student?.normalizedPhone, extraPhone]
        .map((p) => String(p || '').trim())
        .filter(Boolean);
      phones.forEach((p) => {
        if (!targetPhones.includes(p)) targetPhones.push(p);
      });
      for (const u of users) {
        if (u.normalizedPhone && targetPhones.some((tp) => isSamePhoneNumber(u.normalizedPhone, tp))) {
          if (!targetUserIds.includes(u.uid)) targetUserIds.push(u.uid);
        }
        if (student?.ownerId && u.uid === student.ownerId && u.role === 'student') {
          if (!targetUserIds.includes(u.uid)) targetUserIds.push(u.uid);
        }
      }
      return { targetUserIds, targetPhones };
    },
    [users]
  );

  const [uiLanguage, setUiLanguageState] = useState<AppLang>(() =>
    getSavedUiLanguage(settings.language || 'en')
  );
  const uiLanguageRef = useRef<AppLang>(uiLanguage);

  useEffect(() => {
    uiLanguageRef.current = uiLanguage;
    saveUiLanguage(uiLanguage);
  }, [uiLanguage]);

  const setLanguage = useCallback((lang: AppLang) => {
    uiLanguageRef.current = lang;
    setUiLanguageState(lang);
    saveUiLanguage(lang);
    setSettings((prev) => (prev.language === lang ? prev : { ...prev, language: lang }));
  }, []);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = generateSafeId('toast');
    const localized = localizeToastMessage(message, uiLanguageRef.current);
    setToasts((prev) => [...prev, { id, type, message: localized }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleDownloadToast = (evt: Event) => {
      const detail = (evt as CustomEvent<{ message?: string }>).detail;
      const msg = typeof detail?.message === 'string' ? detail.message.trim() : '';
      if (msg) {
        pushToast('info', msg);
      }
    };
    window.addEventListener(DOWNLOAD_TOAST_EVENT, handleDownloadToast);
    return () => {
      window.removeEventListener(DOWNLOAD_TOAST_EVENT, handleDownloadToast);
    };
  }, [pushToast]);

  const mergeUserProfilePreservingSession = useCallback(
    (
      prev: UserProfile | null,
      incoming: UserProfile | null,
      cachedMediaMap?: Record<string, { avatarUrl?: string; signatureDataUrl?: string }>
    ): UserProfile | null => {
      // Never wipe an active logged-in user session during a background sync cycle
      if (!incoming) return prev;
      const incomingKey = incoming.uid || incoming.id || '';
      const savedMedia =
        incomingKey && cachedMediaMap
          ? cachedMediaMap[getAvatarMediaStorageKey(incomingKey)] || cachedMediaMap[incomingKey]
          : undefined;
      const isSameUser = Boolean(
        prev &&
          ((prev.uid && incoming.uid && prev.uid === incoming.uid) ||
            (prev.id && incoming.id && prev.id === incoming.id))
      );

      if (!isSameUser || !prev) {
        const initAvatar = resolvePreferredPhotoUrl(
          incoming.photoDataUrl,
          incoming.avatarUrl,
          (savedMedia as { photoDataUrl?: string; avatarUrl?: string } | undefined)?.photoDataUrl,
          savedMedia?.avatarUrl
        );
        return {
          ...incoming,
          avatarUrl: initAvatar,
          photoDataUrl: initAvatar,
          signatureDataUrl:
            (incoming.signatureDataUrl && incoming.signatureDataUrl.trim()) ||
            (savedMedia?.signatureDataUrl && savedMedia.signatureDataUrl.trim()) ||
            '',
        };
      }

      const wasExplicitlyCleared = Boolean(
        incomingKey && explicitlyClearedPhotoIdsRef.current.has(incomingKey)
      );
      const resolvedAvatar =
        resolvePreferredPhotoUrl(incoming.photoDataUrl, incoming.avatarUrl) ||
        (wasExplicitlyCleared
          ? ''
          : resolvePreferredPhotoUrl(
              prev.photoDataUrl,
              prev.avatarUrl,
              (savedMedia as { photoDataUrl?: string; avatarUrl?: string } | undefined)?.photoDataUrl,
              savedMedia?.avatarUrl
            ));
      const resolvedSignature =
        (incoming.signatureDataUrl && incoming.signatureDataUrl.trim()) ||
        (prev.signatureDataUrl && prev.signatureDataUrl.trim()) ||
        (savedMedia?.signatureDataUrl && savedMedia.signatureDataUrl.trim()) ||
        '';

      const merged: UserProfile = {
        ...prev,
        ...incoming,
        fullName: incoming.fullName || prev.fullName,
        role: incoming.role || prev.role,
        status: incoming.status || prev.status,
        avatarUrl: resolvedAvatar,
        photoDataUrl: resolvedAvatar,
        signatureDataUrl: resolvedSignature,
      };

      // Avoid pointless object reference churn if nothing actually changed
      if (
        prev.uid === merged.uid &&
        prev.fullName === merged.fullName &&
        (prev.fullNameBn || '') === (merged.fullNameBn || '') &&
        prev.role === merged.role &&
        prev.status === merged.status &&
        (prev.avatarUrl || '') === (merged.avatarUrl || '') &&
        (prev.signatureDataUrl || '') === (merged.signatureDataUrl || '') &&
        (prev.phoneNumber || '') === (merged.phoneNumber || '') &&
        (prev.normalizedPhone || '') === (merged.normalizedPhone || '') &&
        (prev.email || '') === (merged.email || '') &&
        (prev.bloodGroup || '') === (merged.bloodGroup || '') &&
        (prev.address || '') === (merged.address || '') &&
        Boolean(prev.usingDefaultPassword) === Boolean(merged.usingDefaultPassword) &&
        String(prev.updatedAt || '') === String(merged.updatedAt || '')
      ) {
        return prev;
      }

      return merged;
    },
    []
  );

  const refreshServerState = useCallback(async () => {
    const data = await fetchSchoolStateApi();
    const cachedMediaMap = await getMergedProfileMediaAsync();
    profileMediaCacheRef.current = cachedMediaMap;
    const applyProfileMedia = <T extends { uid?: string; id?: string; avatarUrl?: string; signatureDataUrl?: string }>(
      item: T
    ): T => {
      const key = item.uid || item.id || '';
      const savedMedia = key ? getProfileMediaEntryForId(cachedMediaMap, key) : undefined;
      if (!savedMedia) return item;
      return {
        ...item,
        avatarUrl: item.avatarUrl || savedMedia.avatarUrl || '',
        signatureDataUrl:
          'signatureDataUrl' in item
            ? item.signatureDataUrl || savedMedia.signatureDataUrl || ''
            : item.signatureDataUrl,
      };
    };

    const hydratedCurrentProfile = data.currentProfile
      ? applyProfileMedia(data.currentProfile)
      : null;
    if (hydratedCurrentProfile) {
      setMobileUser((prev) =>
        mergeUserProfilePreservingSession(prev, hydratedCurrentProfile, cachedMediaMap)
      );
      setCurrentProfile((prev) =>
        mergeUserProfilePreservingSession(prev, hydratedCurrentProfile, cachedMediaMap)
      );
    }
    const raw = data.settings || {};
    const localSettingsCached =
      (await getIndexedDbSchoolSettings().catch(() => null)) || getLocalSchoolSettingsSync();
    const resolvedLogo = resolveSchoolLogoUrl(
      raw.schoolLogoUrl && raw.schoolLogoUrl.trim().length > 0
        ? raw.schoolLogoUrl
        : localSettingsCached?.schoolLogoUrl || SCHOOL_LOGO_URL
    );
    const resolvedAddress =
      !raw.address ||
      /dharmagarh|ধর্মগ|ranisonkail|council\s+road|academic\s+zone/i.test(String(raw.address))
        ? DEFAULT_SCHOOL_SETTINGS.address
        : raw.address;
    const resolvedUnionWard =
      !raw.unionWard || /dharmagarh/i.test(String(raw.unionWard))
        ? DEFAULT_SCHOOL_SETTINGS.unionWard
        : raw.unionWard;
    const resolvedUnionWardBn =
      !raw.unionWardBn || /ধর্মগ/i.test(String(raw.unionWardBn))
        ? DEFAULT_SCHOOL_SETTINGS.unionWardBn
        : raw.unionWardBn;
    const resolvedEmisCode =
      !raw.emisCode || String(raw.emisCode).trim() === '00702040143'
        ? DEFAULT_SCHOOL_SETTINGS.emisCode
        : raw.emisCode;
    const serverMarkSystem = raw.markSystem
      ? normalizeMarkSystemConfig(raw.markSystem)
      : null;
    const localMarkSystem = getLocalMarkSystemSync();
    const idbMarkSystem = await getIndexedDbMarkSystem();
    const resolvedMarkSystem =
      pickNewestMarkSystem(serverMarkSystem, localMarkSystem, idbMarkSystem) ||
      createDefaultMarkSystem();
    if (resolvedMarkSystem.updatedAt) {
      void persistMarkSystemLocally(resolvedMarkSystem);
    }
    const resolvedHeadteacherSignature =
      (raw.headteacherSignature && raw.headteacherSignature.trim().length > 0
        ? raw.headteacherSignature
        : '') ||
      (hydratedCurrentProfile?.role === 'headteacher' && hydratedCurrentProfile.signatureDataUrl
        ? hydratedCurrentProfile.signatureDataUrl
        : '') ||
      localSettingsCached?.headteacherSignature ||
      '';
    const resolvedSettings: SchoolSettings = {
      ...DEFAULT_SCHOOL_SETTINGS,
      ...raw,
      headteacherName: sanitizeHeadteacherName(raw.headteacherName, 'Md Sohel Rana'),
      headteacherNameBn: sanitizeHeadteacherNameBn(raw.headteacherNameBn, 'মোঃ সোহেল রানা'),
      unionWard: resolvedUnionWard,
      unionWardBn: resolvedUnionWardBn,
      emisCode: resolvedEmisCode,
      schoolNameBn:
        !raw.schoolNameBn || raw.schoolNameBn === 'কাউন্সিল কলেজিয়েট স্কুল অ্যান্ড কলেজ'
          ? DEFAULT_SCHOOL_SETTINGS.schoolNameBn
          : raw.schoolNameBn,
      establishedYear: raw.establishedYear || '2024',
      address: resolvedAddress,
      schoolLogoUrl: resolvedLogo,
      headteacherSignature: resolvedHeadteacherSignature,
      markSystem: resolvedMarkSystem,
    };
    setSettings(resolvedSettings);
    void persistSchoolSettingsLocally(resolvedSettings);
    setCachedSchoolLogo(resolvedLogo);

    const hydratedUsers = (data.users || [])
      .filter((u) => !isBlockedTabassumName(u.fullName) && !isBlockedTabassumName(u.fullNameBn))
      .map((u) => applyProfileMedia(u));
    const localSnap = getLocalSchoolSnapshotSync();
    const idbSnap = await getIndexedDbSchoolSnapshot().catch(() => null);
    const cachedSnap = idbSnap || localSnap;
    const localDeleted = getExplicitDeletedIdsSync();
    const localDeletedAccounts = getDeletedAccountIdsSync();
    const idbDeleted = await getIndexedDbExplicitDeletedIds().catch(() => []);
    const idbDeletedAccounts = await getIndexedDbDeletedAccountIds().catch(() => []);
    const serverDeleted = Array.isArray(data.deletedIds) ? data.deletedIds : [];
    const serverDeletedAccounts = Array.isArray(data.deletedAccountIds) ? data.deletedAccountIds : [];
    const deletedSet = new Set<string>([
      ...localDeleted,
      ...localDeletedAccounts,
      ...idbDeleted,
      ...idbDeletedAccounts,
      ...serverDeleted,
      ...serverDeletedAccounts,
    ]);
    if (serverDeletedAccounts.length > 0) {
      void recordDeletedAccountIdsLocally(serverDeletedAccounts);
    }
    if (serverDeleted.length > 0) {
      void recordExplicitDeletionLocally(serverDeleted);
    }

    const canRecoverSchoolWide =
      hydratedCurrentProfile?.status === 'approved' &&
      (hydratedCurrentProfile.role === 'headteacher' || hydratedCurrentProfile.role === 'admin');

    const mergeProtected = <T extends { id: string }>(
      serverList: T[],
      cachedList: T[] | undefined
    ): { merged: T[]; missing: T[] } => {
      if (!canRecoverSchoolWide || !Array.isArray(cachedList) || cachedList.length === 0) {
        return { merged: serverList, missing: [] };
      }
      const existingIds = new Set(serverList.map((item) => item.id));
      const missing: T[] = [];
      for (const item of cachedList) {
        if (
          !item?.id ||
          item.id.includes('_seed_') ||
          deletedSet.has(item.id) ||
          existingIds.has(item.id)
        ) {
          continue;
        }
        missing.push(item);
        existingIds.add(item.id);
      }
      return {
        merged: missing.length > 0 ? [...serverList, ...missing] : serverList,
        missing,
      };
    };

    const studentsMerge = mergeProtected(data.students || [], cachedSnap?.students);
    const uniqueMergedStudents = ensureUniqueRecordIds(studentsMerge.merged, 'STU', {
      defaultSessionYear: resolvedSettings.academicSession,
    }).records;
    const hydratedStudentsWithPhotos = uniqueMergedStudents.map((s) => {
      const expectedStuUid = `usr_stu_${String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
      const matchedUser = hydratedUsers.find(
        (u) =>
          u.role === 'student' &&
          (u.linkedStudentId === s.id || u.uid === expectedStuUid || u.id === expectedStuUid)
      );
      // Strictly key student photo cache by unique student.id (and strict 1:1 student login uid) — NEVER by ownerId or phone
      const savedMedia =
        getProfileMediaEntryForId(cachedMediaMap, s.id) ||
        (matchedUser
          ? getProfileMediaEntryForId(cachedMediaMap, matchedUser.uid) ||
            getProfileMediaEntryForId(cachedMediaMap, matchedUser.id)
          : undefined);
      const resolvedAvatar = resolvePreferredPhotoUrl(
        s.photoDataUrl,
        s.avatarUrl,
        savedMedia?.photoDataUrl,
        savedMedia?.avatarUrl,
        matchedUser?.photoDataUrl,
        matchedUser?.avatarUrl
      );
      return resolvedAvatar &&
        (resolvedAvatar !== (s.avatarUrl || '') || resolvedAvatar !== (s.photoDataUrl || ''))
        ? { ...s, avatarUrl: resolvedAvatar, photoDataUrl: resolvedAvatar }
        : s;
    });
    const hydratedStudents = syncStudentSiblingIds(hydratedStudentsWithPhotos).students;

    const rawStaffMerge = mergeProtected(data.staff || [], cachedSnap?.staff);
    const hydratedStaff = rawStaffMerge.merged
      .filter((m) => !isBlockedTabassumName(m.fullName) && !isBlockedTabassumName(m.fullNameBn))
      .map((m) => {
        // Strictly resolve linked user by 1:1 ID first (NEVER by m.ownerId, which is the Headteacher who created the staff row)
        const matchedUser = findLinkedUserForStaff(m, hydratedUsers);
        const savedMedia =
          getProfileMediaEntryForId(cachedMediaMap, m.id) ||
          (matchedUser ? getProfileMediaEntryForId(cachedMediaMap, matchedUser.uid) : undefined);
        const resolvedStaffAvatar = resolvePreferredPhotoUrl(
          m.photoDataUrl,
          m.avatarUrl,
          matchedUser?.photoDataUrl,
          matchedUser?.avatarUrl,
          savedMedia?.photoDataUrl,
          savedMedia?.avatarUrl
        );
        return {
          ...m,
          avatarUrl: resolvedStaffAvatar,
          photoDataUrl: resolvedStaffAvatar,
          signatureDataUrl:
            m.signatureDataUrl || matchedUser?.signatureDataUrl || savedMedia?.signatureDataUrl || '',
        };
      });

    const attendanceMerge = mergeProtected(data.attendance || [], cachedSnap?.attendance);
    const noticesMerge = mergeProtected(data.notices || [], cachedSnap?.notices);
    const admissionsMerge = mergeProtected(data.admissions || [], cachedSnap?.admissions);
    const routinesMerge = mergeProtected(data.examRoutines || [], cachedSnap?.examRoutines);
    const routineSheetsMerge = mergeProtected(
      data.examRoutineSheets || [],
      cachedSnap?.examRoutineSheets
    );
    const schedulesMerge = mergeProtected(data.examSchedules || [], cachedSnap?.examSchedules);
    const localResultsCached = getLocalResultsSync();
    const resultsMerge = mergeProtected(data.results || [], cachedSnap?.results);
    const leavesMerge = mergeProtected(data.leaves || [], cachedSnap?.leaves);
    const certsMerge = mergeProtected(data.certificates || [], cachedSnap?.certificates);

    const hydratedAttendance = attendanceMerge.merged;
    const hydratedNotices = noticesMerge.merged;
    const hydratedAdmissions = admissionsMerge.merged;
    const hydratedExamRoutines = routinesMerge.merged;
    const hydratedExamRoutineSheets = routineSheetsMerge.merged;
    const hydratedExamSchedules = schedulesMerge.merged;
    const incomingResults = mergeExamResultLists(
      resultsMerge.merged,
      localResultsCached,
      resolvedMarkSystem.gradeScale,
      deletedSet
    );
    const hydratedFees = data.fees || [];
    const hydratedTeacherSalaries = data.teacherSalaries || [];
    const hydratedSchoolExpenses = data.schoolExpenses || [];
    const hydratedLeaves = leavesMerge.merged;
    const hydratedCertificates = certsMerge.merged;
    const hydratedNotifications = data.notifications || [];

    const hasMissingToSync =
      canRecoverSchoolWide &&
      (studentsMerge.missing.length > 0 ||
        rawStaffMerge.missing.length > 0 ||
        attendanceMerge.missing.length > 0 ||
        noticesMerge.missing.length > 0 ||
        admissionsMerge.missing.length > 0 ||
        routinesMerge.missing.length > 0 ||
        routineSheetsMerge.missing.length > 0 ||
        schedulesMerge.missing.length > 0 ||
        resultsMerge.missing.length > 0 ||
        leavesMerge.missing.length > 0 ||
        certsMerge.missing.length > 0);

    if (hasMissingToSync) {
      void runSchoolActionApi('restoreMissingRecords', {
        deletedIds: Array.from(deletedSet),
        deletedAccountIds: Array.from(
          new Set([...localDeletedAccounts, ...idbDeletedAccounts, ...serverDeletedAccounts])
        ),
        staff: rawStaffMerge.missing,
        students: studentsMerge.missing,
        attendance: attendanceMerge.missing,
        notices: noticesMerge.missing,
        admissions: admissionsMerge.missing,
        examRoutines: routinesMerge.missing,
        examRoutineSheets: routineSheetsMerge.missing,
        examSchedules: schedulesMerge.missing,
        results: resultsMerge.missing,
        leaves: leavesMerge.missing,
        certificates: certsMerge.missing,
      }).catch(() => {
        // Local IndexedDB copy remains safely preserved until next sync
      });
    }

    setUsers((prev) =>
      reconcileListIncremental(prev, hydratedUsers, {
        deletedIds: deletedSet,
        explicitlyClearedPhotoIds: explicitlyClearedPhotoIdsRef.current,
      })
    );
    setStudents((prev) =>
      reconcileListIncremental(prev, hydratedStudents, {
        deletedIds: deletedSet,
        explicitlyClearedPhotoIds: explicitlyClearedPhotoIdsRef.current,
      })
    );
    setSiblingAccounts((prev) =>
      reconcileListIncremental(
        prev as unknown as RecordWithId[],
        (Array.isArray(data.siblingAccounts) ? data.siblingAccounts : []) as unknown as RecordWithId[]
      ) as unknown as SiblingAccountSummary[]
    );
    setFamilySiblings((prev) =>
      reconcileListIncremental(
        prev as unknown as RecordWithId[],
        (Array.isArray(data.familySiblings) ? data.familySiblings : []) as unknown as RecordWithId[]
      ) as unknown as SiblingAccountSummary[]
    );
    setStaff((prev) =>
      reconcileListIncremental(prev, hydratedStaff, {
        deletedIds: deletedSet,
        explicitlyClearedPhotoIds: explicitlyClearedPhotoIdsRef.current,
      })
    );
    setAttendance((prev) => reconcileListIncremental(prev, hydratedAttendance, { deletedIds: deletedSet }));
    setNotices((prev) => reconcileListIncremental(prev, hydratedNotices, { deletedIds: deletedSet }));
    setAdmissions((prev) => reconcileListIncremental(prev, hydratedAdmissions, { deletedIds: deletedSet }));
    setExamRoutines((prev) => reconcileListIncremental(prev, hydratedExamRoutines, { deletedIds: deletedSet }));
    setExamRoutineSheets((prev) =>
      reconcileListIncremental(prev, hydratedExamRoutineSheets, { deletedIds: deletedSet })
    );
    setExamSchedules((prev) => reconcileListIncremental(prev, hydratedExamSchedules, { deletedIds: deletedSet }));
    setResults((prev) => reconcileListIncremental(prev, incomingResults, { deletedIds: deletedSet }));
    void persistResultsLocally(incomingResults);
    setFees((prev) => reconcileListIncremental(prev, hydratedFees, { deletedIds: deletedSet }));
    setTeacherSalaries((prev) =>
      reconcileListIncremental(prev, hydratedTeacherSalaries, { deletedIds: deletedSet })
    );
    setSchoolExpenses((prev) =>
      reconcileListIncremental(prev, hydratedSchoolExpenses, { deletedIds: deletedSet })
    );
    setLeaves((prev) => reconcileListIncremental(prev, hydratedLeaves, { deletedIds: deletedSet }));
    if (Array.isArray(data.adminApprovalRequests)) {
      setAdminApprovalRequests((prev) => {
        const merged = mergeAdminApprovalRequests(prev, data.adminApprovalRequests || []);
        const next = reconcileListIncremental(prev, merged);
        if (next !== prev) {
          saveAdminApprovalRequests(next);
        }
        return next;
      });
    }
    setCertificates((prev) => reconcileListIncremental(prev, hydratedCertificates, { deletedIds: deletedSet }));
    const mergedNotifications = mergeIncomingNotifications(hydratedNotifications);
    setNotificationsIfChanged(mergedNotifications);
    setPhoneRegistry((prev) => reconcileListIncremental(prev, data.phoneRegistry || []));

    // Persist complete snapshot to both localStorage and IndexedDB for permanent survival
    void persistSchoolSnapshotLocally({
      settings: resolvedSettings,
      users: hydratedUsers,
      students: hydratedStudents,
      staff: hydratedStaff,
      attendance: hydratedAttendance,
      notices: hydratedNotices,
      admissions: hydratedAdmissions,
      examRoutines: hydratedExamRoutines,
      examRoutineSheets: hydratedExamRoutineSheets,
      examSchedules: hydratedExamSchedules,
      results: incomingResults,
      fees: hydratedFees,
      teacherSalaries: hydratedTeacherSalaries,
      schoolExpenses: hydratedSchoolExpenses,
      leaves: hydratedLeaves,
      certificates: hydratedCertificates,
      notifications: mergedNotifications,
    });
  }, [mergeIncomingNotifications, mergeUserProfilePreservingSession, setNotificationsIfChanged]);

  const isBootstrappedHT =
    !isMobileMode &&
    firebaseUser?.email?.toLowerCase() === BOOTSTRAPPED_HEADTEACHER_EMAIL &&
    firebaseUser?.emailVerified === true;

  const actualRole: UserRole = useMemo(() => {
    if (isBootstrappedHT) return 'headteacher';
    if (currentProfile && currentProfile.status === 'approved') {
      return currentProfile.role;
    }
    return 'student';
  }, [currentProfile, isBootstrappedHT]);

  const effectiveRole: UserRole = useMemo(() => {
    if (actualRole === 'headteacher' && rolePreview) {
      return rolePreview;
    }
    return actualRole;
  }, [actualRole, rolePreview]);

  // Unlock Web Audio API cleanly on first user interaction for mobile browsers & Android WebView
  useEffect(() => {
    unlockNotificationAudio();
  }, []);

  // Play pleasant chime automatically when a brand-new visible notification arrives after initial hydration
  const knownNotifIdsRef = useRef<Set<string>>(new Set());
  const notifAudioHydratedForUidRef = useRef<string | null>(null);

  useEffect(() => {
    const uid = authUser?.uid || '';
    if (!uid) {
      knownNotifIdsRef.current = new Set();
      notifAudioHydratedForUidRef.current = null;
      return;
    }

    // First load for this signed-in user: record existing notification IDs without chiming
    if (notifAudioHydratedForUidRef.current !== uid) {
      knownNotifIdsRef.current = new Set(notifications.map((n) => n.id));
      notifAudioHydratedForUidRef.current = uid;
      return;
    }

    const canSeeFeesForAudio = effectiveRole === 'admin' || effectiveRole === 'headteacher';
    const isLeadershipForAudio =
      effectiveRole === 'admin' ||
      effectiveRole === 'headteacher' ||
      effectiveRole === 'assistant_headteacher';

    let shouldChime = false;
    for (const n of notifications) {
      if (!n?.id || knownNotifIdsRef.current.has(n.id)) continue;
      knownNotifIdsRef.current.add(n.id);

      const createdBySelf = Boolean(n.createdBy && n.createdBy === uid);
      if (createdBySelf) continue;
      if (isNotificationSeenByUser(n, uid)) continue;

      const visible = isNotificationVisibleToUser(n, {
        userId: uid,
        role: effectiveRole,
        normalizedPhone: currentProfile?.normalizedPhone || null,
        canSeeFees: canSeeFeesForAudio,
        isLeadership: isLeadershipForAudio,
        currentProfile: currentProfile ?? null,
        settings,
        staff,
      });
      if (visible) {
        shouldChime = true;
      }
    }

    if (shouldChime) {
      playNotificationChime();
    }
  }, [authUser?.uid, currentProfile, effectiveRole, notifications, settings, staff]);

  const linkedStudents: StudentRecord[] = useMemo(() => {
    if (effectiveRole !== 'student') return [];
    const matched = findLinkedStudentsForProfile(currentProfile, students);
    if (matched.length > 0) return matched;
    // Role preview fallback for Headteacher previewing Student mode
    if (actualRole === 'headteacher' && rolePreview === 'student' && students.length > 0) {
      return [students[0]];
    }
    return [];
  }, [actualRole, currentProfile, effectiveRole, rolePreview, students]);

  const linkedStudent: StudentRecord | null = linkedStudents[0] || null;

  // Seed permanent core accounts (idempotent, never overwrites existing) & initial school records once
  const seedInitialDataIfNeeded = useCallback(async (uid: string, displayName: string) => {
    if (seedingRef.current) return;
    seedingRef.current = true;
    try {
      const safeCreatePhoneLock = async (
        norm: string,
        entityType: PhoneRegistryRecord['entityType'],
        entityId: string
      ) => {
        const regRef = doc(db, 'phoneRegistry', phoneToRegistryId(norm));
        const existingReg = await getDoc(regRef);
        if (existingReg.exists()) return;
        await setDoc(regRef, {
          normalizedPhone: norm,
          entityType,
          entityId,
          ownerId: uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
        });
      };

      const permanentCoreDocs = [
        {
          uid: 'core_headteacher_sohel',
          fullName: 'Md. Sohel Rana',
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
          isProtected: false,
        },
        {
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
        },
      ];

      for (const core of permanentCoreDocs) {
        const coreRef = doc(db, 'users', core.uid);
        const existingCore = await getDoc(coreRef);
        if (!existingCore.exists()) {
          await setDoc(coreRef, {
            ...core,
            schoolId: SCHOOL_ID,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await safeCreatePhoneLock(core.normalizedPhone, 'user', core.uid);
      }

      const settingsRef = doc(db, 'schoolSettings', 'main');
      const existingSettings = await getDoc(settingsRef);
      if (!existingSettings.exists()) {
        const safeAuthorName =
          (displayName || 'Md. Sohel Rana').trim().slice(0, 120) || 'Md. Sohel Rana';
        await setDoc(settingsRef, {
          ...DEFAULT_SCHOOL_SETTINGS,
          headteacherName: safeAuthorName,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }

      // Ensure ONLY the official Headteacher directory card exists (zero fake subjects/students/notices/logs)
      const headteacherStaffRef = doc(db, 'staff', 'stf_headteacher_sohel');
      const existingHtStaff = await getDoc(headteacherStaffRef);
      if (!existingHtStaff.exists()) {
        const htNorm = normalizePhone('+880', '1324221733');
        await setDoc(headteacherStaffRef, {
          fullName: 'Md. Sohel Rana',
          roleType: 'headteacher',
          designation: 'Headteacher',
          qualification: 'M.A., M.Ed.',
          subjects: [],
          assignedClasses: [],
          bio: '',
          avatarUrl: '',
          phoneCode: '+880',
          phoneNumber: '1324221733',
          normalizedPhone: htNorm,
          email: '',
          joiningDate: '2024-01-01',
          status: 'active',
          qrCodeValue: 'CCS|STAFF|stf_headteacher_sohel|Md. Sohel Rana|Headteacher',
          schoolId: SCHOOL_ID,
          ownerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } finally {
      seedingRef.current = false;
    }
  }, []);

  // Primary Mobile Number & Password Session Bootstrap (HttpOnly cookie survives reloads & restarts)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await ensureInitialMarksWipedAsync();
        const localSnap = getLocalSchoolSnapshotSync();
        const idbSnap = await getIndexedDbSchoolSnapshot();
        const bestSnap = idbSnap || localSnap;
        const idbSettings = await getIndexedDbSchoolSettings();
        if (active && (idbSettings || bestSnap?.settings)) {
          const cachedSettings = { ...(bestSnap?.settings || {}), ...(idbSettings || {}) };
          setSettings((prev) => ({
            ...DEFAULT_SCHOOL_SETTINGS,
            ...cachedSettings,
            ...prev,
            headteacherSignature:
              prev.headteacherSignature || cachedSettings.headteacherSignature || '',
            schoolCode: prev.schoolCode || cachedSettings.schoolCode || DEFAULT_SCHOOL_SETTINGS.schoolCode,
            emisCode: prev.emisCode || cachedSettings.emisCode || DEFAULT_SCHOOL_SETTINGS.emisCode,
          }));
        }
        const idbSaved = await getIndexedDbMarkSystem();
        if (active && idbSaved && idbSaved.updatedAt) {
          setSettings((prev) => {
            const best = pickNewestMarkSystem(prev.markSystem, idbSaved);
            return best ? { ...prev, markSystem: best } : prev;
          });
        }
        const idbResults = await getIndexedDbResults();
        if (active && idbResults.length > 0) {
          setResults((prev) => (prev.length > 0 ? prev : idbResults));
        }
        runLocalAuthStartupMigration();
        let res = await fetchSession();
        if (!active) return;

        // Zero-Friction Auto-Restore on fresh install / empty device when Google Drive URL is configured
        const isEmptyLocal = !hasLocalDbSnapshot() && (!bestSnap || !(bestSnap.students?.length || bestSnap.staff?.length));
        const configuredUrl = resolveEffectiveGdriveUrl(
          idbSettings?.googleDriveBackupUrl || bestSnap?.settings?.googleDriveBackupUrl
        );
        const shouldAutoRestore =
          !hasAutoRestoreAttempted() &&
          (Boolean(res.canInitialRestore) || isEmptyLocal) &&
          (Boolean(configuredUrl) || Boolean(res.hasDefaultBackupUrl)) &&
          (typeof navigator === 'undefined' || navigator.onLine !== false);

        if (shouldAutoRestore) {
          markAutoRestoreAttempted();
          setAutoRestoringFromDrive(true);
          try {
            let restored = false;
            let syncedAt = '';
            // 1. Try server-side zero-friction auto-restore first (works in Web & Android WebView without CORS issues)
            if (res.canInitialRestore) {
              const serverRestore = await autoRestoreFromDriveApi(configuredUrl || undefined);
              if (serverRestore.restored) {
                restored = true;
                syncedAt = serverRestore.syncedAt || new Date().toISOString();
              }
            }
            // 2. If not restored via server default, try direct GET from configured client URL
            if (!restored && configuredUrl) {
              const { rawJson, parsed } = await fetchBackupFromGoogleDrive(configuredUrl);
              if (backupHasMeaningfulRecords(parsed)) {
                saveLocalDbSnapshot(rawJson);
                if (res.canInitialRestore) {
                  await restoreInitialBackupApi({
                    backup: parsed as unknown as Record<string, unknown>,
                    backupUrl: configuredUrl,
                  });
                }
                if (parsed.settings && typeof parsed.settings === 'object') {
                  const nextS: SchoolSettings = {
                    ...DEFAULT_SCHOOL_SETTINGS,
                    ...(parsed.settings as Partial<SchoolSettings>),
                    googleDriveBackupUrl: configuredUrl,
                  };
                  setSettings(nextS);
                  void persistSchoolSettingsLocally(nextS);
                  if (nextS.schoolLogoUrl) {
                    setCachedSchoolLogo(resolveSchoolLogoUrl(nextS.schoolLogoUrl));
                  }
                }
                void persistSchoolSnapshotLocally({
                  settings: (parsed.settings as Partial<SchoolSettings>) || undefined,
                  users: Array.isArray(parsed.users) ? (parsed.users as unknown as UserProfile[]) : undefined,
                  students: Array.isArray(parsed.students) ? (parsed.students as unknown as StudentRecord[]) : undefined,
                  staff: Array.isArray(parsed.staff) ? (parsed.staff as unknown as StaffMember[]) : undefined,
                  attendance: Array.isArray(parsed.attendance) ? (parsed.attendance as unknown as AttendanceRecord[]) : undefined,
                  notices: Array.isArray(parsed.notices) ? (parsed.notices as unknown as NoticeRecord[]) : undefined,
                  admissions: Array.isArray(parsed.admissions) ? (parsed.admissions as unknown as AdmissionRecord[]) : undefined,
                  examRoutines: Array.isArray(parsed.examRoutines) ? (parsed.examRoutines as unknown as ExamRoutineRecord[]) : undefined,
                  examRoutineSheets: Array.isArray(parsed.examRoutineSheets)
                    ? (parsed.examRoutineSheets as unknown as MasterExamRoutineRecord[])
                    : undefined,
                  examSchedules: Array.isArray(parsed.examSchedules)
                    ? (parsed.examSchedules as unknown as ExamScheduleRecord[])
                    : undefined,
                  results: Array.isArray(parsed.results)
                    ? (parsed.results as unknown as ExamResultRecord[])
                    : undefined,
                  fees: Array.isArray(parsed.fees) ? (parsed.fees as unknown as FeeReceiptRecord[]) : undefined,
                  leaves: Array.isArray(parsed.leaves) ? (parsed.leaves as unknown as LeaveRecord[]) : undefined,
                  certificates: Array.isArray(parsed.certificates)
                    ? (parsed.certificates as unknown as CertificateRecord[])
                    : undefined,
                  notifications: Array.isArray(parsed.notifications)
                    ? (parsed.notifications as unknown as NotificationRecord[])
                    : undefined,
                });
                restored = true;
                syncedAt = new Date().toISOString();
              }
            }

            if (restored && active) {
              suppressAutoSyncUntilRef.current = Date.now() + 5000;
              if (syncedAt) {
                setCloudLastSyncAt(syncedAt);
                setStoredGdriveLastSyncAt(syncedAt);
                setCloudSyncStatus('synced');
              }
              res = await fetchSession();
              if (!active) return;
              pushToast(
                'success',
                'School data automatically restored from Google Drive!'
              );
            }
          } catch {
            // Non-blocking: if Drive file is empty or unreachable on boot, continue normally
          } finally {
            if (active) setAutoRestoringFromDrive(false);
          }
        }

        setNeedsInitialSetup(Boolean(res.needsInitialSetup));
        setCanInitialRestore(Boolean(res.canInitialRestore) || !hasLocalDbSnapshot());
        if (res.schoolMeta) {
          const resolvedLogo = resolveSchoolLogoUrl(
            res.schoolMeta.schoolLogoUrl && res.schoolMeta.schoolLogoUrl.trim().length > 0
              ? res.schoolMeta.schoolLogoUrl
              : SCHOOL_LOGO_URL
          );
          setSettings((prev) => ({
            ...prev,
            schoolName: res.schoolMeta?.schoolName || prev.schoolName,
            establishedYear: res.schoolMeta?.establishedYear || prev.establishedYear || '2024',
            address: res.schoolMeta?.address || prev.address,
            schoolLogoUrl: resolvedLogo,
          }));
          setCachedSchoolLogo(resolvedLogo);
        }
        if (res.authenticated && res.user) {
          if (bestSnap) {
            if (bestSnap.students?.length) setStudents((prev) => (prev.length ? prev : bestSnap.students!));
            if (bestSnap.staff?.length) setStaff((prev) => (prev.length ? prev : bestSnap.staff!));
            if (bestSnap.attendance?.length) setAttendance((prev) => (prev.length ? prev : bestSnap.attendance!));
            if (bestSnap.notices?.length) setNotices((prev) => (prev.length ? prev : bestSnap.notices!));
            if (bestSnap.admissions?.length) setAdmissions((prev) => (prev.length ? prev : bestSnap.admissions!));
            if (bestSnap.examRoutines?.length) setExamRoutines((prev) => (prev.length ? prev : bestSnap.examRoutines!));
            if (bestSnap.examRoutineSheets?.length) {
              setExamRoutineSheets((prev) => (prev.length ? prev : bestSnap.examRoutineSheets!));
            }
            if (bestSnap.examSchedules?.length) setExamSchedules((prev) => (prev.length ? prev : bestSnap.examSchedules!));
            if (bestSnap.fees?.length) setFees((prev) => (prev.length ? prev : bestSnap.fees!));
            if (bestSnap.leaves?.length) setLeaves((prev) => (prev.length ? prev : bestSnap.leaves!));
            if (bestSnap.certificates?.length) setCertificates((prev) => (prev.length ? prev : bestSnap.certificates!));
          }
          setMobileUser(res.user);
          setCurrentProfile(res.user);
          await refreshServerState();
        } else {
          setMobileUser(null);
        }
      } catch {
        if (active) setMobileUser(null);
      } finally {
        if (active) setSessionChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshServerState]);

  // Secondary Google / Firebase Auth listener & user profile bootstrap
  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      setFirebaseUser(user);
      if (!user) {
        setAuthReady(false);
        setFirebaseChecked(true);
        return;
      }

      try {
        await user.getIdToken();
        if (!active) return;

        const userRef = doc(db, 'users', user.uid);
        const snap = await getDoc(userRef);
        const isHT =
          user.email?.toLowerCase() === BOOTSTRAPPED_HEADTEACHER_EMAIL &&
          user.emailVerified === true;

        if (!snap.exists()) {
          const safeName =
            (user.displayName || (isHT ? 'Headteacher, CCS&C' : 'School Member'))
              .trim()
              .slice(0, 120) || 'School Member';
          const safeEmail = (user.email || `${user.uid}@ccs.local`).trim().slice(0, 160);
          const safeAvatar = user.photoURL && user.photoURL.length <= 500 ? user.photoURL : '';

          const newProfile = {
            uid: user.uid,
            fullName: safeName,
            email: safeEmail,
            role: isHT ? 'headteacher' : 'student',
            status: isHT ? 'approved' : 'pending',
            phoneCode: '+880',
            phoneNumber: '',
            normalizedPhone: '',
            designation: isHT ? 'Headteacher' : 'Pending Verification',
            qualification: isHT ? 'M.A., M.Ed.' : '',
            avatarUrl: safeAvatar,
            signatureDataUrl: '',
            schoolId: SCHOOL_ID,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, newProfile);
        }

        if (isHT) {
          try {
            await seedInitialDataIfNeeded(user.uid, user.displayName || 'Headteacher');
          } catch (seedErr) {
            console.warn('Initial institutional seed skipped or partially present:', seedErr);
          }
        }
      } catch (err) {
        console.error('Auth bootstrap error:', {
          uid: user.uid,
          email: user.email,
          emailVerified: user.emailVerified,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (active) {
          setAuthReady(true);
          setFirebaseChecked(true);
        }
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [seedInitialDataIfNeeded]);

  // Real-time Firestore listeners (active only in Google Sign-In mode; cleared cleanly on logout)
  useEffect(() => {
    if (isMobileMode) {
      return;
    }
    if (!firebaseUser || !authReady) {
      if (!firebaseUser && authReady) {
        setCurrentProfile(null);
        setRolePreview(null);
        setUsers([]);
        setStudents([]);
        setStaff([]);
        setAttendance([]);
        setNotices([]);
        setAdmissions([]);
        setExamRoutines([]);
        setExamRoutineSheets([]);
        setExamSchedules([]);
        setResults([]);
        setAtomicMarks([]);
        setFees([]);
        setLeaves([]);
        setCertificates([]);
        setNotifications([]);
        setPhoneRegistry([]);
        setMarksSyncing(false);
      }
      return;
    }

    const unsubs: Array<() => void> = [];
    let resultsHydrated = false;
    let marksHydrated = false;
    setMarksSyncing(true);
    const finishMarksHydrationCheck = () => {
      if (resultsHydrated && marksHydrated) {
        setMarksSyncing(false);
      }
    };

    // 1. Current user profile (merge by uid cleanly, preserving active compressed 300x300 photo & role)
    unsubs.push(
      onSnapshot(
        doc(db, 'users', firebaseUser.uid),
        (snap) => {
          if (snap.exists()) {
            const incomingProfile: UserProfile = {
              id: snap.id,
              ...(snap.data() as Omit<UserProfile, 'id'>),
            };
            const cachedMedia = { ...getLocalProfileMediaSync(), ...profileMediaCacheRef.current };
            setCurrentProfile((prev) =>
              mergeUserProfilePreservingSession(prev, incomingProfile, cachedMedia)
            );
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`)
      )
    );

    // 2. Users collection (headteacher/admin lists all, others list own)
    const usersQuery =
      isBootstrappedHT || actualRole === 'headteacher' || actualRole === 'admin'
        ? query(collection(db, 'users'), where('schoolId', '==', SCHOOL_ID))
        : query(collection(db, 'users'), where('uid', '==', firebaseUser.uid));
    unsubs.push(
      onSnapshot(
        usersQuery,
        (snap) => {
          const cachedMedia = { ...getLocalProfileMediaSync(), ...profileMediaCacheRef.current };
          setUsers((prev) => {
            const prevPhotoMap = new Map<string, string>();
            for (const pu of prev) {
              const ph = resolvePreferredPhotoUrl(pu.photoDataUrl, pu.avatarUrl);
              if (ph) {
                if (pu.uid) prevPhotoMap.set(pu.uid, ph);
                if (pu.id) prevPhotoMap.set(pu.id, ph);
              }
            }
            return snap.docs.map((d) => {
              const u = { ...(d.data() as Omit<UserProfile, 'id'>), id: d.id };
              const saved =
                getProfileMediaEntryForId(cachedMedia, u.uid) ||
                getProfileMediaEntryForId(cachedMedia, u.id);
              const cleared =
                explicitlyClearedPhotoIdsRef.current.has(u.uid) ||
                explicitlyClearedPhotoIdsRef.current.has(u.id);
              const bestPhoto =
                resolvePreferredPhotoUrl(u.photoDataUrl, u.avatarUrl) ||
                (cleared
                  ? ''
                  : resolvePreferredPhotoUrl(
                      prevPhotoMap.get(u.uid),
                      prevPhotoMap.get(u.id),
                      saved?.photoDataUrl,
                      saved?.avatarUrl
                    ));
              return bestPhoto
                ? { ...u, avatarUrl: bestPhoto, photoDataUrl: bestPhoto }
                : { ...u, avatarUrl: '', photoDataUrl: '' };
            });
          });
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'users')
      )
    );

    // 3. School Settings
    unsubs.push(
      onSnapshot(
        doc(db, 'schoolSettings', 'main'),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data() as Partial<SchoolSettings>;
            const resolvedLogo = resolveSchoolLogoUrl(
              raw.schoolLogoUrl && raw.schoolLogoUrl.trim().length > 0
                ? raw.schoolLogoUrl
                : SCHOOL_LOGO_URL
            );
            const resolvedAddress =
              !raw.address ||
              /dharmagarh|ধর্মগ|ranisonkail|council\s+road|academic\s+zone/i.test(String(raw.address))
                ? DEFAULT_SCHOOL_SETTINGS.address
                : raw.address;
            const resolvedUnionWard =
              !raw.unionWard || /dharmagarh/i.test(String(raw.unionWard))
                ? DEFAULT_SCHOOL_SETTINGS.unionWard
                : raw.unionWard;
            const resolvedUnionWardBn =
              !raw.unionWardBn || /ধর্মগ/i.test(String(raw.unionWardBn))
                ? DEFAULT_SCHOOL_SETTINGS.unionWardBn
                : raw.unionWardBn;
            const resolvedEmisCode =
              !raw.emisCode || String(raw.emisCode).trim() === '00702040143'
                ? DEFAULT_SCHOOL_SETTINGS.emisCode
                : raw.emisCode;
            const remoteMark = raw.markSystem
              ? normalizeMarkSystemConfig(raw.markSystem)
              : null;
            const localMark = getLocalMarkSystemSync();
            const bestMark =
              pickNewestMarkSystem(remoteMark, localMark) || createDefaultMarkSystem();
            if (bestMark.updatedAt) {
              void persistMarkSystemLocally(bestMark);
            }
            const cleanHtName = sanitizeHeadteacherName(raw.headteacherName, 'Md Sohel Rana');
            const cleanHtNameBn = sanitizeHeadteacherNameBn(
              raw.headteacherNameBn,
              'মোঃ সোহেল রানা'
            );
            const mergedSettings: SchoolSettings = {
              ...DEFAULT_SCHOOL_SETTINGS,
              ...raw,
              headteacherName: cleanHtName,
              headteacherNameBn: cleanHtNameBn,
              schoolNameBn:
                !raw.schoolNameBn || raw.schoolNameBn === 'কাউন্সিল কলেজিয়েট স্কুল অ্যান্ড কলেজ'
                  ? DEFAULT_SCHOOL_SETTINGS.schoolNameBn
                  : raw.schoolNameBn,
              establishedYear: raw.establishedYear || '2024',
              unionWard: resolvedUnionWard,
              unionWardBn: resolvedUnionWardBn,
              emisCode: resolvedEmisCode,
              address: resolvedAddress,
              schoolLogoUrl: resolvedLogo,
              markSystem: bestMark,
            };
            setSettings(mergedSettings);
            void persistSchoolSettingsLocally(mergedSettings);
            setCachedSchoolLogo(resolvedLogo);

            // Auto-heal Firestore schoolSettings/main if it contained a stale Tabassum entry
            if (
              (isBlockedTabassumName(raw.headteacherName) ||
                isBlockedTabassumName(raw.headteacherNameBn)) &&
              (actualRole === 'headteacher' || actualRole === 'admin')
            ) {
              void updateDoc(doc(db, 'schoolSettings', 'main'), {
                headteacherName: cleanHtName,
                headteacherNameBn: cleanHtNameBn,
                updatedAt: serverTimestamp(),
              }).catch(() => {
                // Non-blocking cleanup
              });
            }
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'schoolSettings/main')
      )
    );

    const bindSchoolCollection = <T extends { id: string }>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      transform?: (items: T[]) => T[]
    ) => {
      const q = query(collection(db, colName), where('schoolId', '==', SCHOOL_ID));
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const rawList = snap.docs.map((d) => ({
              ...(d.data() as Record<string, unknown>),
              id: d.id,
            })) as T[];
            setter(transform ? transform(rawList) : rawList);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, colName)
        )
      );
    };

    bindSchoolCollection<StudentRecord>('students', (nextVal) => {
      setStudents((prev) => {
        const list = typeof nextVal === 'function' ? nextVal(prev) : nextVal;
        const prevPhotoMap = new Map<string, string>();
        for (const ps of prev) {
          const ph = resolvePreferredPhotoUrl(ps.photoDataUrl, ps.avatarUrl);
          if (ph && ps.id) prevPhotoMap.set(ps.id, ph);
        }
        const cachedMedia = { ...getLocalProfileMediaSync(), ...profileMediaCacheRef.current };
        return list.map((s) => {
          // Strictly look up student photo under unique student.id only (never ownerId or phone)
          const saved = getProfileMediaEntryForId(cachedMedia, s.id);
          const cleared = explicitlyClearedPhotoIdsRef.current.has(s.id);
          const bestPhoto =
            resolvePreferredPhotoUrl(s.photoDataUrl, s.avatarUrl) ||
            (cleared
              ? ''
              : resolvePreferredPhotoUrl(
                  prevPhotoMap.get(s.id),
                  saved?.photoDataUrl,
                  saved?.avatarUrl
                ));
          return bestPhoto
            ? { ...s, avatarUrl: bestPhoto, photoDataUrl: bestPhoto }
            : { ...s, avatarUrl: '', photoDataUrl: '' };
        });
      });
    });
    bindSchoolCollection<StaffMember>('staff', (nextVal) => {
      setStaff((prev) => {
        const list = typeof nextVal === 'function' ? nextVal(prev) : nextVal;
        const prevPhotoMap = new Map<string, string>();
        for (const pm of prev) {
          const ph = resolvePreferredPhotoUrl(pm.photoDataUrl, pm.avatarUrl);
          if (ph && pm.id) prevPhotoMap.set(pm.id, ph);
        }
        const cachedMedia = { ...getLocalProfileMediaSync(), ...profileMediaCacheRef.current };
        return list
          .filter((m) => !isBlockedTabassumName(m.fullName) && !isBlockedTabassumName(m.fullNameBn))
          .map((m) => {
            const saved = getProfileMediaEntryForId(cachedMedia, m.id);
            const cleared = explicitlyClearedPhotoIdsRef.current.has(m.id);
            const bestPhoto =
              resolvePreferredPhotoUrl(m.photoDataUrl, m.avatarUrl) ||
              (cleared
                ? ''
                : resolvePreferredPhotoUrl(
                    prevPhotoMap.get(m.id),
                    saved?.photoDataUrl,
                    saved?.avatarUrl
                  ));
            return bestPhoto
              ? { ...m, avatarUrl: bestPhoto, photoDataUrl: bestPhoto }
              : { ...m, avatarUrl: '', photoDataUrl: '' };
          });
      });
    });
    bindSchoolCollection<AttendanceRecord>('attendance', setAttendance);
    bindSchoolCollection<NoticeRecord>('notices', setNotices);
    bindSchoolCollection<AdmissionRecord>('admissions', setAdmissions);
    bindSchoolCollection<ExamRoutineRecord>('examRoutines', setExamRoutines);
    bindSchoolCollection<MasterExamRoutineRecord>('examRoutineSheets', setExamRoutineSheets);
    bindSchoolCollection<ExamScheduleRecord>('examSchedules', setExamSchedules);
    // Live results listener (never wipes historical marks or in-flight atomic batch writes)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'results'), where('schoolId', '==', SCHOOL_ID)),
        (snap) => {
          const rawList = snap.docs.map((d) => ({
            ...(d.data() as Record<string, unknown>),
            id: d.id,
          })) as ExamResultRecord[];
          if (!marksBatchWriteInFlightRef.current) {
            setResults(rawList);
            void persistResultsLocally(rawList);
          }
          resultsHydrated = true;
          finishMarksHydrationCheck();
        },
        (err) => {
          resultsHydrated = true;
          finishMarksHydrationCheck();
          handleFirestoreError(err, OperationType.LIST, 'results');
        }
      )
    );

    // Live atomic per-subject /marks listener (deterministic composite IDs so concurrent entries never clobber)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'marks'), where('schoolId', '==', SCHOOL_ID)),
        (snap) => {
          const liveMarks = snap.docs.map((d) => ({
            ...(d.data() as Record<string, unknown>),
            id: d.id,
          })) as SubjectMarkCloudDoc[];
          if (!marksBatchWriteInFlightRef.current) {
            setAtomicMarks(liveMarks);
          }
          marksHydrated = true;
          finishMarksHydrationCheck();
        },
        (err) => {
          marksHydrated = true;
          finishMarksHydrationCheck();
          handleFirestoreError(err, OperationType.LIST, 'marks');
        }
      )
    );

    // Strictly restrict Economic Account collections (fees, teacherSalaries, schoolExpenses)
    // to Admin and Headteacher accounts only.
    if (actualRole === 'headteacher' || actualRole === 'admin') {
      bindSchoolCollection<FeeReceiptRecord>('fees', setFees);
      bindSchoolCollection<TeacherSalaryTransaction>('teacherSalaries', setTeacherSalaries);
      bindSchoolCollection<SchoolExpenseRecord>('schoolExpenses', setSchoolExpenses);
    } else {
      setFees([]);
      setTeacherSalaries([]);
      setSchoolExpenses([]);
    }

    // Live approval queue listener
    const approvalsQuery =
      actualRole === 'headteacher' || actualRole === 'admin'
        ? query(collection(db, 'adminApprovalRequests'), where('schoolId', '==', SCHOOL_ID))
        : query(
            collection(db, 'adminApprovalRequests'),
            where('schoolId', '==', SCHOOL_ID),
            where('requestedByUid', '==', firebaseUser.uid)
          );
    unsubs.push(
      onSnapshot(
        approvalsQuery,
        (snap) => {
          const liveReqs = snap.docs.map((d) => ({
            ...(d.data() as Record<string, unknown>),
            id: d.id,
          })) as AdminApprovalRequest[];
          setAdminApprovalRequests((prev) => {
            const merged = mergeAdminApprovalRequests(prev, liveReqs);
            saveAdminApprovalRequests(merged);
            return merged;
          });
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'adminApprovalRequests')
      )
    );

    bindSchoolCollection<LeaveRecord>('leaves', setLeaves);
    bindSchoolCollection<CertificateRecord>('certificates', setCertificates);
    bindSchoolCollection<NotificationRecord>('notifications', (next) =>
      setNotifications((prev) => {
        const incoming = typeof next === 'function' ? next(prev) : next;
        const merged = mergeIncomingNotifications(incoming);
        return areNotificationListsEquivalent(prev, merged) ? prev : merged;
      })
    );
    bindSchoolCollection<PhoneRegistryRecord>('phoneRegistry', setPhoneRegistry);

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [actualRole, authReady, firebaseUser, isBootstrappedHT, isMobileMode, mergeUserProfilePreservingSession]);

  // Keep localStorage mirror of Google Drive URL and last sync timestamp in sync with loaded settings
  useEffect(() => {
    const effectiveUrl = resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);
    if (effectiveUrl && isValidGoogleDriveWebhookUrl(effectiveUrl)) {
      setStoredGdriveUrl(effectiveUrl);
    }
    if (settings.googleDriveLastSyncAt) {
      setCloudLastSyncAt((prev) =>
        !prev || settings.googleDriveLastSyncAt! > prev ? settings.googleDriveLastSyncAt! : prev
      );
      setStoredGdriveLastSyncAt(settings.googleDriveLastSyncAt);
    }
  }, [settings.googleDriveBackupUrl, settings.googleDriveLastSyncAt]);

  // Helper to push the latest database JSON snapshot to Google Drive
  const executeGoogleDrivePush = useCallback(
    async (
      targetUrl: string,
      snapshotJson: string,
      fingerprint: string,
      opts?: { silent?: boolean; isTest?: boolean }
    ): Promise<string> => {
      if (syncInFlightRef.current && !opts?.isTest) {
        return cloudLastSyncAt;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setGdrivePendingSync(true);
        setCloudSyncStatus('offline');
        setCloudSyncError('');
        if (!opts?.silent) {
          throw new Error('Offline — changes saved locally and will sync automatically when online.');
        }
        return cloudLastSyncAt;
      }

      syncInFlightRef.current = true;
      setCloudSyncStatus('syncing');
      setCloudSyncError('');
      try {
        // Strict Deduplication + Diff-Before-Push:
        // Fetch the single persistent ccsc_school_master_data.json file first, deduplicate every
        // collection, and upload/patch IN PLACE ONLY when local records actually changed.
        const localParsed = JSON.parse(snapshotJson) as CloudSnapshotCollections;
        const explicitDeleted = getExplicitDeletedIdsSync();
        let payloadToPush = snapshotJson;
        let shouldUpload = true;

        if (!opts?.isTest) {
          let remoteSnap: CloudSnapshotCollections | null = null;
          try {
            const remoteRes = await Promise.race([
              fetchBackupFromGoogleDrive(targetUrl),
              new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 6500)),
            ]);
            if (remoteRes && backupHasMeaningfulRecords(remoteRes.parsed)) {
              remoteSnap = remoteRes.parsed as unknown as CloudSnapshotCollections;
            }
          } catch {
            // If remote read times out or master file does not exist yet, deduplicate local and patch
          }

          const diff = diffAndMergeDriveSnapshots(
            localParsed,
            remoteSnap,
            explicitDeleted,
            settings.markSystem?.gradeScale
          );

          if (remoteSnap && !diff.hasLocalChanges) {
            shouldUpload = false;
          } else {
            payloadToPush = JSON.stringify({
              version: 2,
              fileName: MASTER_DRIVE_BACKUP_FILE_NAME,
              folderName: MASTER_DRIVE_SYNC_FOLDER_NAME,
              syncMode: 'patch_in_place',
              schoolId: SCHOOL_ID,
              exportedAt: new Date().toISOString(),
              marksWipeVersion: MARKS_WIPE_VERSION,
              ...diff.merged,
            });
          }
        } else {
          const dedupedOnly = deduplicateSchoolSnapshot(
            localParsed,
            explicitDeleted,
            settings.markSystem?.gradeScale
          );
          payloadToPush = JSON.stringify({
            version: 2,
            fileName: MASTER_DRIVE_BACKUP_FILE_NAME,
            folderName: MASTER_DRIVE_SYNC_FOLDER_NAME,
            syncMode: 'patch_in_place',
            schoolId: SCHOOL_ID,
            exportedAt: new Date().toISOString(),
            marksWipeVersion: MARKS_WIPE_VERSION,
            ...dedupedOnly,
          });
        }

        if (!shouldUpload) {
          const nowIso = cloudLastSyncAt || new Date().toISOString();
          lastSyncedFingerprintRef.current = fingerprint;
          setGdrivePendingSync(false);
          setCloudSyncStatus('synced');
          setCloudSyncError('');
          return nowIso;
        }

        const { syncedAt } = await pushBackupToGoogleDrive(targetUrl, payloadToPush, {
          isTest: opts?.isTest,
        });
        lastSyncedFingerprintRef.current = fingerprint;
        setCloudLastSyncAt(syncedAt);
        setStoredGdriveLastSyncAt(syncedAt);
        setGdrivePendingSync(false);
        setCloudSyncStatus('synced');
        setCloudSyncError('');
        return syncedAt;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Drive sync failed';
        const offlineFailure =
          (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          msg === 'Offline' ||
          /failed to fetch|networkerror/i.test(msg);
        setGdrivePendingSync(true);
        if (offlineFailure) {
          setCloudSyncStatus('offline');
          setCloudSyncError('');
        } else {
          setCloudSyncStatus('error');
          setCloudSyncError(msg);
        }
        if (!opts?.silent) {
          throw err;
        }
        return cloudLastSyncAt;
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [cloudLastSyncAt, settings.markSystem?.gradeScale]
  );

  // Track browser online/offline transitions and auto-flush pending cloud sync immediately on reconnect
  useEffect(() => {
    const handleOffline = () => {
      setIsOnline(false);
      const activeUrl = resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);
      if (activeUrl) {
        setCloudSyncStatus('offline');
      }
    };
    const handleOnline = () => {
      setIsOnline(true);
      const activeUrl = resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);
      if (!authUser || !activeUrl) return;
      const hasPending =
        getGdrivePendingSync() ||
        (latestFingerprintRef.current &&
          latestFingerprintRef.current !== lastSyncedFingerprintRef.current);
      if (hasPending && latestSnapshotRef.current) {
        void executeGoogleDrivePush(
          activeUrl,
          latestSnapshotRef.current,
          latestFingerprintRef.current,
          { silent: true }
        );
      } else if (cloudLastSyncAt) {
        setCloudSyncStatus('synced');
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [authUser, cloudLastSyncAt, executeGoogleDrivePush, settings.googleDriveBackupUrl]);

  // Reset sync hydration tracking when user logs out
  useEffect(() => {
    if (!authUser) {
      syncHydratedRef.current = false;
      lastSyncedFingerprintRef.current = '';
    }
  }, [authUser]);

  // Continuously mirror authenticated school records to localStorage + IndexedDB FIRST,
  // and automatically push a real-time background POST (Content-Type: text/plain) to Google Drive on every change.
  useEffect(() => {
    if (!authUser) return;

    const settingsForFingerprint = {
      ...settings,
      googleDriveLastSyncAt: undefined,
      updatedAt: undefined,
    };
    const coreSnapshotObj = {
      version: 2,
      schoolId: SCHOOL_ID,
      settings: settingsForFingerprint,
      users,
      students,
      staff,
      attendance,
      notices,
      admissions,
      examRoutines,
      examRoutineSheets,
      examSchedules,
      results,
      fees,
      teacherSalaries,
      schoolExpenses,
      leaves,
      certificates,
      notifications,
      adminApprovalRequests,
      phoneRegistry,
      deletedIds: getExplicitDeletedIdsSync(),
      deletedAccountIds: getDeletedAccountIdsSync(),
    };
    const fingerprint = JSON.stringify(coreSnapshotObj);
    const fullSnapshotJson = JSON.stringify({
      ...coreSnapshotObj,
      exportedAt: new Date().toISOString(),
      marksWipeVersion: MARKS_WIPE_VERSION,
      settings,
    });

    latestFingerprintRef.current = fingerprint;
    latestSnapshotRef.current = fullSnapshotJson;

    // 1. Always save locally first (localStorage + IndexedDB)
    saveLocalDbSnapshot(fullSnapshotJson);
    const localTimer = window.setTimeout(() => {
      void persistSchoolSnapshotLocally({
        settings,
        users,
        students,
        staff,
        attendance,
        notices,
        admissions,
        examRoutines,
        examRoutineSheets,
        examSchedules,
        results,
        fees,
        teacherSalaries,
        schoolExpenses,
        leaves,
        certificates,
        notifications,
      });
    }, 450);

    // 2. Real-time Google Drive Auto-Sync (1.5s debounce)
    const activeUrl = resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);
    if (!activeUrl) {
      return () => window.clearTimeout(localTimer);
    }

    // Allow initial state hydration to finish before watching deltas (unless an offline sync is pending)
    if (!syncHydratedRef.current) {
      const hydrateTimer = window.setTimeout(() => {
        syncHydratedRef.current = true;
        if (getGdrivePendingSync()) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setCloudSyncStatus('offline');
          } else {
            void executeGoogleDrivePush(activeUrl, fullSnapshotJson, fingerprint, { silent: true });
          }
        } else {
          lastSyncedFingerprintRef.current = fingerprint;
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setCloudSyncStatus('offline');
          } else if (cloudLastSyncAt || settings.googleDriveLastSyncAt) {
            setCloudSyncStatus('synced');
          }
        }
      }, 1500);
      return () => {
        window.clearTimeout(localTimer);
        window.clearTimeout(hydrateTimer);
      };
    }

    if (Date.now() < suppressAutoSyncUntilRef.current) {
      lastSyncedFingerprintRef.current = fingerprint;
      return () => window.clearTimeout(localTimer);
    }

    if (fingerprint === lastSyncedFingerprintRef.current && !getGdrivePendingSync()) {
      return () => window.clearTimeout(localTimer);
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setGdrivePendingSync(true);
      setCloudSyncStatus('offline');
      return () => window.clearTimeout(localTimer);
    }

    const syncTimer = window.setTimeout(() => {
      void executeGoogleDrivePush(activeUrl, fullSnapshotJson, fingerprint, { silent: true });
    }, 1500);

    return () => {
      window.clearTimeout(localTimer);
      window.clearTimeout(syncTimer);
    };
  }, [
    admissions,
    attendance,
    authUser,
    certificates,
    cloudLastSyncAt,
    examRoutineSheets,
    examRoutines,
    examSchedules,
    executeGoogleDrivePush,
    fees,
    teacherSalaries,
    schoolExpenses,
    leaves,
    notices,
    notifications,
    adminApprovalRequests,
    phoneRegistry,
    results,
    settings,
    staff,
    students,
    users,
  ]);

  // NEVER block account creation/editing on matching mobile numbers.
  // Any matching phone/name/class+roll/NID is preserved intact and surfaced via Headteacher Alert + Match Review Modal.
  const checkDuplicatePhone = useCallback(
    async (
      _normalized: string,
      _excludeEntityIds?: string | string[],
      _options?: { allowStudentSiblingShare?: boolean }
    ) => {
      return;
    },
    []
  );

  const registerPhoneLock = useCallback(
    async (
      normalized: string,
      entityType: PhoneRegistryRecord['entityType'],
      entityId: string
    ) => {
      if (!normalized || !authUser) return;
      const regId = phoneToRegistryId(normalized);
      try {
        await setDoc(doc(db, 'phoneRegistry', regId), {
          normalizedPhone: normalized,
          entityType,
          entityId,
          ownerId: authUser.uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `phoneRegistry/${regId}`);
      }
    },
    [authUser]
  );

  const releasePhoneLock = useCallback(
    async (normalized?: string, entityIds?: string | string[]) => {
      const idSet = new Set<string>(
        (Array.isArray(entityIds) ? entityIds : entityIds ? [entityIds] : [])
          .map((id) => String(id || '').trim())
          .filter(Boolean)
      );
      const regIdsToDelete = new Set<string>();
      if (normalized) {
        regIdsToDelete.add(phoneToRegistryId(normalized));
      }
      for (const r of phoneRegistry) {
        if (
          (normalized && isSamePhoneNumber(r.normalizedPhone, normalized)) ||
          (idSet.size > 0 && idSet.has(r.entityId))
        ) {
          regIdsToDelete.add(r.id);
        }
      }
      for (const regId of regIdsToDelete) {
        try {
          await deleteDoc(doc(db, 'phoneRegistry', regId));
        } catch {
          // Ignore if lock was not present
        }
      }
    },
    [phoneRegistry]
  );

  const pushNotificationDoc = useCallback(
    async (
      title: string,
      message: string,
      category: NotificationRecord['category'],
      targetUid = 'all',
      relatedEntityType?: NotificationRecord['relatedEntityType'],
      relatedEntityId?: string
    ) => {
      if (!authUser) return;
      const targetRoles: UserRole[] | undefined =
        targetUid === 'headteacher'
          ? ['headteacher']
          : targetUid === 'admin_only'
            ? ['admin']
            : targetUid === 'admins'
              ? ['headteacher', 'admin', 'assistant_headteacher']
              : targetUid === 'all'
                ? ALL_SCHOOL_ROLES
                : undefined;
      const targetUserIds =
        targetUid && !['all', 'headteacher', 'admin_only', 'admins', 'late_managers'].includes(targetUid)
          ? [targetUid]
          : undefined;
      triggerNotification({
        title: title.slice(0, 180),
        message: message.slice(0, 700),
        type: category,
        targetUid,
        ...(targetRoles ? { targetRoles } : {}),
        ...(targetUserIds ? { targetUserIds } : {}),
        ...(relatedEntityType ? { relatedEntityType } : {}),
        ...(relatedEntityId ? { relatedEntityId: relatedEntityId.slice(0, 128), referenceId: relatedEntityId.slice(0, 128) } : {}),
        createdBy: authUser.uid,
      });
    },
    [authUser, triggerNotification]
  );

  // Automatic Daily Auto-Absence Engine & Staff Cutoff Alert
  // Marks all remaining ACTIVE students & staff (not Present/Late/Leave and not on approved Leave) as 'absent'
  // strictly after a valid Attendance Cutoff Time (>= Start Time) on non-holiday school days (Asia/Dhaka).
  const autoAbsenceLastSigRef = useRef<string>('');
  const autoAbsenceInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    const canRunAutoAbsence =
      Boolean(authUser) &&
      ['headteacher', 'assistant_headteacher', 'admin', 'teacher', 'staff', 'accountant'].includes(
        effectiveRole
      );
    if (!canRunAutoAbsence) return;
    if (settings.attendanceCutoffEnabled === false) return;

    const runDailyAutoAbsenceCheck = async () => {
      if (autoAbsenceInFlightRef.current) return;
      const today = getTodayISO();
      const holidayInfo = getSchoolHolidayInfoForDate(today, settings);
      if (holidayInfo.isHoliday) return; // Never run on Fridays, pre-loaded BD holidays, or configured Government Leave dates

      const nowHHMM = getCurrentHHMM();
      const cutoffState = evaluateAttendanceCutoffState(settings, nowHHMM);
      if (!cutoffState.isScheduleValid || !cutoffState.isPastCutoff) return; // Never run before Start Time or before valid Cutoff

      const normalizeNameKey = (v?: string) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');

      const hasApprovedLeaveFor = (ids: Array<string | undefined>, fullName: string) => {
        const idSet = new Set(ids.filter((x): x is string => Boolean(x && x.trim())));
        const nameKey = normalizeNameKey(fullName);
        return leaves.some((l) => {
          if (l.status !== 'approved') return false;
          if (!l.startDate || !l.endDate) return false;
          if (today < l.startDate || today > l.endDate) return false;
          if (l.applicantId && idSet.has(l.applicantId)) return true;
          if (nameKey && normalizeNameKey(l.applicantName) === nameKey) return true;
          return false;
        });
      };

      const todayStudentRecordIds = new Set<string>();
      const todayStaffRecordIds = new Set<string>();
      for (const a of attendance) {
        if (a.date !== today) continue;
        if (a.targetType === 'student') todayStudentRecordIds.add(a.targetId);
        if (a.targetType === 'staff') todayStaffRecordIds.add(a.targetId);
      }

      const activeStudents = students.filter((s) => s.status !== 'alumni' && s.status !== 'left');
      const activeStaff = staff.filter((m) => m.status !== 'inactive');

      const missingStudents = activeStudents.filter(
        (s) =>
          !todayStudentRecordIds.has(s.id) &&
          !hasApprovedLeaveFor([s.id, s.ownerId], s.fullName)
      );
      const missingStaff = activeStaff.filter(
        (m) =>
          !todayStaffRecordIds.has(m.id) &&
          !hasApprovedLeaveFor([m.id, m.ownerId], m.fullName)
      );

      // 1. Persist deterministic YYYY-MM-DD_MemberID Auto-Absence records when any active member is unmarked
      if (missingStudents.length > 0 || missingStaff.length > 0) {
        const missingSig = [
          today,
          cutoffState.cutoffTimeStr,
          ...missingStudents.map((s) => `stu:${s.id}`).sort(),
          ...missingStaff.map((m) => `stf:${m.id}`).sort(),
        ].join('|');

        if (autoAbsenceLastSigRef.current !== missingSig) {
          autoAbsenceInFlightRef.current = true;
          try {
            if (isMobileMode) {
              await runSchoolActionApi('runAutoAbsence', { date: today });
              autoAbsenceLastSigRef.current = missingSig;
              try {
                await refreshServerState();
              } catch {
                // Non-fatal refresh error
              }
            } else if (authUser) {
              const allWrites: Array<{ docId: string; payload: Record<string, unknown> }> = [];
              for (const s of missingStudents) {
                allWrites.push({
                  docId: buildAttendanceDocId(today, s.id),
                  payload: {
                    date: today,
                    targetType: 'student',
                    targetId: s.id,
                    targetName: s.fullName.slice(0, 120),
                    className: (s.className || '').slice(0, 40),
                    rollNumber: (s.rollNumber || '').slice(0, 30),
                    status: 'absent',
                    inTime: '',
                    isAutoAbsent: true,
                    markedBy: authUser.uid,
                    schoolId: SCHOOL_ID,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  },
                });
              }
              for (const m of missingStaff) {
                allWrites.push({
                  docId: buildAttendanceDocId(today, m.id),
                  payload: {
                    date: today,
                    targetType: 'staff',
                    targetId: m.id,
                    targetName: m.fullName.slice(0, 120),
                    roleType: (m.roleType || 'teacher').slice(0, 40),
                    status: 'absent',
                    inTime: '',
                    outTime: '',
                    workMinutes: 0,
                    overtimeMinutes: 0,
                    withinGeofence: false,
                    isAutoAbsent: true,
                    markedBy: authUser.uid,
                    schoolId: SCHOOL_ID,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  },
                });
              }

              // Commit in Firestore batches of 400 (well within 500-op Firestore batch limit)
              for (let i = 0; i < allWrites.length; i += 400) {
                const chunk = allWrites.slice(i, i + 400);
                const batch = writeBatch(db);
                for (const item of chunk) {
                  batch.set(doc(db, 'attendance', item.docId), item.payload, { merge: false });
                }
                await batch.commit();
              }
              autoAbsenceLastSigRef.current = missingSig;
            }
          } catch {
            // Silently retry on next 60s tick if offline or transient error
          } finally {
            autoAbsenceInFlightRef.current = false;
          }
        }
      }

      // 2. Absence push/in-app bell notifications are intentionally disabled.
      // Auto-absent records saved above remain fully visible in Daily/Monthly Attendance Reports & Absence Call List.
    };

    void runDailyAutoAbsenceCheck();
    const timer = window.setInterval(() => {
      void runDailyAutoAbsenceCheck();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [
    attendance,
    authUser,
    effectiveRole,
    isMobileMode,
    leaves,
    refreshServerState,
    settings,
    staff,
    students,
    triggerNotification,
  ]);

  const loginWithMobile: SchoolContextValue['loginWithMobile'] = useCallback(
    async (input) => {
      setAuthSigningIn(true);
      try {
        const res = await loginWithMobileApi(input);
        if (res.requiresSiblingSelection && Array.isArray(res.siblings) && res.siblings.length > 1) {
          return res;
        }
        if (!res.user) {
          throw new Error('Unable to complete login.');
        }
        setMobileUser(res.user);
        setCurrentProfile(res.user);
        setSiblingAccounts(Array.isArray(res.siblingAccounts) ? res.siblingAccounts : []);
        setNeedsInitialSetup(false);
        await refreshServerState();
        pushToast('success', 'Signed in to Council Collegiate School & College');
        return res;
      } finally {
        setAuthSigningIn(false);
      }
    },
    [pushToast, refreshServerState]
  );

  const switchSiblingAccount: SchoolContextValue['switchSiblingAccount'] = useCallback(
    async (targetUid: string) => {
      if (!targetUid) return;
      setAuthSigningIn(true);
      try {
        const res = await switchSiblingAccountApi(targetUid);
        setMobileUser(res.user);
        setCurrentProfile(res.user);
        if (Array.isArray(res.siblingAccounts)) {
          setSiblingAccounts(res.siblingAccounts);
        }
        await refreshServerState();
        pushToast('success', `Switched to ${res.user.fullName}'s profile`);
      } catch (err) {
        pushToast(
          'error',
          err instanceof Error ? err.message : 'Unable to switch sibling account.'
        );
      } finally {
        setAuthSigningIn(false);
      }
    },
    [pushToast, refreshServerState]
  );

  const registerWithMobile: SchoolContextValue['registerWithMobile'] = useCallback(
    async (input) => {
      setAuthSigningIn(true);
      try {
        const res = await registerWithMobileApi(input);
        if (res.pendingApproval || res.user?.status === 'pending') {
          const msg =
            res.message ||
            'Registration submitted! Your account is awaiting Headteacher or Admin approval.';
          pushToast('success', msg);
          return { pendingApproval: true, message: msg };
        }
        setMobileUser(res.user);
        setCurrentProfile(res.user);
        setNeedsInitialSetup(false);
        await refreshServerState();
        const msg = res.message || 'Account created and signed in.';
        pushToast('success', msg);
        return { pendingApproval: false, message: msg };
      } finally {
        setAuthSigningIn(false);
      }
    },
    [pushToast, refreshServerState]
  );

  const changePassword: SchoolContextValue['changePassword'] = useCallback(
    async (input) => {
      const res = await changePasswordApi(input);
      if (res.user) {
        setMobileUser(res.user);
        setCurrentProfile(res.user);
        if (res.user.normalizedPhone) {
          await persistPasswordChangeLocally(res.user.normalizedPhone, res.user.uid);
        }
      }
      await refreshServerState();
      pushToast('success', res.message || 'New password saved permanently.');
      return res.message || 'New password saved permanently.';
    },
    [pushToast, refreshServerState]
  );

  const loginWithGoogle = useCallback(async () => {
    if (signingInRef.current || auth.currentUser) return;
    signingInRef.current = true;
    setAuthSigningIn(true);
    try {
      const provider = createGoogleProvider();
      await signInWithPopup(auth, provider, browserPopupRedirectResolver);
      pushToast('success', 'Signed in to Council Collegiate School & College');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const msg = err instanceof Error ? err.message : 'Sign-in failed';
      if (auth.currentUser) {
        pushToast('success', 'Signed in to Council Collegiate School & College');
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        pushToast('info', 'Google sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        pushToast('error', 'Popup was blocked by your browser. Please allow popups for this site.');
      } else {
        pushToast('error', msg);
      }
    } finally {
      signingInRef.current = false;
      setAuthSigningIn(false);
    }
  }, [pushToast]);

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } catch {
      // Ignore network errors when clearing server session
    }
    if (auth.currentUser) {
      try {
        await signOut(auth);
      } catch {
        // Ignore Firebase sign-out errors
      }
    }
    setMobileUser(null);
    setFirebaseUser(null);
    setCurrentProfile(null);
    setRolePreview(null);
    setUsers([]);
    setStudents([]);
    setSiblingAccounts([]);
    setFamilySiblings([]);
    setStaff([]);
    setAttendance([]);
    setNotices([]);
    setAdmissions([]);
    setExamRoutines([]);
    setExamRoutineSheets([]);
    setExamSchedules([]);
    setResults([]);
    setAtomicMarks([]);
    setFees([]);
    setLeaves([]);
    setCertificates([]);
    setNotifications([]);
    setPhoneRegistry([]);
    try {
      const res = await fetchSession();
      setNeedsInitialSetup(Boolean(res.needsInitialSetup));
    } catch {
      // Preserve current state
    }
    pushToast('info', 'Logged out successfully');
  }, [pushToast]);

  const saveSettings = useCallback(
    async (patch: Partial<SchoolSettings>) => {
      if (!authUser) return;
      const sanitizedPatch: Partial<SchoolSettings> = { ...patch };

      const touchesTiming =
        patch.attendanceStartTime !== undefined ||
        patch.lateThresholdTime !== undefined ||
        patch.attendanceCutoffTime !== undefined ||
        patch.standardOutTime !== undefined;
      if (touchesTiming) {
        const candidateStart = patch.attendanceStartTime ?? settings.attendanceStartTime ?? '08:00';
        const candidateLate = patch.lateThresholdTime ?? settings.lateThresholdTime ?? '08:30';
        const candidateCutoff = patch.attendanceCutoffTime ?? settings.attendanceCutoffTime ?? '10:30';
        const candidateOut = patch.standardOutTime ?? settings.standardOutTime ?? '14:00';
        const validation = validateAttendanceScheduleTimes({
          attendanceStartTime: candidateStart,
          lateThresholdTime: candidateLate,
          attendanceCutoffTime: candidateCutoff,
          standardOutTime: candidateOut,
        });
        if (!validation.valid) {
          throw new Error(validation.errorEn || 'Invalid school timing settings.');
        }
        if (patch.attendanceStartTime !== undefined) {
          sanitizedPatch.attendanceStartTime =
            normalizeTimeTo24h(patch.attendanceStartTime) || patch.attendanceStartTime;
        }
        if (patch.lateThresholdTime !== undefined) {
          sanitizedPatch.lateThresholdTime =
            normalizeTimeTo24h(patch.lateThresholdTime) || patch.lateThresholdTime;
        }
        if (patch.attendanceCutoffTime !== undefined) {
          sanitizedPatch.attendanceCutoffTime =
            normalizeTimeTo24h(patch.attendanceCutoffTime) || patch.attendanceCutoffTime;
        }
        if (patch.standardOutTime !== undefined) {
          sanitizedPatch.standardOutTime =
            normalizeTimeTo24h(patch.standardOutTime) || patch.standardOutTime;
        }
      }

      if (patch.schoolHolidays !== undefined) {
        const cleanHolidays = Array.from(
          new Set(
            (Array.isArray(patch.schoolHolidays) ? patch.schoolHolidays : [])
              .map((d) => String(d || '').trim().slice(0, 10))
              .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
          )
        )
          .sort()
          .slice(0, 120);
        sanitizedPatch.schoolHolidays = cleanHolidays;
      }

      if (patch.governmentHolidays !== undefined) {
        sanitizedPatch.governmentHolidays = sanitizeGovernmentHolidayList(
          patch.governmentHolidays,
          settings.academicSession || '2026'
        );
      }

      if (patch.governmentHolidaysCustomizedYears !== undefined) {
        sanitizedPatch.governmentHolidaysCustomizedYears = Array.from(
          new Set(
            (Array.isArray(patch.governmentHolidaysCustomizedYears)
              ? patch.governmentHolidaysCustomizedYears
              : []
            )
              .map((y) => String(y || '').trim().match(/\b(20\d{2})\b/)?.[1] || '')
              .filter(Boolean)
          )
        )
          .sort()
          .slice(0, 20);
      }

      if (patch.resultPublications !== undefined) {
        if (actualRole !== 'headteacher' || effectiveRole !== 'headteacher') {
          throw new Error('Only the Headteacher can publish, schedule, or hold exam results.');
        }
        sanitizedPatch.resultPublications = sanitizeResultPublicationRules(
          patch.resultPublications
        );
      }

      const touchesGeofence =
        patch.schoolLat !== undefined ||
        patch.schoolLng !== undefined ||
        patch.geofenceRadiusMeters !== undefined ||
        patch.campusMapUrl !== undefined;
      if (touchesGeofence) {
        if (
          !['headteacher', 'admin'].includes(actualRole) ||
          !['headteacher', 'admin'].includes(effectiveRole)
        ) {
          throw new Error(
            'Only Headteacher (Md. Sohel Rana) or Admin can update School Campus Geofence & Distance settings.'
          );
        }
        if (patch.schoolLat !== undefined) {
          const latNum = Number(patch.schoolLat);
          if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
            throw new Error('Latitude must be a valid number between -90 and 90.');
          }
          sanitizedPatch.schoolLat = Number(latNum.toFixed(6));
        }
        if (patch.schoolLng !== undefined) {
          const lngNum = Number(patch.schoolLng);
          if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
            throw new Error('Longitude must be a valid number between -180 and 180.');
          }
          sanitizedPatch.schoolLng = Number(lngNum.toFixed(6));
        }
        if (patch.geofenceRadiusMeters !== undefined) {
          sanitizedPatch.geofenceRadiusMeters = normalizeCampusRadiusMeters(
            patch.geofenceRadiusMeters
          );
        }
        if (patch.campusMapUrl !== undefined) {
          sanitizedPatch.campusMapUrl = sanitizeCampusMapUrl(patch.campusMapUrl);
        }
      }

      // Permanently lock the official built-in Council Collegiate School and College logo
      const nextLogo = SCHOOL_LOGO_URL;
      const nextEstablished =
        typeof sanitizedPatch.establishedYear === 'string'
          ? sanitizedPatch.establishedYear.trim().slice(0, 16) || '2024'
          : settings.establishedYear || '2024';
      const nowIso = new Date().toISOString();

      if (isMobileMode) {
        const res = await runSchoolActionApi('saveSettings', {
          ...sanitizedPatch,
          establishedYear: nextEstablished,
          schoolLogoUrl: nextLogo,
        });
        const returnedSettings = (res as { settings?: Partial<SchoolSettings> } | undefined)?.settings;
        const nextMerged: SchoolSettings = {
          ...DEFAULT_SCHOOL_SETTINGS,
          ...settings,
          ...sanitizedPatch,
          ...(returnedSettings || {}),
          establishedYear: nextEstablished,
          schoolLogoUrl: nextLogo,
          updatedAt:
            (returnedSettings?.updatedAt as string | undefined) || nowIso,
        };
        setSettings(nextMerged);
        if (sanitizedPatch.language === 'en' || sanitizedPatch.language === 'bn') {
          uiLanguageRef.current = sanitizedPatch.language;
          setUiLanguageState(sanitizedPatch.language);
          saveUiLanguage(sanitizedPatch.language);
        }
        void persistSchoolSettingsLocally(nextMerged);
        setCachedSchoolLogo(nextLogo);
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        pushToast('success', 'Settings Saved Successfully!');
        return;
      }

      const merged: Record<string, unknown> = {
        ...DEFAULT_SCHOOL_SETTINGS,
        ...settings,
        ...sanitizedPatch,
        establishedYear: nextEstablished,
        schoolLogoUrl: nextLogo,
        schoolId: SCHOOL_ID,
        updatedBy: authUser.uid,
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'schoolSettings', 'main'), merged, { merge: false });
        const localCopy: SchoolSettings = {
          ...DEFAULT_SCHOOL_SETTINGS,
          ...settings,
          ...sanitizedPatch,
          establishedYear: nextEstablished,
          schoolLogoUrl: nextLogo,
          schoolId: SCHOOL_ID,
          updatedBy: authUser.uid,
          updatedAt: nowIso,
        };
        setSettings(localCopy);
        if (sanitizedPatch.language === 'en' || sanitizedPatch.language === 'bn') {
          uiLanguageRef.current = sanitizedPatch.language;
          setUiLanguageState(sanitizedPatch.language);
          saveUiLanguage(sanitizedPatch.language);
        }
        void persistSchoolSettingsLocally(localCopy);
        setCachedSchoolLogo(nextLogo);
        setGdrivePendingSync(true);
        if (sanitizedPatch.markSystem) {
          void persistMarkSystemLocally(normalizeMarkSystemConfig(sanitizedPatch.markSystem));
        }
        pushToast('success', 'Settings Saved Successfully!');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'schoolSettings/main');
      }
    },
    [actualRole, authUser, effectiveRole, isMobileMode, pushToast, refreshServerState, settings]
  );

  const markSystem = useMemo<MarkSystemConfig>(
    () => normalizeMarkSystemConfig(settings.markSystem),
    [settings.markSystem]
  );

  const markSystemRef = useRef<MarkSystemConfig>(markSystem);
  useEffect(() => {
    markSystemRef.current = markSystem;
  }, [markSystem]);

  // Single source of truth: guarantee every student has a globally unique immutable studentId
  // and read-only `siblingIds: string[]` (NEVER collapses distinct students or copies sibling objects)
  const studentDedup = useMemo(
    () => deduplicateStudentProfiles(students, results),
    [results, students]
  );
  const canonicalStudents = useMemo(
    () => syncStudentSiblingIds(studentDedup.students).students,
    [studentDedup.students]
  );

  // Unified live results combining legacy `results` docs and atomic per-subject `/marks` docs,
  // strictly canonicalized against active student profiles so duplicate/orphan rows never render.
  const effectiveResults = useMemo<ExamResultRecord[]>(
    () => mergeAtomicMarksIntoResults(results, atomicMarks, markSystem.gradeScale, canonicalStudents),
    [atomicMarks, canonicalStudents, markSystem.gradeScale, results]
  );

  // SAFETY RULE: NEVER auto-delete, auto-hide, or auto-merge any accounts on load or sync.
  // Instead, detect matching fields across accounts (phone, name, class + roll, Birth Cert / NID)
  // and send a high-priority Headteacher alert so decisions are strictly manual.
  const accountMatchPairs = useMemo<AccountMatchPair[]>(
    () =>
      detectAccountMatches({
        students: canonicalStudents,
        staff,
        users,
        admissions,
        dismissedMap: dismissedAccountMatches,
      }),
    [admissions, canonicalStudents, dismissedAccountMatches, staff, users]
  );

  // Send Headteacher alert notification + chime ONLY for exact Unique ID (Birth Cert/NID) or Full-Profile matches,
  // and automatically prune any stale partial-match alert notifications that no longer qualify.
  useEffect(() => {
    if (!authUser) return;
    if (canonicalStudents.length === 0 && staff.length === 0 && users.length === 0) return;

    const activePairKeys = new Set(accountMatchPairs.map((p) => p.pairKey));

    // Prune stale local `acct_match::` notifications that came from old partial name/phone matches
    const storedNotifs = readStoredNotifications();
    const cleanedStored = storedNotifs.filter((n) => {
      const pk = extractMatchPairKeyFromRef(n.referenceId || n.relatedEntityId);
      if (!pk) return true;
      return activePairKeys.has(pk);
    });
    if (cleanedStored.length !== storedNotifs.length) {
      writeStoredNotifications(cleanedStored);
      setNotifications((prev) =>
        prev.filter((n) => {
          const pk = extractMatchPairKeyFromRef(n.referenceId || n.relatedEntityId);
          if (!pk) return true;
          return activePairKeys.has(pk);
        })
      );
    }

    if (accountMatchPairs.length === 0) return;

    const alreadyAlerted = readAlertedAccountMatches();
    let triggeredAny = false;

    for (const pair of accountMatchPairs) {
      if (alreadyAlerted[pair.pairKey] === pair.matchedFieldsSignature) {
        continue;
      }

      // Mark alerted before emitting so we never loop or duplicate notifications
      markAccountMatchAlerted(pair.pairKey, pair.matchedFieldsSignature);

      const fieldsSummary = pair.matchedFields
        .map((f) => `${getMatchedFieldLabel(f.field, 'en')} (${f.value})`)
        .join(', ');

      const alertTitle =
        pair.matchReason === 'unique_id'
          ? 'Exact Birth Cert / NID Match Detected'
          : pair.matchReason === 'both'
            ? 'Exact ID & Full-Profile Duplicate Detected'
            : 'Full-Profile Duplicate Match Detected';

      triggerNotification({
        title: alertTitle,
        message: `${pair.accountA.fullName || pair.accountA.roleLabel} ↔ ${pair.accountB.fullName || pair.accountB.roleLabel} matched on: ${fieldsSummary}. Tap to review — no account was auto-deleted or merged.`,
        type: 'account',
        relatedEntityType: 'user',
        relatedEntityId: `${ACCOUNT_MATCH_REF_PREFIX}${pair.pairKey}`,
        referenceId: `${ACCOUNT_MATCH_REF_PREFIX}${pair.pairKey}`,
        targetRoles: ['headteacher', 'admin'],
        targetUid: 'headteacher',
        actionTab: 'notifications',
      });
      triggeredAny = true;
    }

    if (
      triggeredAny &&
      (actualRole === 'headteacher' ||
        actualRole === 'admin' ||
        effectiveRole === 'headteacher' ||
        effectiveRole === 'admin')
    ) {
      playNotificationChime();
    }
  }, [
    accountMatchPairs,
    actualRole,
    authUser,
    canonicalStudents.length,
    effectiveRole,
    staff.length,
    triggerNotification,
    users.length,
  ]);

  const keepBothMatchedAccounts = useCallback(
    async (pairKey: string) => {
      const targetPair = accountMatchPairs.find((p) => p.pairKey === pairKey);
      if (!targetPair) {
        setActiveAccountMatchPairKey(null);
        return;
      }
      const nextDismissed = saveDismissedAccountMatch(
        targetPair.pairKey,
        targetPair.matchedFieldsSignature,
        authUser?.uid
      );
      setDismissedAccountMatches(nextDismissed);
      setActiveAccountMatchPairKey((curr) => (curr === pairKey ? null : curr));

      // Mark any linked match alert notifications as seen for current user
      const refTarget = `${ACCOUNT_MATCH_REF_PREFIX}${pairKey}`;
      const viewerId = authUser?.uid || '';
      if (viewerId) {
        const linkedNotifs = notifications.filter(
          (n) => n.referenceId === refTarget || n.relatedEntityId === refTarget
        );
        for (const n of linkedNotifs) {
          markNotificationSeenInStore(n.id, viewerId);
        }
      }
      pushToast('success', 'Both accounts kept — warning badge cleared.');
    },
    [accountMatchPairs, authUser?.uid, notifications, pushToast]
  );

  const manualMergeOrRemoveDuplicateAccount = useCallback(
    async (input: {
      mode: 'merge' | 'remove';
      keep: { kind: AccountEntityKind; id: string };
      remove: { kind: AccountEntityKind; id: string };
      confirmedByHeadteacher: boolean;
    }) => {
      const isHeadteacherOrAdmin =
        actualRole === 'headteacher' ||
        actualRole === 'admin' ||
        effectiveRole === 'headteacher' ||
        effectiveRole === 'admin';
      if (!authUser || !isHeadteacherOrAdmin) {
        throw new Error('Only Headteacher Md Sohel Rana or Admin can manually merge or remove duplicate accounts.');
      }
      if (input.confirmedByHeadteacher !== true) {
        throw new Error('Explicit Headteacher confirmation is required before merging or removing an account.');
      }
      if (input.keep.kind === input.remove.kind && input.keep.id === input.remove.id) {
        throw new Error('Cannot merge or remove an account into itself.');
      }

      const { mode, keep, remove } = input;

      if (isMobileMode) {
        await runSchoolActionApi('manualMergeOrRemoveDuplicateAccount', {
          mode,
          keep,
          remove,
          confirmedByHeadteacher: true,
        });
        const deletedIds = [remove.id];
        if (remove.kind === 'student') deletedIds.push(`usr_stu_${remove.id}`);
        if (remove.kind === 'staff') deletedIds.push(`usr_stf_${remove.id}`);
        await recordDeletedAccountIdsLocally(deletedIds);
        setGdrivePendingSync(true);
        await refreshServerState();
        setActiveAccountMatchPairKey(null);
        pushToast(
          'success',
          mode === 'merge'
            ? 'Accounts manually merged and duplicate removed by Headteacher.'
            : 'Duplicate account manually removed by Headteacher.'
        );
        return;
      }

      // Firestore mode: strictly perform the explicitly confirmed merge/remove ONLY
      const nowIso = new Date().toISOString();

      if (mode === 'merge' && keep.kind === 'student' && remove.kind === 'student') {
        const keepStu = students.find((s) => s.id === keep.id);
        const remStu = students.find((s) => s.id === remove.id);
        if (keepStu && remStu) {
          const mergedPatch: Partial<StudentRecord> = {};
          const copyIfMissing = <K extends keyof StudentRecord>(field: K) => {
            const cur = keepStu[field];
            const src = remStu[field];
            if ((cur === undefined || cur === null || String(cur).trim() === '') && src !== undefined && src !== null && String(src).trim() !== '') {
              mergedPatch[field] = src;
            }
          };
          copyIfMissing('fullNameBn');
          copyIfMissing('fatherName');
          copyIfMissing('fatherNameBn');
          copyIfMissing('motherName');
          copyIfMissing('motherNameBn');
          copyIfMissing('guardianName');
          copyIfMissing('guardianNameBn');
          copyIfMissing('birthCertificateNo');
          copyIfMissing('fatherNidNo');
          copyIfMissing('motherNidNo');
          copyIfMissing('dateOfBirth');
          copyIfMissing('bloodGroup');
          copyIfMissing('gender');
          copyIfMissing('address');
          copyIfMissing('avatarUrl');
          copyIfMissing('phoneNumber');
          copyIfMissing('normalizedPhone');
          if (Object.keys(mergedPatch).length > 0) {
            await setDoc(
              doc(db, 'students', keepStu.id),
              { ...mergedPatch, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
          }
          // Reassign related records pointing to removed student -> kept student
          for (const res of results.filter((r) => r.studentId === remStu.id)) {
            await setDoc(
              doc(db, 'results', res.id),
              { studentId: keepStu.id, studentName: keepStu.fullName, rollNumber: keepStu.rollNumber, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
          }
          for (const att of attendance.filter((a) => a.targetType === 'student' && a.targetId === remStu.id)) {
            await setDoc(
              doc(db, 'attendance', att.id),
              { targetId: keepStu.id, targetName: keepStu.fullName, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
          }
          for (const fee of fees.filter((f) => f.studentId === remStu.id)) {
            await setDoc(
              doc(db, 'fees', fee.id),
              { studentId: keepStu.id, studentName: keepStu.fullName, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
          }
          for (const cert of certificates.filter((c) => c.studentId === remStu.id)) {
            await setDoc(
              doc(db, 'certificates', cert.id),
              { studentId: keepStu.id, studentName: keepStu.fullName, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
          }
          setStudents((prev) =>
            prev
              .map((s) => (s.id === keepStu.id ? { ...s, ...mergedPatch, updatedAt: nowIso } : s))
              .filter((s) => s.id !== remStu.id)
          );
        }
      } else if (mode === 'merge' && keep.kind === 'staff' && remove.kind === 'staff') {
        const keepSt = staff.find((s) => s.id === keep.id);
        const remSt = staff.find((s) => s.id === remove.id);
        if (keepSt && remSt) {
          const mergedPatch: Partial<StaffMember> = {};
          const copyIfMissing = <K extends keyof StaffMember>(field: K) => {
            const cur = keepSt[field];
            const src = remSt[field];
            if ((cur === undefined || cur === null || String(cur).trim() === '') && src !== undefined && src !== null && String(src).trim() !== '') {
              mergedPatch[field] = src;
            }
          };
          copyIfMissing('fullNameBn');
          copyIfMissing('fatherName');
          copyIfMissing('motherName');
          copyIfMissing('designation');
          copyIfMissing('qualification');
          copyIfMissing('nidNumber');
          copyIfMissing('address');
          copyIfMissing('avatarUrl');
          copyIfMissing('signatureDataUrl');
          copyIfMissing('email');
          copyIfMissing('joiningDate');
          if (Object.keys(mergedPatch).length > 0) {
            await setDoc(
              doc(db, 'staff', keepSt.id),
              { ...mergedPatch, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
          }
          setStaff((prev) =>
            prev
              .map((s) => (s.id === keepSt.id ? { ...s, ...mergedPatch, updatedAt: nowIso } : s))
              .filter((s) => s.id !== remSt.id)
          );
        }
      }

      // Delete ONLY the explicitly selected duplicate account
      const deletedIds: string[] = [remove.id];
      if (remove.kind === 'student') {
        await deleteDoc(doc(db, 'students', remove.id));
        const mirrorUid = `usr_stu_${remove.id}`;
        await deleteDoc(doc(db, 'users', mirrorUid)).catch(() => {});
        deletedIds.push(mirrorUid);
        setStudents((prev) => prev.filter((s) => s.id !== remove.id));
        setUsers((prev) => prev.filter((u) => u.uid !== mirrorUid && u.id !== mirrorUid && u.linkedStudentId !== remove.id));
      } else if (remove.kind === 'staff') {
        await deleteDoc(doc(db, 'staff', remove.id));
        const mirrorUid = `usr_stf_${remove.id}`;
        await deleteDoc(doc(db, 'users', mirrorUid)).catch(() => {});
        deletedIds.push(mirrorUid);
        setStaff((prev) => prev.filter((s) => s.id !== remove.id));
        setUsers((prev) => prev.filter((u) => u.uid !== mirrorUid && u.id !== mirrorUid));
      } else if (remove.kind === 'admission') {
        await deleteDoc(doc(db, 'admissions', remove.id));
        setAdmissions((prev) => prev.filter((a) => a.id !== remove.id));
      } else if (remove.kind === 'user') {
        await deleteDoc(doc(db, 'users', remove.id));
        setUsers((prev) => prev.filter((u) => u.uid !== remove.id && u.id !== remove.id));
      }

      await recordDeletedAccountIdsLocally(deletedIds);
      setGdrivePendingSync(true);
      setActiveAccountMatchPairKey(null);
      pushToast(
        'success',
        mode === 'merge'
          ? 'Accounts manually merged and duplicate removed by Headteacher.'
          : 'Duplicate account manually removed by Headteacher.'
      );
    },
    [
      actualRole,
      attendance,
      authUser,
      certificates,
      effectiveRole,
      fees,
      isMobileMode,
      pushToast,
      refreshServerState,
      results,
      staff,
      students,
    ]
  );

  const saveMarkSystem = useCallback(
    async (config: MarkSystemConfig, options?: { toastMessage?: string }) => {
      if (!authUser) return;
      const stamped: MarkSystemConfig = normalizeMarkSystemConfig({
        ...config,
        version: (config.version || 1) + 1,
        updatedAt: new Date().toISOString(),
        updatedBy: authUser.uid,
      });
      // Synchronously update ref & state and persist locally to BOTH localStorage and IndexedDB
      markSystemRef.current = stamped;
      await persistMarkSystemLocally(stamped);
      setSettings((prev) => ({ ...prev, markSystem: stamped }));

      const successMsg =
        options?.toastMessage ||
        'Mark System permanently saved to database, localStorage, and IndexedDB';

      if (isMobileMode) {
        await runSchoolActionApi('saveSettings', { markSystem: stamped });
        await refreshServerState();
        pushToast('success', successMsg);
        return;
      }

      try {
        await updateDoc(doc(db, 'schoolSettings', 'main'), {
          markSystem: stamped,
          updatedBy: authUser.uid,
          updatedAt: serverTimestamp(),
        });
        pushToast('success', successMsg);
      } catch (err) {
        // Fallback to setDoc only if schoolSettings/main does not exist yet
        const merged: Record<string, unknown> = {
          ...settings,
          markSystem: stamped,
          schoolId: SCHOOL_ID,
          updatedBy: authUser.uid,
          updatedAt: serverTimestamp(),
        };
        try {
          await setDoc(doc(db, 'schoolSettings', 'main'), merged, { merge: false });
          pushToast('success', successMsg);
        } catch (innerErr) {
          handleFirestoreError(innerErr || err, OperationType.WRITE, 'schoolSettings/main');
        }
      }
    },
    [authUser, isMobileMode, pushToast, refreshServerState, settings]
  );

  const saveSubjectMarkRule = useCallback(
    async (className: string, rule: ClassSubjectMarkRule) => {
      const latest = normalizeMarkSystemConfig(markSystemRef.current);
      const nextClassRules = (latest.classes[className] || []).map((existing) =>
        existing.name === rule.name ? { ...existing, ...rule } : existing
      );
      const nextConfig: MarkSystemConfig = {
        ...latest,
        classes: {
          ...latest.classes,
          [className]: nextClassRules,
        },
      };
      await saveMarkSystem(nextConfig, {
        toastMessage: `Class ${className} · ${rule.code} - ${rule.name} saved permanently`,
      });
    },
    [saveMarkSystem]
  );

  const saveExamSubjectMarkRule: SchoolContextValue['saveExamSubjectMarkRule'] = useCallback(
    async ({
      examName,
      className,
      subjectName,
      fullMarks,
      passMarks,
      writtenMarks: explicitWritten,
      oralMarks: explicitOral,
      practicalMarks: explicitPractical,
    }) => {
      if (!authUser) return;
      const cleanFull = Math.max(1, Math.min(500, Math.round(Number(fullMarks) || 100)));
      const cleanPass = Math.max(0, Math.min(cleanFull, Math.round(Number(passMarks) || 0)));
      const latest = normalizeMarkSystemConfig(markSystemRef.current);
      const official = resolveOfficialSubject(subjectName);
      const baseRule = (latest.classes[className] || []).find(
        (r) => r.name.toLowerCase() === official.name.toLowerCase() || r.code === official.code
      );

      let writtenMarks = cleanFull;
      let oralMarks = 0;
      let practicalMarks = 0;

      const hasExplicitBreakdown =
        explicitWritten !== undefined ||
        explicitOral !== undefined ||
        explicitPractical !== undefined;

      if (hasExplicitBreakdown) {
        const w = Math.max(0, Math.round(Number(explicitWritten ?? 0)));
        const o = Math.max(0, Math.round(Number(explicitOral ?? 0)));
        const p = Math.max(0, Math.round(Number(explicitPractical ?? 0)));
        if (w + o + p === cleanFull) {
          writtenMarks = w;
          oralMarks = o;
          practicalMarks = p;
        }
      } else if (baseRule && cleanFull === baseRule.fullMarks) {
        writtenMarks = baseRule.writtenMarks;
        oralMarks = baseRule.oralMarks;
        practicalMarks = baseRule.practicalMarks;
      } else if (
        baseRule &&
        baseRule.writtenMarks === 0 &&
        baseRule.oralMarks === 0 &&
        baseRule.practicalMarks > 0
      ) {
        writtenMarks = 0;
        oralMarks = 0;
        practicalMarks = cleanFull;
      }

      const key = makeExamSubjectKey(examName, className, official.name);
      const nextOverrides = {
        ...(latest.examOverrides || {}),
        [key]: {
          fullMarks: cleanFull,
          passMarks: cleanPass,
          writtenMarks,
          oralMarks,
          practicalMarks,
          updatedAt: new Date().toISOString(),
          updatedBy: authUser.uid,
        },
      };

      const nextConfig: MarkSystemConfig = {
        ...latest,
        examOverrides: nextOverrides,
      };
      await saveMarkSystem(nextConfig, {
        toastMessage: `${examName} · Class ${className} · ${official.code} - ${official.name} (Total: ${cleanFull}, Pass: ${cleanPass}) saved`,
      });
    },
    [authUser, saveMarkSystem]
  );

  const updateOwnProfile: SchoolContextValue['updateOwnProfile'] = useCallback(
    async (patch) => {
      if (!authUser || !currentProfile) return;
      const isStudentRole = effectiveRole === 'student' || currentProfile.role === 'student';
      const canEditInstitutional = actualRole === 'admin' || actualRole === 'headteacher' || isBootstrappedHT;

      const prevNorm = currentProfile.normalizedPhone || '';
      const newCode = patch.phoneCode ?? currentProfile.phoneCode ?? '+880';
      const newNum = patch.phoneNumber ?? currentProfile.phoneNumber ?? '';
      const newNorm = newNum ? normalizePhone(newCode, newNum) : '';

      const nextFullName = (patch.fullName ?? currentProfile.fullName).trim().slice(0, 120) || currentProfile.fullName;
      const nextEmailCandidate = (patch.email ?? currentProfile.email ?? '').trim().slice(0, 160);
      const nextEmail =
        nextEmailCandidate && nextEmailCandidate.includes('@') ? nextEmailCandidate : currentProfile.email;
      const nextBloodGroup = (patch.bloodGroup ?? currentProfile.bloodGroup ?? '').trim().slice(0, 10);
      const nextAddressText =
        patch.address !== undefined
          ? patch.address.trim().slice(0, 320)
          : patch.presentAddress
            ? [
                patch.presentAddress.village,
                patch.presentAddress.postOffice ? `P.O: ${patch.presentAddress.postOffice}` : '',
                patch.presentAddress.upazila,
                patch.presentAddress.district,
                patch.presentAddress.division ? `${patch.presentAddress.division} Division` : '',
              ]
                .filter(Boolean)
                .join(', ')
                .slice(0, 320)
            : (currentProfile.address ?? '');

      const isPhotoOnlyPatch =
        Object.keys(patch).length > 0 &&
        Object.keys(patch).every((key) => key === 'avatarUrl' || key === 'photoDataUrl');

      const hasOwnPhotoPatch = patch.photoDataUrl !== undefined || patch.avatarUrl !== undefined;
      const rawOwnPhoto =
        patch.photoDataUrl !== undefined ? patch.photoDataUrl : patch.avatarUrl;
      const sanitizedOwnPhoto = hasOwnPhotoPatch
        ? rawOwnPhoto === ''
          ? ''
          : sanitizePermanentPhotoUrl(rawOwnPhoto)
        : resolvePreferredPhotoUrl(currentProfile.photoDataUrl, currentProfile.avatarUrl);
      const nextAvatarUrl =
        hasOwnPhotoPatch && rawOwnPhoto !== '' && !sanitizedOwnPhoto
          ? resolvePreferredPhotoUrl(currentProfile.photoDataUrl, currentProfile.avatarUrl)
          : sanitizedOwnPhoto.length <= 340000
            ? sanitizedOwnPhoto
            : resolvePreferredPhotoUrl(currentProfile.photoDataUrl, currentProfile.avatarUrl);
      const nextSignatureUrl = !isStudentRole
        ? patch.signatureDataUrl !== undefined
          ? patch.signatureDataUrl.length <= 160000
            ? patch.signatureDataUrl
            : currentProfile.signatureDataUrl ?? ''
          : currentProfile.signatureDataUrl ?? ''
        : currentProfile.signatureDataUrl ?? '';

      // STRICT 1:1 ID-ONLY student lookup (NEVER fall back to phone/name so siblings sharing guardian phone are NEVER touched)
      const linkedStudentsList = isStudentRole
        ? students.filter((s) => {
            const directId = String(currentProfile.linkedStudentId || '').trim();
            const expectedUid = `usr_stu_${String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
            return directId
              ? s.id === directId
              : currentProfile.uid === expectedUid || currentProfile.id === expectedUid;
          })
        : [];
      const linkedStaffRecord = !isStudentRole
        ? findLinkedStaffForUser(currentProfile, staff) || undefined
        : undefined;

      if (hasOwnPhotoPatch) {
        const affectedPhotoIds = [
          authUser.uid,
          currentProfile.id,
          ...linkedStudentsList.map((s) => s.id),
          ...(linkedStaffRecord?.id ? [linkedStaffRecord.id] : []),
        ].filter(Boolean);
        for (const pid of affectedPhotoIds) {
          if (nextAvatarUrl === '') {
            explicitlyClearedPhotoIdsRef.current.add(pid);
          } else {
            explicitlyClearedPhotoIdsRef.current.delete(pid);
          }
        }
      }

      // Immediately update in-memory cache + persist to localStorage & per-ID IndexedDB (`avatar_${id}`)
      const mediaUpdatedAt = new Date().toISOString();
      const ownMediaKey = getAvatarMediaStorageKey(authUser.uid);
      if (ownMediaKey) {
        profileMediaCacheRef.current = {
          ...profileMediaCacheRef.current,
          [ownMediaKey]: {
            ...(getProfileMediaEntryForId(profileMediaCacheRef.current, authUser.uid) || {}),
            avatarUrl: nextAvatarUrl,
            photoDataUrl: nextAvatarUrl,
            ...(!isStudentRole ? { signatureDataUrl: nextSignatureUrl } : {}),
            updatedAt: mediaUpdatedAt,
          },
        };
      }
      await persistProfileMediaLocally(authUser.uid, {
        avatarUrl: nextAvatarUrl,
        photoDataUrl: nextAvatarUrl,
        ...(!isStudentRole ? { signatureDataUrl: nextSignatureUrl } : {}),
        ...(!isStudentRole && patch.identityDoc !== undefined ? { identityDoc: patch.identityDoc } : {}),
        ...(!isStudentRole && patch.fatherNidDoc !== undefined ? { fatherNidDoc: patch.fatherNidDoc } : {}),
        ...(!isStudentRole && patch.motherNidDoc !== undefined ? { motherNidDoc: patch.motherNidDoc } : {}),
        ...(!isStudentRole && patch.nidDocuments !== undefined ? { nidDocuments: patch.nidDocuments } : {}),
        ...(!isStudentRole && patch.academicCertificates !== undefined
          ? { academicCertificates: patch.academicCertificates }
          : {}),
        ...(!isStudentRole && patch.trainingCertificates !== undefined
          ? { trainingCertificates: patch.trainingCertificates }
          : {}),
      });

      // Mirror avatar media cache strictly onto this user's own 1:1 linked Student / Staff ID
      if (hasOwnPhotoPatch) {
        const extraMediaIds: string[] = [];
        if (linkedStaffRecord?.id) {
          extraMediaIds.push(linkedStaffRecord.id);
          await persistProfileMediaLocally(linkedStaffRecord.id, {
            avatarUrl: nextAvatarUrl,
            photoDataUrl: nextAvatarUrl,
            ...(patch.signatureDataUrl !== undefined ? { signatureDataUrl: nextSignatureUrl } : {}),
          });
        }
        for (const stu of linkedStudentsList) {
          extraMediaIds.push(stu.id);
          await persistProfileMediaLocally(stu.id, {
            avatarUrl: nextAvatarUrl,
            photoDataUrl: nextAvatarUrl,
          });
        }
        for (const extraId of extraMediaIds) {
          const extraKey = getAvatarMediaStorageKey(extraId);
          if (!extraKey) continue;
          profileMediaCacheRef.current = {
            ...profileMediaCacheRef.current,
            [extraKey]: {
              ...(getProfileMediaEntryForId(profileMediaCacheRef.current, extraId) || {}),
              avatarUrl: nextAvatarUrl,
              photoDataUrl: nextAvatarUrl,
              updatedAt: mediaUpdatedAt,
            },
          };
        }
      }

      if (
        !isStudentRole &&
        patch.signatureDataUrl !== undefined &&
        (actualRole === 'headteacher' || isBootstrappedHT)
      ) {
        setSettings((prev) => {
          const updated = {
            ...prev,
            headteacherSignature: nextSignatureUrl,
            headteacherName: nextFullName,
            ...(patch.fullNameBn !== undefined ? { headteacherNameBn: patch.fullNameBn.trim().slice(0, 120) } : {}),
          };
          void persistSchoolSettingsLocally(updated);
          return updated;
        });
      }

      const nowIso = new Date().toISOString();
      const applyImmediateUiSync = (updatedUserFromServer?: Partial<UserProfile>) => {
        const mergedProfile: UserProfile = {
          ...currentProfile,
          fullName: nextFullName,
          ...(patch.fullNameBn !== undefined ? { fullNameBn: patch.fullNameBn.trim().slice(0, 120) } : {}),
          ...(patch.fatherName !== undefined ? { fatherName: patch.fatherName.trim().slice(0, 120) } : {}),
          ...(patch.fatherNameBn !== undefined ? { fatherNameBn: patch.fatherNameBn.trim().slice(0, 120) } : {}),
          ...(patch.motherName !== undefined ? { motherName: patch.motherName.trim().slice(0, 120) } : {}),
          ...(patch.motherNameBn !== undefined ? { motherNameBn: patch.motherNameBn.trim().slice(0, 160) } : {}),
          ...(patch.guardianName !== undefined ? { guardianName: patch.guardianName.trim().slice(0, 120) } : {}),
          ...(patch.guardianNameBn !== undefined ? { guardianNameBn: patch.guardianNameBn.trim().slice(0, 160) } : {}),
          ...(patch.guardianType !== undefined ? { guardianType: patch.guardianType } : {}),
          ...(patch.guardianRelation !== undefined ? { guardianRelation: patch.guardianRelation.trim().slice(0, 60) } : {}),
          ...(patch.dateOfBirth !== undefined ? { dateOfBirth: patch.dateOfBirth.trim().slice(0, 24) } : {}),
          ...(patch.gender !== undefined ? { gender: patch.gender.trim().slice(0, 20) } : {}),
          email: nextEmail,
          bloodGroup: nextBloodGroup,
          address: nextAddressText,
          ...(patch.presentAddress !== undefined ? { presentAddress: patch.presentAddress } : {}),
          ...(patch.permanentAddress !== undefined ? { permanentAddress: patch.permanentAddress } : {}),
          ...(patch.sameAsPresentAddress !== undefined
            ? { sameAsPresentAddress: Boolean(patch.sameAsPresentAddress) }
            : {}),
          phoneCode: newCode.slice(0, 10),
          phoneNumber: newNum.slice(0, 24),
          normalizedPhone: newNorm || prevNorm,
          ...(patch.bio !== undefined ? { bio: patch.bio.slice(0, 500) } : {}),
          avatarUrl: nextAvatarUrl,
          photoDataUrl: nextAvatarUrl,
          ...(!isStudentRole
            ? {
                designation: '',
                qualification: (patch.qualification ?? currentProfile.qualification ?? '').slice(0, 160),
                ...(patch.nidNumber !== undefined ? { nidNumber: patch.nidNumber.trim().slice(0, 40) } : {}),
                ...(patch.joiningDate !== undefined ? { joiningDate: patch.joiningDate.trim().slice(0, 24) } : {}),
                ...(patch.subjects !== undefined ? { subjects: patch.subjects.slice(0, 20) } : {}),
                ...(patch.assignedClasses !== undefined ? { assignedClasses: patch.assignedClasses.slice(0, 15) } : {}),
                ...(patch.assignedClassSubjects !== undefined
                  ? { assignedClassSubjects: patch.assignedClassSubjects.slice(0, 40) }
                  : {}),
                ...(patch.identityDocType !== undefined ? { identityDocType: patch.identityDocType } : {}),
                ...(patch.identityDoc !== undefined ? { identityDoc: patch.identityDoc } : {}),
                ...(patch.nidDocuments !== undefined ? { nidDocuments: patch.nidDocuments } : {}),
                ...(patch.academicCertificates !== undefined
                  ? { academicCertificates: patch.academicCertificates }
                  : {}),
                ...(patch.trainingCertificates !== undefined
                  ? { trainingCertificates: patch.trainingCertificates }
                  : {}),
                signatureDataUrl: nextSignatureUrl,
              }
            : {}),
          ...updatedUserFromServer,
          ...(hasOwnPhotoPatch ? { avatarUrl: nextAvatarUrl, photoDataUrl: nextAvatarUrl } : {}),
          updatedAt: nowIso,
        };

        setCurrentProfile(mergedProfile);
        if (isMobileMode) {
          setMobileUser(mergedProfile);
        }
        setUsers((prev) =>
          prev.map((u) => (u.uid === authUser.uid || u.id === authUser.uid ? { ...u, ...mergedProfile } : u))
        );

        if (isStudentRole && linkedStudentsList.length > 0) {
          const linkedIds = new Set(linkedStudentsList.map((s) => s.id));
          setStudents((prev) =>
            prev.map((s) =>
              linkedIds.has(s.id)
                ? {
                    ...s,
                    fullName: mergedProfile.fullName,
                    ...(mergedProfile.fullNameBn !== undefined ? { fullNameBn: mergedProfile.fullNameBn } : {}),
                    ...(mergedProfile.fatherName !== undefined ? { fatherName: mergedProfile.fatherName } : {}),
                    ...(mergedProfile.fatherNameBn !== undefined ? { fatherNameBn: mergedProfile.fatherNameBn } : {}),
                    ...(mergedProfile.motherName !== undefined ? { motherName: mergedProfile.motherName } : {}),
                    ...(mergedProfile.motherNameBn !== undefined ? { motherNameBn: mergedProfile.motherNameBn } : {}),
                    ...(mergedProfile.guardianName ? { guardianName: mergedProfile.guardianName } : {}),
                    ...(mergedProfile.guardianNameBn !== undefined ? { guardianNameBn: mergedProfile.guardianNameBn } : {}),
                    ...(mergedProfile.guardianType !== undefined ? { guardianType: mergedProfile.guardianType } : {}),
                    ...(mergedProfile.guardianRelation !== undefined ? { guardianRelation: mergedProfile.guardianRelation } : {}),
                    ...(mergedProfile.dateOfBirth !== undefined ? { dateOfBirth: mergedProfile.dateOfBirth } : {}),
                    ...(mergedProfile.gender !== undefined ? { gender: mergedProfile.gender } : {}),
                    bloodGroup: nextBloodGroup,
                    address: nextAddressText || s.address,
                    ...(mergedProfile.presentAddress !== undefined
                      ? { presentAddress: mergedProfile.presentAddress }
                      : {}),
                    ...(mergedProfile.permanentAddress !== undefined
                      ? { permanentAddress: mergedProfile.permanentAddress }
                      : {}),
                    ...(mergedProfile.sameAsPresentAddress !== undefined
                      ? { sameAsPresentAddress: mergedProfile.sameAsPresentAddress }
                      : {}),
                    phoneCode: mergedProfile.phoneCode || s.phoneCode,
                    phoneNumber: mergedProfile.phoneNumber || s.phoneNumber,
                    normalizedPhone: mergedProfile.normalizedPhone || s.normalizedPhone,
                    avatarUrl: nextAvatarUrl,
                    photoDataUrl: nextAvatarUrl,
                    updatedAt: nowIso,
                  }
                : s
            )
          );
        } else if (!isStudentRole && linkedStaffRecord) {
          setStaff((prev) =>
            prev.map((s) =>
              s.id === linkedStaffRecord.id
                ? {
                    ...s,
                    fullName: mergedProfile.fullName,
                    ...(mergedProfile.fullNameBn !== undefined ? { fullNameBn: mergedProfile.fullNameBn } : {}),
                    ...(mergedProfile.fatherName !== undefined ? { fatherName: mergedProfile.fatherName } : {}),
                    ...(mergedProfile.fatherNameBn !== undefined ? { fatherNameBn: mergedProfile.fatherNameBn } : {}),
                    ...(mergedProfile.motherName !== undefined ? { motherName: mergedProfile.motherName } : {}),
                    ...(mergedProfile.motherNameBn !== undefined ? { motherNameBn: mergedProfile.motherNameBn } : {}),
                    ...(mergedProfile.guardianName !== undefined ? { guardianName: mergedProfile.guardianName } : {}),
                    ...(mergedProfile.guardianNameBn !== undefined ? { guardianNameBn: mergedProfile.guardianNameBn } : {}),
                    ...(mergedProfile.guardianType !== undefined ? { guardianType: mergedProfile.guardianType } : {}),
                    ...(mergedProfile.guardianRelation !== undefined ? { guardianRelation: mergedProfile.guardianRelation } : {}),
                    email:
                      mergedProfile.email && !mergedProfile.email.endsWith('@ccs.school')
                        ? mergedProfile.email
                        : s.email,
                    bloodGroup: nextBloodGroup,
                    address: nextAddressText || s.address,
                    designation: '',
                    qualification: mergedProfile.qualification ?? s.qualification,
                    ...(mergedProfile.nidNumber !== undefined ? { nidNumber: mergedProfile.nidNumber } : {}),
                    ...(mergedProfile.joiningDate !== undefined ? { joiningDate: mergedProfile.joiningDate } : {}),
                    bio: mergedProfile.bio ?? s.bio,
                    ...(mergedProfile.subjects !== undefined ? { subjects: mergedProfile.subjects } : {}),
                    ...(mergedProfile.assignedClasses !== undefined
                      ? { assignedClasses: mergedProfile.assignedClasses }
                      : {}),
                    ...(mergedProfile.assignedClassSubjects !== undefined
                      ? { assignedClassSubjects: mergedProfile.assignedClassSubjects }
                      : {}),
                    ...(mergedProfile.presentAddress !== undefined
                      ? { presentAddress: mergedProfile.presentAddress }
                      : {}),
                    ...(mergedProfile.permanentAddress !== undefined
                      ? { permanentAddress: mergedProfile.permanentAddress }
                      : {}),
                    ...(mergedProfile.sameAsPresentAddress !== undefined
                      ? { sameAsPresentAddress: mergedProfile.sameAsPresentAddress }
                      : {}),
                    phoneCode: mergedProfile.phoneCode || s.phoneCode,
                    phoneNumber: mergedProfile.phoneNumber || s.phoneNumber,
                    normalizedPhone: mergedProfile.normalizedPhone || s.normalizedPhone,
                    avatarUrl: nextAvatarUrl,
                    signatureDataUrl: nextSignatureUrl,
                    updatedAt: nowIso,
                  }
                : s
            )
          );
        }
      };

      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok?: boolean; user?: UserProfile }>('updateOwnProfile', {
          fullName: nextFullName,
          ...(patch.fullNameBn !== undefined ? { fullNameBn: patch.fullNameBn.trim().slice(0, 120) } : {}),
          ...(patch.fatherName !== undefined ? { fatherName: patch.fatherName.trim().slice(0, 120) } : {}),
          ...(patch.fatherNameBn !== undefined ? { fatherNameBn: patch.fatherNameBn.trim().slice(0, 120) } : {}),
          ...(patch.motherName !== undefined ? { motherName: patch.motherName.trim().slice(0, 120) } : {}),
          ...(patch.motherNameBn !== undefined ? { motherNameBn: patch.motherNameBn.trim().slice(0, 160) } : {}),
          ...(patch.guardianName !== undefined ? { guardianName: patch.guardianName.trim().slice(0, 120) } : {}),
          ...(patch.guardianNameBn !== undefined ? { guardianNameBn: patch.guardianNameBn.trim().slice(0, 160) } : {}),
          ...(patch.guardianType !== undefined ? { guardianType: patch.guardianType } : {}),
          ...(patch.guardianRelation !== undefined ? { guardianRelation: patch.guardianRelation.trim().slice(0, 60) } : {}),
          ...(patch.dateOfBirth !== undefined ? { dateOfBirth: patch.dateOfBirth.trim().slice(0, 24) } : {}),
          ...(patch.gender !== undefined ? { gender: patch.gender.trim().slice(0, 20) } : {}),
          ...(patch.email !== undefined ? { email: nextEmail } : {}),
          ...(patch.bloodGroup !== undefined ? { bloodGroup: nextBloodGroup } : {}),
          ...(patch.address !== undefined ? { address: nextAddressText } : {}),
          ...(patch.presentAddress !== undefined ? { presentAddress: patch.presentAddress } : {}),
          ...(patch.permanentAddress !== undefined ? { permanentAddress: patch.permanentAddress } : {}),
          ...(patch.sameAsPresentAddress !== undefined
            ? { sameAsPresentAddress: Boolean(patch.sameAsPresentAddress) }
            : {}),
          phoneCode: newCode.slice(0, 10),
          phoneNumber: newNum.slice(0, 24),
          ...(patch.avatarUrl !== undefined ? { avatarUrl: nextAvatarUrl } : {}),
          ...(patch.bio !== undefined ? { bio: patch.bio.slice(0, 500) } : {}),
          ...(!isStudentRole
            ? {
                ...(patch.identityDocType !== undefined ? { identityDocType: patch.identityDocType } : {}),
                ...(patch.identityDoc !== undefined ? { identityDoc: patch.identityDoc } : {}),
                ...(patch.fatherNidDoc !== undefined ? { fatherNidDoc: patch.fatherNidDoc } : {}),
                ...(patch.motherNidDoc !== undefined ? { motherNidDoc: patch.motherNidDoc } : {}),
                ...(patch.nidDocuments !== undefined ? { nidDocuments: patch.nidDocuments } : {}),
                ...(patch.academicCertificates !== undefined
                  ? { academicCertificates: patch.academicCertificates }
                  : {}),
                ...(patch.trainingCertificates !== undefined
                  ? { trainingCertificates: patch.trainingCertificates }
                  : {}),
                designation: '',
                qualification: (patch.qualification ?? currentProfile.qualification ?? '').slice(0, 160),
                ...(patch.nidNumber !== undefined ? { nidNumber: patch.nidNumber.trim().slice(0, 40) } : {}),
                ...(patch.joiningDate !== undefined ? { joiningDate: patch.joiningDate.trim().slice(0, 24) } : {}),
                ...(patch.subjects !== undefined ? { subjects: patch.subjects.slice(0, 20) } : {}),
                ...(patch.assignedClasses !== undefined
                  ? { assignedClasses: patch.assignedClasses.slice(0, 15) }
                  : {}),
                ...(patch.assignedClassSubjects !== undefined
                  ? { assignedClassSubjects: patch.assignedClassSubjects.slice(0, 40) }
                  : {}),
                signatureDataUrl: nextSignatureUrl,
              }
            : {}),
          newPassword: patch.newPassword || '',
        });

        applyImmediateUiSync(res?.user);
        setGdrivePendingSync(true);
        if (!isPhotoOnlyPatch) {
          try {
            await refreshServerState();
          } catch {
            // Local state already synced immediately
          }
        }

        if (actualRole !== 'headteacher' && !isPhotoOnlyPatch) {
          triggerNotification({
            title: `Profile Updated: ${nextFullName}`,
            message: `${nextFullName} (${actualRole.replace(/_/g, ' ')}) updated their profile details.`,
            type: 'profile',
            targetRoles: ['headteacher', 'admin'],
            actionTab: isStudentRole ? 'students' : 'staff',
            referenceId: authUser.uid,
            relatedEntityType: 'profile',
          });
        }
        pushToast(
          'success',
          isPhotoOnlyPatch
            ? nextAvatarUrl
              ? 'Profile photo updated'
              : 'Profile photo removed.'
            : patch.newPassword
              ? 'Profile and login password updated successfully!'
              : 'Profile updated successfully!'
        );
        return;
      }

      // Dedicated fast-path for photo-only updates in Firestore mode: updates ONLY avatarUrl + updatedAt
      // so unrelated legacy profile fields can never trigger a schema/rule rejection.
      if (isPhotoOnlyPatch) {
        try {
          await updateDoc(doc(db, 'users', authUser.uid), {
            avatarUrl: nextAvatarUrl,
            updatedAt: serverTimestamp(),
          });
          if (isStudentRole && linkedStudentsList.length > 0) {
            for (const stu of linkedStudentsList) {
              try {
                await updateDoc(doc(db, 'students', stu.id), {
                  avatarUrl: nextAvatarUrl,
                  updatedAt: serverTimestamp(),
                });
              } catch {
                // Non-fatal mirror failure
              }
            }
          } else if (!isStudentRole && linkedStaffRecord) {
            try {
              await updateDoc(doc(db, 'staff', linkedStaffRecord.id), {
                avatarUrl: nextAvatarUrl,
                updatedAt: serverTimestamp(),
              });
            } catch {
              // Non-fatal mirror failure
            }
          }
          applyImmediateUiSync();
          pushToast(
            'success',
            nextAvatarUrl ? 'Profile photo updated' : 'Profile photo removed.'
          );
          return;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${authUser.uid}`);
          return;
        }
      }

      if (newNorm && !isSamePhoneNumber(newNorm, currentProfile.normalizedPhone)) {
        const ownExcludeIds: string[] = [authUser.uid, currentProfile.id];
        for (const s of staff) {
          if (
            isSamePhoneNumber(s.normalizedPhone, currentProfile.normalizedPhone) ||
            s.id === `stf_usr_${authUser.uid}` ||
            authUser.uid === `usr_stf_${s.id}`
          ) {
            ownExcludeIds.push(s.id);
          }
        }
        if (isStudentRole) {
          for (const stu of students) {
            if (
              isSamePhoneNumber(stu.normalizedPhone, currentProfile.normalizedPhone) ||
              authUser.uid === `usr_stu_${stu.id}`
            ) {
              ownExcludeIds.push(stu.id);
            }
          }
        }
        await checkDuplicatePhone(newNorm, ownExcludeIds, {
          allowStudentSiblingShare: isStudentRole,
        });
        if (!isStudentRole) {
          if (currentProfile.normalizedPhone) {
            await releasePhoneLock(currentProfile.normalizedPhone, ownExcludeIds);
          }
          await registerPhoneLock(newNorm, 'user', authUser.uid);
        }
      }

      const payload: Record<string, unknown> = isStudentRole
        ? {
            fullName: nextFullName,
            fullNameBn: (patch.fullNameBn ?? currentProfile.fullNameBn ?? '').trim().slice(0, 120),
            fatherName: (patch.fatherName ?? currentProfile.fatherName ?? '').trim().slice(0, 120),
            fatherNameBn: (patch.fatherNameBn ?? currentProfile.fatherNameBn ?? '').trim().slice(0, 120),
            motherName: (patch.motherName ?? currentProfile.motherName ?? '').trim().slice(0, 120),
            motherNameBn: (patch.motherNameBn ?? currentProfile.motherNameBn ?? '').trim().slice(0, 160),
            guardianName: (patch.guardianName ?? currentProfile.guardianName ?? '').trim().slice(0, 120),
            guardianNameBn: (patch.guardianNameBn ?? currentProfile.guardianNameBn ?? '').trim().slice(0, 160),
            guardianType: patch.guardianType ?? currentProfile.guardianType ?? '',
            guardianRelation: (patch.guardianRelation ?? currentProfile.guardianRelation ?? '').trim().slice(0, 60),
            dateOfBirth: (patch.dateOfBirth ?? currentProfile.dateOfBirth ?? '').trim().slice(0, 24),
            gender: (patch.gender ?? currentProfile.gender ?? '').trim().slice(0, 20),
            email: nextEmail,
            bloodGroup: nextBloodGroup,
            address: nextAddressText,
            ...(patch.presentAddress !== undefined ? { presentAddress: patch.presentAddress } : {}),
            ...(patch.permanentAddress !== undefined ? { permanentAddress: patch.permanentAddress } : {}),
            sameAsPresentAddress: Boolean(patch.sameAsPresentAddress ?? currentProfile.sameAsPresentAddress ?? false),
            phoneCode: newCode.slice(0, 10),
            phoneNumber: newNum.slice(0, 24),
            normalizedPhone: newNorm.slice(0, 32),
            bio: (patch.bio ?? currentProfile.bio ?? '').slice(0, 500),
            avatarUrl: nextAvatarUrl,
            updatedAt: serverTimestamp(),
          }
        : {
            fullName: nextFullName,
            fullNameBn: (patch.fullNameBn ?? currentProfile.fullNameBn ?? '').trim().slice(0, 120),
            fatherName: (patch.fatherName ?? currentProfile.fatherName ?? '').trim().slice(0, 120),
            fatherNameBn: (patch.fatherNameBn ?? currentProfile.fatherNameBn ?? '').trim().slice(0, 120),
            motherName: (patch.motherName ?? currentProfile.motherName ?? '').trim().slice(0, 120),
            motherNameBn: (patch.motherNameBn ?? currentProfile.motherNameBn ?? '').trim().slice(0, 160),
            guardianName: (patch.guardianName ?? currentProfile.guardianName ?? '').trim().slice(0, 120),
            guardianNameBn: (patch.guardianNameBn ?? currentProfile.guardianNameBn ?? '').trim().slice(0, 160),
            guardianType: patch.guardianType ?? currentProfile.guardianType ?? '',
            guardianRelation: (patch.guardianRelation ?? currentProfile.guardianRelation ?? '').trim().slice(0, 60),
            email: nextEmail,
            bloodGroup: nextBloodGroup,
            address: nextAddressText,
            ...(patch.presentAddress !== undefined ? { presentAddress: patch.presentAddress } : {}),
            ...(patch.permanentAddress !== undefined ? { permanentAddress: patch.permanentAddress } : {}),
            sameAsPresentAddress: Boolean(patch.sameAsPresentAddress ?? currentProfile.sameAsPresentAddress ?? false),
            identityDocType: patch.identityDocType ?? currentProfile.identityDocType ?? 'nid',
            ...(patch.identityDoc !== undefined ? { identityDoc: patch.identityDoc } : {}),
            ...(patch.fatherNidDoc !== undefined ? { fatherNidDoc: patch.fatherNidDoc } : {}),
            ...(patch.motherNidDoc !== undefined ? { motherNidDoc: patch.motherNidDoc } : {}),
            ...(patch.nidDocuments !== undefined ? { nidDocuments: patch.nidDocuments } : {}),
            ...(patch.academicCertificates !== undefined
              ? { academicCertificates: patch.academicCertificates }
              : {}),
            ...(patch.trainingCertificates !== undefined
              ? { trainingCertificates: patch.trainingCertificates }
              : {}),
            phoneCode: newCode.slice(0, 10),
            phoneNumber: newNum.slice(0, 24),
            normalizedPhone: newNorm.slice(0, 32),
            designation: '',
            qualification: (patch.qualification ?? currentProfile.qualification ?? '').slice(0, 160),
            nidNumber: (patch.nidNumber ?? currentProfile.nidNumber ?? '').trim().slice(0, 40),
            joiningDate: (patch.joiningDate ?? currentProfile.joiningDate ?? '').trim().slice(0, 24),
            subjects: (patch.subjects ?? currentProfile.subjects ?? []).slice(0, 20),
            assignedClasses: (patch.assignedClasses ?? currentProfile.assignedClasses ?? []).slice(0, 15),
            assignedClassSubjects: (
              patch.assignedClassSubjects ??
              currentProfile.assignedClassSubjects ??
              []
            ).slice(0, 40),
            bio: (patch.bio ?? currentProfile.bio ?? '').slice(0, 500),
            ...(canEditInstitutional && patch.studentClass !== undefined
              ? { studentClass: patch.studentClass.slice(0, 40) }
              : {}),
            ...(canEditInstitutional && patch.studentRoll !== undefined
              ? { studentRoll: patch.studentRoll.slice(0, 30) }
              : {}),
            avatarUrl: nextAvatarUrl,
            signatureDataUrl: nextSignatureUrl,
            securityPin: '',
            updatedAt: serverTimestamp(),
          };

      try {
        await updateDoc(doc(db, 'users', authUser.uid), payload);

        // Mirror personal fields to linked Student or Staff document in Firestore (non-fatal)
        if (isStudentRole && linkedStudentsList.length > 0) {
          const studentMirrorPayload: Record<string, unknown> = {
            fullName: nextFullName,
            fullNameBn: (patch.fullNameBn ?? currentProfile.fullNameBn ?? '').trim().slice(0, 120),
            fatherName: (patch.fatherName ?? currentProfile.fatherName ?? '').trim().slice(0, 120),
            fatherNameBn: (patch.fatherNameBn ?? currentProfile.fatherNameBn ?? '').trim().slice(0, 120),
            motherName: (patch.motherName ?? currentProfile.motherName ?? '').trim().slice(0, 120),
            motherNameBn: (patch.motherNameBn ?? currentProfile.motherNameBn ?? '').trim().slice(0, 160),
            ...(patch.guardianName?.trim() ? { guardianName: patch.guardianName.trim().slice(0, 120) } : {}),
            ...(patch.guardianNameBn !== undefined ? { guardianNameBn: patch.guardianNameBn.trim().slice(0, 160) } : {}),
            ...(patch.guardianType !== undefined ? { guardianType: patch.guardianType } : {}),
            ...(patch.guardianRelation !== undefined ? { guardianRelation: patch.guardianRelation.trim().slice(0, 60) } : {}),
            ...(patch.dateOfBirth !== undefined ? { dateOfBirth: patch.dateOfBirth.trim().slice(0, 24) } : {}),
            ...(patch.gender !== undefined ? { gender: patch.gender.trim().slice(0, 20) } : {}),
            bloodGroup: nextBloodGroup,
            address: nextAddressText,
            ...(patch.presentAddress !== undefined ? { presentAddress: patch.presentAddress } : {}),
            ...(patch.permanentAddress !== undefined ? { permanentAddress: patch.permanentAddress } : {}),
            sameAsPresentAddress: Boolean(patch.sameAsPresentAddress ?? currentProfile.sameAsPresentAddress ?? false),
            phoneCode: newCode.slice(0, 10),
            phoneNumber: newNum.slice(0, 24),
            normalizedPhone: newNorm.slice(0, 32),
            avatarUrl: nextAvatarUrl,
            updatedAt: serverTimestamp(),
          };
          for (const stu of linkedStudentsList) {
            try {
              await updateDoc(doc(db, 'students', stu.id), studentMirrorPayload);
            } catch {
              // Non-fatal mirror failure
            }
          }
        } else if (!isStudentRole && linkedStaffRecord) {
          const staffMirrorPayload: Record<string, unknown> = {
            fullName: nextFullName,
            fullNameBn: (patch.fullNameBn ?? currentProfile.fullNameBn ?? '').trim().slice(0, 160),
            fatherName: (patch.fatherName ?? currentProfile.fatherName ?? '').trim().slice(0, 120),
            fatherNameBn: (patch.fatherNameBn ?? currentProfile.fatherNameBn ?? '').trim().slice(0, 160),
            motherName: (patch.motherName ?? currentProfile.motherName ?? '').trim().slice(0, 120),
            motherNameBn: (patch.motherNameBn ?? currentProfile.motherNameBn ?? '').trim().slice(0, 160),
            guardianName: (patch.guardianName ?? currentProfile.guardianName ?? '').trim().slice(0, 120),
            guardianNameBn: (patch.guardianNameBn ?? currentProfile.guardianNameBn ?? '').trim().slice(0, 160),
            guardianType: patch.guardianType ?? currentProfile.guardianType ?? '',
            guardianRelation: (patch.guardianRelation ?? currentProfile.guardianRelation ?? '').trim().slice(0, 60),
            ...(nextEmail && !nextEmail.endsWith('@ccs.school') ? { email: nextEmail } : {}),
            bloodGroup: nextBloodGroup,
            address: nextAddressText,
            ...(patch.presentAddress !== undefined ? { presentAddress: patch.presentAddress } : {}),
            ...(patch.permanentAddress !== undefined ? { permanentAddress: patch.permanentAddress } : {}),
            sameAsPresentAddress: Boolean(patch.sameAsPresentAddress ?? currentProfile.sameAsPresentAddress ?? false),
            designation: '',
            qualification: (patch.qualification ?? currentProfile.qualification ?? '').slice(0, 160),
            nidNumber: (patch.nidNumber ?? currentProfile.nidNumber ?? linkedStaffRecord.nidNumber ?? '')
              .trim()
              .slice(0, 40),
            joiningDate: (patch.joiningDate ?? currentProfile.joiningDate ?? linkedStaffRecord.joiningDate ?? '')
              .trim()
              .slice(0, 24),
            subjects: (patch.subjects ?? currentProfile.subjects ?? []).slice(0, 20),
            assignedClasses: (patch.assignedClasses ?? currentProfile.assignedClasses ?? []).slice(0, 15),
            assignedClassSubjects: (
              patch.assignedClassSubjects ??
              currentProfile.assignedClassSubjects ??
              []
            ).slice(0, 40),
            bio: (patch.bio ?? currentProfile.bio ?? '').slice(0, 500),
            phoneCode: newCode.slice(0, 10),
            phoneNumber: newNum.slice(0, 24),
            normalizedPhone: newNorm.slice(0, 32),
            avatarUrl: nextAvatarUrl,
            signatureDataUrl: nextSignatureUrl,
            updatedAt: serverTimestamp(),
          };
          try {
            await updateDoc(doc(db, 'staff', linkedStaffRecord.id), staffMirrorPayload);
          } catch {
            // Non-fatal mirror failure
          }
        }

        applyImmediateUiSync();

        if (firebaseUser && (patch.newPassword || newNorm)) {
          try {
            const idToken = await firebaseUser.getIdToken();
            await syncCredentialsApi(
              {
                fullName: nextFullName,
                phoneCode: newCode,
                phoneNumber: newNum,
                newPassword: patch.newPassword || undefined,
                designation: !isStudentRole ? String(payload.designation || '') : undefined,
                qualification: !isStudentRole ? String(payload.qualification || '') : undefined,
                signatureDataUrl: !isStudentRole ? nextSignatureUrl : undefined,
              },
              idToken
            );
          } catch {
            // Credential mirror is best-effort when running pure Firestore mode
          }
        }
        if (actualRole !== 'headteacher') {
          triggerNotification({
            title: `Profile Updated: ${nextFullName}`,
            message: `${nextFullName} (${actualRole.replace(/_/g, ' ')}) updated their profile details.`,
            type: 'profile',
            targetRoles: ['headteacher', 'admin'],
            actionTab: isStudentRole ? 'students' : 'staff',
            referenceId: authUser.uid,
            relatedEntityType: 'profile',
          });
        }
        if (
          !isStudentRole &&
          patch.signatureDataUrl !== undefined &&
          (actualRole === 'headteacher' || isBootstrappedHT)
        ) {
          await saveSettings({
            headteacherSignature: patch.signatureDataUrl,
            headteacherName: nextFullName,
          });
        } else {
          pushToast(
            'success',
            patch.newPassword
              ? 'Profile and login password updated successfully!'
              : 'Profile updated successfully!'
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${authUser.uid}`);
      }
    },
    [
      actualRole,
      authUser,
      checkDuplicatePhone,
      currentProfile,
      effectiveRole,
      firebaseUser,
      isBootstrappedHT,
      isMobileMode,
      pushToast,
      refreshServerState,
      registerPhoneLock,
      releasePhoneLock,
      saveSettings,
      staff,
      students,
      triggerNotification,
    ]
  );

  const updateUserAccount = useCallback(
    async (
      userId: string,
      patch: Partial<UserProfile> & { newPassword?: string }
    ) => {
      const targetUser = users.find((u) => u.id === userId || u.uid === userId) || null;
      const targetUid = targetUser?.uid || targetUser?.id || userId;
      const isQuickRoleStatusOnly =
        Object.keys(patch).every((k) => k === 'role' || k === 'status') &&
        Object.keys(patch).length > 0;

      // Persist updated profile photo locally under strict avatar_${id} keys
      const hasUserPhotoPatch = 'photoDataUrl' in patch || 'avatarUrl' in patch;
      const rawUserPhotoPatch =
        patch.photoDataUrl !== undefined ? patch.photoDataUrl : patch.avatarUrl;
      const cleanUserPhotoPatch = hasUserPhotoPatch
        ? rawUserPhotoPatch === ''
          ? ''
          : sanitizePermanentPhotoUrl(rawUserPhotoPatch)
        : '';
      if (hasUserPhotoPatch || 'signatureDataUrl' in patch) {
        const mediaPayload: { avatarUrl?: string; photoDataUrl?: string; signatureDataUrl?: string } = {};
        if (hasUserPhotoPatch && (rawUserPhotoPatch === '' || cleanUserPhotoPatch)) {
          mediaPayload.avatarUrl = cleanUserPhotoPatch;
          mediaPayload.photoDataUrl = cleanUserPhotoPatch;
          if (cleanUserPhotoPatch === '') {
            explicitlyClearedPhotoIdsRef.current.add(targetUid);
          } else {
            explicitlyClearedPhotoIdsRef.current.delete(targetUid);
          }
        }
        if ('signatureDataUrl' in patch) mediaPayload.signatureDataUrl = patch.signatureDataUrl || '';
        const nowMediaIso = new Date().toISOString();
        const targetMediaKey = getAvatarMediaStorageKey(targetUid);
        if (targetMediaKey) {
          profileMediaCacheRef.current = {
            ...profileMediaCacheRef.current,
            [targetMediaKey]: {
              ...(getProfileMediaEntryForId(profileMediaCacheRef.current, targetUid) || {}),
              ...mediaPayload,
              updatedAt: nowMediaIso,
            },
          };
        }
        await persistProfileMediaLocally(targetUid, mediaPayload);

        if ((patch.role ?? targetUser?.role) === 'student') {
          // Strict 1:1 unique studentId match ONLY — NEVER match by phone or name
          const directStuId = String(
            patch.linkedStudentId || targetUser?.linkedStudentId || ''
          ).trim();
          const linkedStu = students.find(
            (s) =>
              (directStuId && s.id === directStuId) ||
              targetUid === `usr_stu_${String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`
          );
          if (linkedStu && hasUserPhotoPatch && (rawUserPhotoPatch === '' || cleanUserPhotoPatch)) {
            if (cleanUserPhotoPatch === '') {
              explicitlyClearedPhotoIdsRef.current.add(linkedStu.id);
            } else {
              explicitlyClearedPhotoIdsRef.current.delete(linkedStu.id);
            }
            const stuMediaKey = getAvatarMediaStorageKey(linkedStu.id);
            if (stuMediaKey) {
              profileMediaCacheRef.current = {
                ...profileMediaCacheRef.current,
                [stuMediaKey]: {
                  ...(getProfileMediaEntryForId(profileMediaCacheRef.current, linkedStu.id) || {}),
                  avatarUrl: cleanUserPhotoPatch,
                  photoDataUrl: cleanUserPhotoPatch,
                  updatedAt: nowMediaIso,
                },
              };
            }
            await persistProfileMediaLocally(linkedStu.id, {
              avatarUrl: cleanUserPhotoPatch,
              photoDataUrl: cleanUserPhotoPatch,
            });
          }
        } else {
          const linkedStf = targetUser
            ? findLinkedStaffForUser(targetUser, staff)
            : staff.find((m) => {
                if (targetUid === 'core_headteacher_sohel') return m.id === 'stf_headteacher_sohel';
                if (m.id === 'stf_headteacher_sohel') return false;
                return (
                  m.id === targetUid ||
                  m.id === `stf_usr_${targetUid}` ||
                  targetUid === `usr_stf_${String(m.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`
                );
              });
          if (linkedStf) {
            const stfMediaKey = getAvatarMediaStorageKey(linkedStf.id);
            if (stfMediaKey) {
              profileMediaCacheRef.current = {
                ...profileMediaCacheRef.current,
                [stfMediaKey]: {
                  ...(getProfileMediaEntryForId(profileMediaCacheRef.current, linkedStf.id) || {}),
                  ...mediaPayload,
                  updatedAt: nowMediaIso,
                },
              };
            }
            await persistProfileMediaLocally(linkedStf.id, mediaPayload);
          }
        }
      }

      if (isMobileMode) {
        const apiRes = await runSchoolActionApi<{ ok?: boolean; user?: UserProfile }>(
          'updateUserAccount',
          { userId: targetUid, ...patch }
        );
        const nowIso = new Date().toISOString();
        const updatedUser: UserProfile | null = apiRes?.user
          ? {
              ...apiRes.user,
              ...('avatarUrl' in patch ? { avatarUrl: patch.avatarUrl || '' } : {}),
            }
          : targetUser
            ? {
                ...targetUser,
                ...patch,
                updatedAt: nowIso,
              }
            : null;
        if (updatedUser) {
          setUsers((prev) =>
            prev.map((u) => (u.id === targetUid || u.uid === targetUid ? { ...u, ...updatedUser } : u))
          );
          if (authUser && (authUser.uid === targetUid || currentProfile?.id === targetUid)) {
            setCurrentProfile((prev) => (prev ? { ...prev, ...updatedUser } : updatedUser));
            setMobileUser((prev) => (prev ? { ...prev, ...updatedUser } : updatedUser));
          }
          // Immediately reflect photo/name/class/roll changes onto ONLY this student's exact linked record (strict ID ONLY — never phone/name)
          const targetRole = updatedUser.role;
          if (targetRole === 'student') {
            const directLinkedId = String(
              patch.linkedStudentId || updatedUser.linkedStudentId || targetUser?.linkedStudentId || ''
            ).trim();
            setStudents((prev) =>
              prev.map((s) => {
                const expectedUid = `usr_stu_${String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
                const match = directLinkedId
                  ? s.id === directLinkedId
                  : targetUid === expectedUid;
                if (!match) return s;
                return {
                  ...s,
                  ...(updatedUser.fullName ? { fullName: updatedUser.fullName } : {}),
                  ...(patch.fullNameBn !== undefined ? { fullNameBn: updatedUser.fullNameBn || '' } : {}),
                  ...(patch.fatherName !== undefined ? { fatherName: updatedUser.fatherName || '' } : {}),
                  ...(patch.fatherNameBn !== undefined ? { fatherNameBn: updatedUser.fatherNameBn || '' } : {}),
                  ...(patch.motherName !== undefined ? { motherName: updatedUser.motherName || '' } : {}),
                  ...(patch.motherNameBn !== undefined ? { motherNameBn: updatedUser.motherNameBn || '' } : {}),
                  ...(patch.guardianName !== undefined ? { guardianName: updatedUser.guardianName || '' } : {}),
                  ...(patch.guardianNameBn !== undefined ? { guardianNameBn: updatedUser.guardianNameBn || '' } : {}),
                  ...(patch.guardianType !== undefined ? { guardianType: updatedUser.guardianType || '' } : {}),
                  ...(patch.guardianRelation !== undefined ? { guardianRelation: updatedUser.guardianRelation || '' } : {}),
                  ...(patch.dateOfBirth !== undefined ? { dateOfBirth: updatedUser.dateOfBirth || '' } : {}),
                  ...(patch.gender !== undefined ? { gender: updatedUser.gender || '' } : {}),
                  ...(patch.studentClass ? { className: updatedUser.studentClass || s.className } : {}),
                  ...(patch.studentRoll ? { rollNumber: updatedUser.studentRoll || s.rollNumber } : {}),
                  ...(patch.bloodGroup !== undefined ? { bloodGroup: updatedUser.bloodGroup || '' } : {}),
                  ...(patch.address !== undefined ? { address: updatedUser.address || '' } : {}),
                  ...(patch.presentAddress !== undefined ? { presentAddress: updatedUser.presentAddress } : {}),
                  ...(patch.permanentAddress !== undefined ? { permanentAddress: updatedUser.permanentAddress } : {}),
                  ...(patch.sameAsPresentAddress !== undefined
                    ? { sameAsPresentAddress: updatedUser.sameAsPresentAddress }
                    : {}),
                  ...(hasUserPhotoPatch
                    ? {
                        avatarUrl: updatedUser.avatarUrl || '',
                        photoDataUrl: updatedUser.photoDataUrl || updatedUser.avatarUrl || '',
                      }
                    : {}),
                  ...(patch.phoneNumber !== undefined
                    ? {
                        phoneCode: updatedUser.phoneCode || s.phoneCode,
                        phoneNumber: updatedUser.phoneNumber || s.phoneNumber,
                        normalizedPhone: updatedUser.normalizedPhone || s.normalizedPhone,
                      }
                    : {}),
                  updatedAt: nowIso,
                };
              })
            );
          } else {
            const matchedStaffTarget = findLinkedStaffForUser(targetUser || updatedUser, staff);
            setStaff((prev) =>
              prev.map((m) => {
                const match = matchedStaffTarget
                  ? m.id === matchedStaffTarget.id
                  : targetUid === 'core_headteacher_sohel'
                    ? m.id === 'stf_headteacher_sohel'
                    : m.id !== 'stf_headteacher_sohel' &&
                      (m.id === targetUid ||
                        m.id === `stf_usr_${targetUid}` ||
                        targetUid === `usr_stf_${String(m.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`);
                if (!match) return m;
                return {
                  ...m,
                  ...(updatedUser.fullName ? { fullName: updatedUser.fullName } : {}),
                  ...(patch.fullNameBn !== undefined ? { fullNameBn: updatedUser.fullNameBn || '' } : {}),
                  ...(patch.fatherName !== undefined ? { fatherName: updatedUser.fatherName || '' } : {}),
                  ...(patch.fatherNameBn !== undefined ? { fatherNameBn: updatedUser.fatherNameBn || '' } : {}),
                  ...(patch.motherName !== undefined ? { motherName: updatedUser.motherName || '' } : {}),
                  ...(patch.motherNameBn !== undefined ? { motherNameBn: updatedUser.motherNameBn || '' } : {}),
                  ...(patch.guardianName !== undefined ? { guardianName: updatedUser.guardianName || '' } : {}),
                  ...(patch.guardianNameBn !== undefined ? { guardianNameBn: updatedUser.guardianNameBn || '' } : {}),
                  ...(patch.guardianType !== undefined ? { guardianType: updatedUser.guardianType || '' } : {}),
                  ...(patch.guardianRelation !== undefined ? { guardianRelation: updatedUser.guardianRelation || '' } : {}),
                  designation: '',
                  ...(patch.qualification !== undefined ? { qualification: updatedUser.qualification || '' } : {}),
                  ...(patch.subjects !== undefined ? { subjects: updatedUser.subjects || [] } : {}),
                  ...(patch.assignedClasses !== undefined
                    ? { assignedClasses: updatedUser.assignedClasses || [] }
                    : {}),
                  ...(patch.assignedClassSubjects !== undefined
                    ? { assignedClassSubjects: updatedUser.assignedClassSubjects || [] }
                    : {}),
                  ...(patch.nidNumber !== undefined ? { nidNumber: updatedUser.nidNumber || '' } : {}),
                  ...(patch.joiningDate !== undefined ? { joiningDate: updatedUser.joiningDate || '' } : {}),
                  ...(patch.bloodGroup !== undefined ? { bloodGroup: updatedUser.bloodGroup || '' } : {}),
                  ...(patch.address !== undefined ? { address: updatedUser.address || '' } : {}),
                  ...(patch.presentAddress !== undefined ? { presentAddress: updatedUser.presentAddress } : {}),
                  ...(patch.permanentAddress !== undefined ? { permanentAddress: updatedUser.permanentAddress } : {}),
                  ...(patch.sameAsPresentAddress !== undefined
                    ? { sameAsPresentAddress: updatedUser.sameAsPresentAddress }
                    : {}),
                  ...(patch.bio !== undefined ? { bio: updatedUser.bio || '' } : {}),
                  ...(patch.email !== undefined ? { email: updatedUser.email || '' } : {}),
                  ...(patch.avatarUrl !== undefined ? { avatarUrl: updatedUser.avatarUrl || '' } : {}),
                  ...(patch.signatureDataUrl !== undefined
                    ? { signatureDataUrl: updatedUser.signatureDataUrl || '' }
                    : {}),
                  ...(patch.phoneNumber !== undefined
                    ? {
                        phoneCode: updatedUser.phoneCode || m.phoneCode,
                        phoneNumber: updatedUser.phoneNumber || m.phoneNumber,
                        normalizedPhone: updatedUser.normalizedPhone || m.normalizedPhone,
                      }
                    : {}),
                  updatedAt: nowIso,
                };
              })
            );
            if (targetRole === 'headteacher' && patch.signatureDataUrl !== undefined) {
              setSettings((prev) => ({
                ...prev,
                headteacherSignature: updatedUser.signatureDataUrl || '',
              }));
            }
          }
        }
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state & storage already updated
        }
        pushToast(
          'success',
          isQuickRoleStatusOnly ? 'Account role & status updated' : 'Profile & Photo Saved Successfully!'
        );
        return;
      }

      try {
        const nextPhoneCode = (patch.phoneCode ?? targetUser?.phoneCode ?? '+880').slice(0, 10);
        const nextPhoneNumber =
          patch.phoneNumber !== undefined
            ? patch.phoneNumber.trim().slice(0, 24)
            : targetUser?.phoneNumber || '';
        const nextNormalizedPhone = nextPhoneNumber
          ? normalizePhone(nextPhoneCode, nextPhoneNumber)
          : targetUser?.normalizedPhone || '';

        if (
          patch.phoneNumber !== undefined &&
          nextNormalizedPhone &&
          !isSamePhoneNumber(nextNormalizedPhone, targetUser?.normalizedPhone || '')
        ) {
          const targetExcludeIds: string[] = [targetUid, ...(targetUser?.id ? [targetUser.id] : [])];
          for (const s of staff) {
            if (
              (targetUser?.normalizedPhone && isSamePhoneNumber(s.normalizedPhone, targetUser.normalizedPhone)) ||
              s.id === `stf_usr_${targetUid}` ||
              targetUid === `usr_stf_${s.id}`
            ) {
              targetExcludeIds.push(s.id);
            }
          }
          for (const stu of students) {
            if (
              (targetUser?.normalizedPhone && isSamePhoneNumber(stu.normalizedPhone, targetUser.normalizedPhone)) ||
              targetUid === `usr_stu_${stu.id}`
            ) {
              targetExcludeIds.push(stu.id);
            }
          }
          const targetIsStudent = (patch.role ?? targetUser?.role) === 'student';
          await checkDuplicatePhone(nextNormalizedPhone, targetExcludeIds, {
            allowStudentSiblingShare: targetIsStudent,
          });
          if (!targetIsStudent) {
            if (targetUser?.normalizedPhone) {
              await releasePhoneLock(targetUser.normalizedPhone, targetExcludeIds);
            }
            await registerPhoneLock(nextNormalizedPhone, 'user', targetUid);
          }
        }

        const firestorePatch: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (patch.role !== undefined) firestorePatch.role = patch.role;
        if (patch.status !== undefined) firestorePatch.status = patch.status;
        if (patch.fullName !== undefined && patch.fullName.trim()) {
          firestorePatch.fullName = patch.fullName.trim().slice(0, 120);
        }
        if (patch.fullNameBn !== undefined) firestorePatch.fullNameBn = patch.fullNameBn.trim().slice(0, 160);
        if (patch.fatherName !== undefined) firestorePatch.fatherName = patch.fatherName.trim().slice(0, 120);
        if (patch.fatherNameBn !== undefined) firestorePatch.fatherNameBn = patch.fatherNameBn.trim().slice(0, 160);
        if (patch.motherName !== undefined) firestorePatch.motherName = patch.motherName.trim().slice(0, 120);
        if (patch.motherNameBn !== undefined) firestorePatch.motherNameBn = patch.motherNameBn.trim().slice(0, 160);
        if (patch.guardianName !== undefined) firestorePatch.guardianName = patch.guardianName.trim().slice(0, 120);
        if (patch.guardianNameBn !== undefined) firestorePatch.guardianNameBn = patch.guardianNameBn.trim().slice(0, 160);
        if (patch.guardianType !== undefined) firestorePatch.guardianType = patch.guardianType;
        if (patch.guardianRelation !== undefined) firestorePatch.guardianRelation = patch.guardianRelation.trim().slice(0, 60);
        if (patch.email !== undefined && patch.email.trim()) {
          firestorePatch.email = patch.email.trim().slice(0, 160);
        }
        if (patch.phoneCode !== undefined || patch.phoneNumber !== undefined) {
          firestorePatch.phoneCode = nextPhoneCode;
          firestorePatch.phoneNumber = nextPhoneNumber;
          firestorePatch.normalizedPhone = nextNormalizedPhone;
        }
        if (patch.designation !== undefined) firestorePatch.designation = '';
        if (patch.qualification !== undefined) firestorePatch.qualification = patch.qualification.trim().slice(0, 160);
        if (patch.subjects !== undefined) firestorePatch.subjects = patch.subjects.slice(0, 20);
        if (patch.assignedClasses !== undefined) firestorePatch.assignedClasses = patch.assignedClasses.slice(0, 15);
        if (patch.assignedClassSubjects !== undefined) {
          firestorePatch.assignedClassSubjects = patch.assignedClassSubjects.slice(0, 40);
        }
        if (patch.dateOfBirth !== undefined) firestorePatch.dateOfBirth = patch.dateOfBirth.trim().slice(0, 24);
        if (patch.gender !== undefined) firestorePatch.gender = patch.gender.trim().slice(0, 20);
        if (patch.nidNumber !== undefined) firestorePatch.nidNumber = patch.nidNumber.trim().slice(0, 40);
        if (patch.joiningDate !== undefined) firestorePatch.joiningDate = patch.joiningDate.trim().slice(0, 24);
        if (patch.bloodGroup !== undefined) firestorePatch.bloodGroup = patch.bloodGroup.trim().slice(0, 10);
        if (patch.address !== undefined) firestorePatch.address = patch.address.trim().slice(0, 320);
        if (patch.presentAddress !== undefined) firestorePatch.presentAddress = patch.presentAddress;
        if (patch.permanentAddress !== undefined) firestorePatch.permanentAddress = patch.permanentAddress;
        if (patch.sameAsPresentAddress !== undefined) {
          firestorePatch.sameAsPresentAddress = Boolean(patch.sameAsPresentAddress);
        }
        if (patch.bio !== undefined) firestorePatch.bio = patch.bio.trim().slice(0, 500);
        if (patch.studentClass !== undefined) firestorePatch.studentClass = patch.studentClass.trim().slice(0, 40);
        if (patch.studentRoll !== undefined) firestorePatch.studentRoll = patch.studentRoll.trim().slice(0, 30);
        if (patch.avatarUrl !== undefined) firestorePatch.avatarUrl = (patch.avatarUrl || '').slice(0, 350000);
        if (patch.signatureDataUrl !== undefined) {
          firestorePatch.signatureDataUrl = (patch.signatureDataUrl || '').slice(0, 180000);
        }

        await updateDoc(doc(db, 'users', targetUid), firestorePatch);

        // Mirror edits to linked student or staff record in Firestore (non-fatal)
        const effectiveTargetRole = patch.role ?? targetUser?.role;
        if (effectiveTargetRole === 'student') {
          const linkedStu = targetUser
            ? findLinkedStudentsForProfile(targetUser, students)[0]
            : students.find((s) => targetUid === `usr_stu_${s.id}`);
          if (linkedStu) {
            try {
              const stuSync: Record<string, unknown> = { updatedAt: serverTimestamp() };
              if (patch.fullName !== undefined && patch.fullName.trim()) {
                stuSync.fullName = patch.fullName.trim().slice(0, 120);
              }
              if (patch.fullNameBn !== undefined) stuSync.fullNameBn = patch.fullNameBn.trim().slice(0, 120);
              if (patch.fatherName !== undefined) stuSync.fatherName = patch.fatherName.trim().slice(0, 120);
              if (patch.fatherNameBn !== undefined) stuSync.fatherNameBn = patch.fatherNameBn.trim().slice(0, 120);
              if (patch.motherName !== undefined) stuSync.motherName = patch.motherName.trim().slice(0, 120);
              if (patch.motherNameBn !== undefined) stuSync.motherNameBn = patch.motherNameBn.trim().slice(0, 120);
              if (patch.guardianName !== undefined && patch.guardianName.trim()) {
                stuSync.guardianName = patch.guardianName.trim().slice(0, 120);
              }
              if (patch.guardianNameBn !== undefined) stuSync.guardianNameBn = patch.guardianNameBn.trim().slice(0, 160);
              if (patch.guardianType !== undefined) stuSync.guardianType = patch.guardianType;
              if (patch.guardianRelation !== undefined) stuSync.guardianRelation = patch.guardianRelation.trim().slice(0, 60);
              if (patch.dateOfBirth !== undefined) stuSync.dateOfBirth = patch.dateOfBirth.trim().slice(0, 24);
              if (patch.gender !== undefined) stuSync.gender = patch.gender.trim().slice(0, 20);
              if (patch.studentClass !== undefined && patch.studentClass.trim()) {
                stuSync.className = patch.studentClass.trim().slice(0, 40);
              }
              if (patch.studentRoll !== undefined && patch.studentRoll.trim()) {
                stuSync.rollNumber = patch.studentRoll.trim().slice(0, 30);
              }
              if (patch.bloodGroup !== undefined) stuSync.bloodGroup = patch.bloodGroup.trim().slice(0, 10);
              if (patch.address !== undefined) stuSync.address = patch.address.trim().slice(0, 240);
              if (patch.presentAddress !== undefined) stuSync.presentAddress = patch.presentAddress;
              if (patch.permanentAddress !== undefined) stuSync.permanentAddress = patch.permanentAddress;
              if (patch.sameAsPresentAddress !== undefined) {
                stuSync.sameAsPresentAddress = Boolean(patch.sameAsPresentAddress);
              }
              if (patch.avatarUrl !== undefined) stuSync.avatarUrl = (patch.avatarUrl || '').slice(0, 350000);
              if (patch.phoneNumber !== undefined) {
                stuSync.phoneCode = nextPhoneCode;
                stuSync.phoneNumber = nextPhoneNumber;
                stuSync.normalizedPhone = nextNormalizedPhone;
              }
              if (Object.keys(stuSync).length > 1) {
                await updateDoc(doc(db, 'students', linkedStu.id), stuSync);
              }
            } catch {
              // Non-fatal student directory sync
            }
          }
        } else if (effectiveTargetRole) {
          const linkedStf = targetUser
            ? findLinkedStaffForUser(targetUser, staff)
            : staff.find((m) =>
                targetUid === 'core_headteacher_sohel'
                  ? m.id === 'stf_headteacher_sohel'
                  : m.id !== 'stf_headteacher_sohel' &&
                    (m.id === targetUid ||
                      m.id === `stf_usr_${targetUid}` ||
                      targetUid === `usr_stf_${String(m.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`)
              );
          if (linkedStf) {
            try {
              const stfSync: Record<string, unknown> = { updatedAt: serverTimestamp() };
              if (patch.fullName !== undefined && patch.fullName.trim()) {
                stfSync.fullName = patch.fullName.trim().slice(0, 120);
              }
              if (patch.fullNameBn !== undefined) stfSync.fullNameBn = patch.fullNameBn.trim().slice(0, 120);
              if (patch.fatherName !== undefined) stfSync.fatherName = patch.fatherName.trim().slice(0, 120);
              if (patch.fatherNameBn !== undefined) stfSync.fatherNameBn = patch.fatherNameBn.trim().slice(0, 120);
              if (patch.motherName !== undefined) stfSync.motherName = patch.motherName.trim().slice(0, 120);
              if (patch.motherNameBn !== undefined) stfSync.motherNameBn = patch.motherNameBn.trim().slice(0, 160);
              if (patch.guardianName !== undefined) stfSync.guardianName = patch.guardianName.trim().slice(0, 120);
              if (patch.guardianNameBn !== undefined) stfSync.guardianNameBn = patch.guardianNameBn.trim().slice(0, 160);
              if (patch.guardianType !== undefined) stfSync.guardianType = patch.guardianType;
              if (patch.guardianRelation !== undefined) stfSync.guardianRelation = patch.guardianRelation.trim().slice(0, 60);
              if (patch.designation !== undefined) stfSync.designation = '';
              if (patch.qualification !== undefined) stfSync.qualification = patch.qualification.trim().slice(0, 160);
              if (patch.subjects !== undefined) stfSync.subjects = patch.subjects.slice(0, 20);
              if (patch.assignedClasses !== undefined) stfSync.assignedClasses = patch.assignedClasses.slice(0, 15);
              if (patch.assignedClassSubjects !== undefined) {
                stfSync.assignedClassSubjects = patch.assignedClassSubjects.slice(0, 40);
              }
              if (patch.nidNumber !== undefined) stfSync.nidNumber = patch.nidNumber.trim().slice(0, 40);
              if (patch.joiningDate !== undefined) stfSync.joiningDate = patch.joiningDate.trim().slice(0, 24);
              if (patch.bloodGroup !== undefined) stfSync.bloodGroup = patch.bloodGroup.trim().slice(0, 10);
              if (patch.address !== undefined) stfSync.address = patch.address.trim().slice(0, 240);
              if (patch.presentAddress !== undefined) stfSync.presentAddress = patch.presentAddress;
              if (patch.permanentAddress !== undefined) stfSync.permanentAddress = patch.permanentAddress;
              if (patch.sameAsPresentAddress !== undefined) {
                stfSync.sameAsPresentAddress = Boolean(patch.sameAsPresentAddress);
              }
              if (patch.bio !== undefined) stfSync.bio = patch.bio.trim().slice(0, 500);
              if (patch.email !== undefined) stfSync.email = patch.email.trim().slice(0, 160);
              if (patch.avatarUrl !== undefined) stfSync.avatarUrl = (patch.avatarUrl || '').slice(0, 350000);
              if (patch.signatureDataUrl !== undefined) {
                stfSync.signatureDataUrl = (patch.signatureDataUrl || '').slice(0, 180000);
              }
              if (patch.phoneNumber !== undefined) {
                stfSync.phoneCode = nextPhoneCode;
                stfSync.phoneNumber = nextPhoneNumber;
                stfSync.normalizedPhone = nextNormalizedPhone;
              }
              if (Object.keys(stfSync).length > 1) {
                await updateDoc(doc(db, 'staff', linkedStf.id), stfSync);
              }
            } catch {
              // Non-fatal staff directory sync
            }
          }
          if (effectiveTargetRole === 'headteacher' && patch.signatureDataUrl !== undefined) {
            try {
              await updateDoc(doc(db, 'settings', 'school_config'), {
                headteacherSignature: (patch.signatureDataUrl || '').slice(0, 180000),
                updatedAt: serverTimestamp(),
              });
            } catch {
              // Non-fatal settings signature sync
            }
          }
        }

        if (patch.status === 'approved') {
          void pushNotificationDoc(
            'Account Approved',
            `Your account has been approved by ${currentProfile?.fullName || 'School Administration'}.`,
            'account',
            targetUid,
            'user',
            targetUid
          );
        }
        pushToast(
          'success',
          isQuickRoleStatusOnly ? 'Account role & status updated' : 'Profile & Photo Saved Successfully!'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
      }
    },
    [
      authUser,
      checkDuplicatePhone,
      currentProfile?.fullName,
      currentProfile?.id,
      isMobileMode,
      pushNotificationDoc,
      pushToast,
      refreshServerState,
      registerPhoneLock,
      releasePhoneLock,
      staff,
      students,
      users,
    ]
  );

  const markHeadteacherResigned = useCallback(
    async (resignationDate: string, resignationReason = '') => {
      if (actualRole !== 'admin') {
        throw new Error('Only Admin can record Headteacher resignation.');
      }
      if (isMobileMode) {
        await runSchoolActionApi('markHeadteacherResigned', {
          resignationDate,
          resignationReason,
        });
        await refreshServerState();
        pushToast(
          'success',
          uiLanguage === 'bn'
            ? 'প্রধান শিক্ষকের পদত্যাগ রেকর্ড হয়েছে। এখন সক্রিয় শিক্ষক তালিকা থেকে নতুন প্রধান শিক্ষক নিয়োগ দিন।'
            : 'Headteacher resignation recorded. You can now appoint an active Teacher as the new Headteacher.'
        );
        return;
      }
      const currentHt = users.find((u) => u.role === 'headteacher' && u.status === 'approved');
      if (!currentHt) {
        throw new Error('No active Headteacher found.');
      }
      const htStaff = staff.find(
        (s) =>
          s.roleType === 'headteacher' ||
          (currentHt.normalizedPhone && isSamePhoneNumber(s.normalizedPhone, currentHt.normalizedPhone))
      );
      if (htStaff) {
        await updateDoc(doc(db, 'staff', htStaff.id), {
          resignationDate,
          resignationReason: resignationReason.trim().slice(0, 240),
          status: 'inactive',
          updatedAt: serverTimestamp(),
        });
      }
      pushToast(
        'success',
        uiLanguage === 'bn'
          ? 'প্রধান শিক্ষকের পদত্যাগ রেকর্ড হয়েছে।'
          : 'Headteacher resignation recorded.'
      );
    },
    [actualRole, isMobileMode, pushToast, refreshServerState, staff, uiLanguage, users]
  );

  const transferHeadteacherRole = useCallback(
    async (targetUserId: string) => {
      if (actualRole !== 'admin') {
        throw new Error('Only Admin can appoint a new Headteacher.');
      }
      if (isMobileMode) {
        await runSchoolActionApi('transferHeadteacherRole', { targetUserId });
        await refreshServerState();
        pushToast(
          'success',
          uiLanguage === 'bn'
            ? 'নতুন প্রধান শিক্ষক সফলভাবে নিয়োগ ও অনুমোদিত হয়েছেন।'
            : 'New Headteacher appointed and approved successfully.'
        );
        return;
      }
      try {
        const target = users.find((u) => u.id === targetUserId || u.uid === targetUserId);
        if (!target) {
          throw new Error('Selected account was not found.');
        }
        const currentHeadteachers = users.filter(
          (u) => u.role === 'headteacher' && u.status === 'approved' && u.id !== target.id
        );
        await updateDoc(doc(db, 'users', target.id), {
          role: 'headteacher',
          status: 'approved',
          designation: 'Headteacher',
          updatedAt: serverTimestamp(),
        });
        for (const prev of currentHeadteachers) {
          await updateDoc(doc(db, 'users', prev.id), {
            role: 'teacher',
            status: 'approved',
            isProtected: false,
            updatedAt: serverTimestamp(),
          });
          const prevStaff = staff.find((s) => isSamePhoneNumber(s.normalizedPhone, prev.normalizedPhone));
          if (prevStaff) {
            await updateDoc(doc(db, 'staff', prevStaff.id), {
              roleType: 'teacher',
              updatedAt: serverTimestamp(),
            });
          }
        }
        const targetStaff = staff.find((s) => isSamePhoneNumber(s.normalizedPhone, target.normalizedPhone));
        if (targetStaff) {
          await updateDoc(doc(db, 'staff', targetStaff.id), {
            roleType: 'headteacher',
            status: 'active',
            updatedAt: serverTimestamp(),
          });
        }
        await saveSettings({
          headteacherName: target.fullName,
          headteacherNameBn: target.fullNameBn || '',
          headteacherSignature: target.signatureDataUrl || '',
        });
        pushToast('success', `${target.fullName} appointed as the new Headteacher.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${targetUserId}`);
      }
    },
    [actualRole, isMobileMode, pushToast, refreshServerState, saveSettings, staff, uiLanguage, users]
  );

  const pushAccountDeletionImmediately = useCallback(
    async (overrides: {
      nextUsers?: UserProfile[];
      nextStudents?: StudentRecord[];
      nextStaff?: StaffMember[];
      nextPhoneRegistry?: PhoneRegistryRecord[];
      deletedIds: string[];
    }) => {
      const mergedDeletedAccounts = await recordDeletedAccountIdsLocally(overrides.deletedIds);
      const mergedDeletedAll = Array.from(
        new Set([...getExplicitDeletedIdsSync(), ...mergedDeletedAccounts, ...overrides.deletedIds])
      );
      const delSet = new Set(mergedDeletedAll);
      const nextUsers = (overrides.nextUsers ?? users).filter(
        (u) => !delSet.has(u.uid) && !delSet.has(u.id)
      );
      const nextStudents = (overrides.nextStudents ?? students).filter((s) => !delSet.has(s.id));
      const nextStaff = (overrides.nextStaff ?? staff).filter((s) => !delSet.has(s.id));
      const nextPhoneRegistry = overrides.nextPhoneRegistry ?? phoneRegistry;

      setGdrivePendingSync(true);
      mirrorMergedSnapshotToLocalAuthStore({
        settings,
        users: nextUsers,
        students: nextStudents,
        staff: nextStaff,
        phoneRegistry: nextPhoneRegistry,
        deletedIds: mergedDeletedAll,
        deletedAccountIds: mergedDeletedAccounts,
      });

      await persistSchoolSnapshotLocally({
        settings,
        users: nextUsers,
        students: nextStudents,
        staff: nextStaff,
        attendance,
        notices,
        admissions,
        examRoutines,
        examRoutineSheets,
        examSchedules,
        results,
        fees,
        teacherSalaries,
        schoolExpenses,
        leaves,
        certificates,
        notifications,
      }).catch(() => {});

      const snapshotPayload = {
        version: 2,
        fileName: MASTER_DRIVE_BACKUP_FILE_NAME,
        folderName: MASTER_DRIVE_SYNC_FOLDER_NAME,
        syncMode: 'patch_in_place',
        exportedAt: new Date().toISOString(),
        marksWipeVersion: MARKS_WIPE_VERSION,
        schoolId: SCHOOL_ID,
        settings,
        users: nextUsers,
        students: nextStudents,
        staff: nextStaff,
        attendance,
        notices,
        admissions,
        examRoutines,
        examRoutineSheets,
        examSchedules,
        results,
        fees,
        teacherSalaries,
        schoolExpenses,
        leaves,
        certificates,
        notifications,
        adminApprovalRequests,
        phoneRegistry: nextPhoneRegistry,
        deletedIds: mergedDeletedAll,
        deletedAccountIds: mergedDeletedAccounts,
      };
      const serialized = JSON.stringify(snapshotPayload);
      saveLocalDbSnapshot(serialized);
      latestSnapshotRef.current = serialized;
      latestFingerprintRef.current = serialized;

      const activeUrl = resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);
      if (activeUrl && isValidGoogleDriveWebhookUrl(activeUrl)) {
        void executeGoogleDrivePush(activeUrl, serialized, serialized, { silent: true }).catch(() => {
          setGdrivePendingSync(true);
        });
      }
    },
    [
      adminApprovalRequests,
      admissions,
      attendance,
      certificates,
      examRoutineSheets,
      examRoutines,
      examSchedules,
      executeGoogleDrivePush,
      fees,
      leaves,
      notices,
      notifications,
      phoneRegistry,
      results,
      schoolExpenses,
      settings,
      staff,
      students,
      teacherSalaries,
      users,
    ]
  );

  const rejectAndDeleteUser = useCallback(
    async (user: UserProfile) => {
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error('Only Headteacher Md. Sohel Rana or Admin can permanently delete accounts.');
      }
      const targetUid = user.uid || user.id;
      const targetNorm =
        user.normalizedPhone || normalizePhone(user.phoneCode || '+880', user.phoneNumber || '');
      const linkedStaffIds =
        user.role !== 'student'
          ? staff
              .filter(
                (s) =>
                  (targetNorm && isSamePhoneNumber(s.normalizedPhone, targetNorm)) ||
                  s.id === `stf_usr_${targetUid}` ||
                  targetUid === `usr_stf_${s.id}`
              )
              .map((s) => s.id)
          : [];
      // Strictly match ONLY the student specifically linked to THIS user (NEVER delete siblings sharing the guardian phone!)
      const linkedStudentIds =
        user.role === 'student'
          ? students
              .filter(
                (s) =>
                  (user.linkedStudentId && s.id === user.linkedStudentId) ||
                  targetUid === `usr_stu_${s.id}` ||
                  user.id === `usr_stu_${s.id}`
              )
              .map((s) => s.id)
          : [];
      const allRemovedIds = Array.from(
        new Set([targetUid, user.id, ...linkedStaffIds, ...linkedStudentIds].filter(Boolean))
      );

      await recordDeletedAccountIdsLocally(allRemovedIds);
      const nextUsers = users.filter((u) => u.uid !== targetUid && u.id !== user.id);
      const stfSet = new Set(linkedStaffIds);
      const stuSet = new Set(linkedStudentIds);
      const nextStaff = linkedStaffIds.length > 0 ? staff.filter((s) => !stfSet.has(s.id)) : staff;
      const nextStudents =
        linkedStudentIds.length > 0 ? students.filter((s) => !stuSet.has(s.id)) : students;
      const siblingStillUsesPhone =
        Boolean(targetNorm) &&
        (nextUsers.some((u) => isSamePhoneNumber(u.normalizedPhone, targetNorm)) ||
          nextStudents.some((s) => isSamePhoneNumber(s.normalizedPhone, targetNorm)));
      const nextPhoneRegistry = phoneRegistry.filter(
        (r) =>
          !(!siblingStillUsesPhone && targetNorm && isSamePhoneNumber(r.normalizedPhone, targetNorm)) &&
          !allRemovedIds.includes(r.entityId)
      );

      if (isMobileMode) {
        await runSchoolActionApi('rejectAndDeleteUser', { userId: targetUid });
        if (!siblingStillUsesPhone) {
          await clearPasswordChangeLocally(targetNorm, targetUid);
        }
        setUsers(nextUsers);
        if (linkedStaffIds.length > 0) setStaff(nextStaff);
        if (linkedStudentIds.length > 0) setStudents(nextStudents);
        setPhoneRegistry(nextPhoneRegistry);
        await pushAccountDeletionImmediately({
          nextUsers,
          nextStudents,
          nextStaff,
          nextPhoneRegistry,
          deletedIds: allRemovedIds,
        });
        await refreshServerState();
        pushToast('info', `Account "${user.fullName}" permanently deleted`);
        return;
      }
      try {
        await deleteDoc(doc(db, 'users', user.id));
        for (const sid of linkedStaffIds) {
          try {
            await deleteDoc(doc(db, 'staff', sid));
          } catch {
            // Non-fatal linked staff cleanup
          }
        }
        for (const stid of linkedStudentIds) {
          try {
            await deleteDoc(doc(db, 'students', stid));
          } catch {
            // Non-fatal linked student cleanup
          }
        }
        await releasePhoneLock(siblingStillUsesPhone ? '' : targetNorm, allRemovedIds);
        if (!siblingStillUsesPhone) {
          await clearPasswordChangeLocally(targetNorm, targetUid);
        }
        setUsers(nextUsers);
        if (linkedStaffIds.length > 0) setStaff(nextStaff);
        if (linkedStudentIds.length > 0) setStudents(nextStudents);
        setPhoneRegistry(nextPhoneRegistry);
        await pushAccountDeletionImmediately({
          nextUsers,
          nextStudents,
          nextStaff,
          nextPhoneRegistry,
          deletedIds: allRemovedIds,
        });
        pushToast('info', `Account "${user.fullName}" permanently deleted`);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.id}`);
      }
    },
    [
      actualRole,
      isMobileMode,
      phoneRegistry,
      pushAccountDeletionImmediately,
      pushToast,
      refreshServerState,
      releasePhoneLock,
      staff,
      students,
      users,
    ]
  );

  const addStudent: SchoolContextValue['addStudent'] = useCallback(
    async (input) => {
      if (!authUser) return;
      const norm = normalizePhone(input.phoneCode || '+880', input.phoneNumber || '');
      if (!norm || norm.length < 6) {
        throw new Error('Please enter a valid guardian mobile number.');
      }
      const targetSession = String(input.session || settings.academicSession || '2026').trim();
      const dupSlotStudent = findDuplicateClassSessionRollStudent(canonicalStudents, {
        className: input.className,
        session: targetSession,
        rollNumber: input.rollNumber,
        defaultSession: settings.academicSession,
      });
      if (dupSlotStudent) {
        throw new Error(
          formatDuplicateClassSessionRollError(
            input.rollNumber,
            input.className,
            targetSession,
            uiLanguageRef.current
          )
        );
      }
      if (isMobileMode) {
        await runSchoolActionApi('addStudent', { ...input });
        await refreshServerState();
        pushToast('success', `Student "${input.fullName.trim()}" added`);
        return;
      }
      await checkDuplicatePhone(norm, undefined, { allowStudentSiblingShare: true });
      const id = generateUniqueStudentId(canonicalStudents, input.session || settings.academicSession);
      const payload = {
        fullName: input.fullName.trim().slice(0, 120),
        fullNameBn: (input.fullNameBn || '').trim().slice(0, 120),
        fatherName: (input.fatherName || '').trim().slice(0, 120),
        fatherNameBn: (input.fatherNameBn || '').trim().slice(0, 120),
        motherName: (input.motherName || '').trim().slice(0, 120),
        motherNameBn: (input.motherNameBn || '').trim().slice(0, 120),
        className: input.className.slice(0, 40),
        section: (input.section || 'A').slice(0, 20),
        rollNumber: input.rollNumber.trim().slice(0, 30),
        session: (input.session || settings.academicSession).slice(0, 32),
        guardianName: (input.guardianName || input.fatherName || input.fullName || '').trim().slice(0, 120),
        guardianNameBn: (input.guardianNameBn || '').trim().slice(0, 160),
        guardianType: input.guardianType || '',
        guardianRelation: (input.guardianRelation || '').trim().slice(0, 60),
        phoneCode: (input.phoneCode || '+880').slice(0, 10),
        phoneNumber: (input.phoneNumber || '').slice(0, 24),
        normalizedPhone: norm,
        address: (input.address || '').slice(0, 240),
        ...(input.presentAddress ? { presentAddress: input.presentAddress } : {}),
        ...(input.permanentAddress ? { permanentAddress: input.permanentAddress } : {}),
        sameAsPresentAddress: Boolean(input.sameAsPresentAddress),
        avatarUrl: (input.avatarUrl || '').slice(0, 160000),
        identityDocType: input.identityDocType || 'birth_certificate',
        ...(input.identityDoc !== undefined ? { identityDoc: input.identityDoc } : {}),
        ...(input.fatherNidDoc !== undefined ? { fatherNidDoc: input.fatherNidDoc } : {}),
        ...(input.motherNidDoc !== undefined ? { motherNidDoc: input.motherNidDoc } : {}),
        ...(input.nidDocuments !== undefined ? { nidDocuments: input.nidDocuments } : {}),
        bloodGroup: (input.bloodGroup || '').slice(0, 10),
        dateOfBirth: (input.dateOfBirth || '').slice(0, 24),
        gender: (input.gender || 'Male').slice(0, 20),
        status: input.status || 'active',
        admissionType:
          input.admissionType === 'regular' ? 'regular' : 'new_admission',
        admissionYear: (input.admissionYear || input.session || settings.academicSession).slice(0, 16),
        includeAdmissionFee: input.admissionType !== 'regular',
        ...(input.dafEnabled !== undefined ? { dafEnabled: Boolean(input.dafEnabled) } : {}),
        ...(input.dafEnabled && input.customAdmissionFee !== undefined && input.customAdmissionFee !== null
          ? { customAdmissionFee: Math.max(0, Math.min(1000000, Math.round(Number(input.customAdmissionFee) || 0))) }
          : {}),
        ...(input.dmfEnabled !== undefined ? { dmfEnabled: Boolean(input.dmfEnabled) } : {}),
        ...(input.customMonthlyFee !== undefined && input.customMonthlyFee !== null
          ? {
              dmfEnabled: input.dmfEnabled !== undefined ? Boolean(input.dmfEnabled) : true,
              customMonthlyFee: Math.max(0, Math.min(1000000, Math.round(Number(input.customMonthlyFee) || 0))),
            }
          : {}),
        qrCodeValue: `CCS|STUDENT|${id}|${input.fullName.trim()}|${input.className}|${input.rollNumber.trim()}`.slice(0, 120),
        schoolId: SCHOOL_ID,
        ownerId: authUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'students', id), payload);
        pushToast('success', `Student "${payload.fullName}" added`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `students/${id}`);
      }
    },
    [authUser, checkDuplicatePhone, effectiveRole, isMobileMode, pushToast, refreshServerState, settings.academicSession, students]
  );

  const updateStudent = useCallback(
    async (studentId: string, patch: Partial<StudentRecord>) => {
      const existing = students.find((s) => s.id === studentId);
      if (existing) {
        const nextStatus = patch.status ?? existing.status ?? 'active';
        if (nextStatus !== 'left' && nextStatus !== 'alumni') {
          const nextClass = String(patch.className ?? existing.className ?? '').trim();
          const nextSession = String(
            patch.session ?? existing.session ?? settings.academicSession ?? '2026'
          ).trim();
          const nextRoll = String(patch.rollNumber ?? existing.rollNumber ?? '').trim();
          if (nextClass && nextRoll) {
            const dupRoll = findDuplicateClassSessionRollStudent(students, {
              className: nextClass,
              session: nextSession,
              rollNumber: nextRoll,
              excludeStudentId: studentId,
              defaultSession: settings.academicSession,
            });
            if (dupRoll) {
              throw new Error(
                formatDuplicateClassSessionRollError(
                  nextRoll,
                  nextClass,
                  nextSession,
                  uiLanguageRef.current
                )
              );
            }
          }
        }
      }
      const notifyDiscountIfChanged = () => {
        if (!existing) return;
        const discountTouched =
          'monthlyDiscountType' in patch ||
          'monthlyDiscountValue' in patch ||
          'dmfEnabled' in patch ||
          'customMonthlyFee' in patch;
        if (!discountTouched) return;
        const mergedStudent: StudentRecord = { ...existing, ...patch };
        const feeInfo = getApplicableMonthlyFee(
          mergedStudent,
          settings,
          mergedStudent.session || settings.academicSession
        );
        const contacts = resolveStudentTargetContacts(mergedStudent);
        const discountAmt = Math.max(0, Math.round(feeInfo.discountAmount || 0));
        triggerNotification({
          title: 'Monthly Fee Discount Updated',
          message:
            discountAmt > 0
              ? `Monthly Fee Discount Updated: ৳${discountAmt}/month discount applied to ${mergedStudent.fullName}'s account (Payable: ৳${feeInfo.applicable}/month).`
              : `Monthly Fee structure updated for ${mergedStudent.fullName} (Payable: ৳${feeInfo.applicable}/month).`,
          type: 'fee',
          targetUserIds: contacts.targetUserIds,
          targetPhones: contacts.targetPhones,
          actionTab: 'economic_account',
          referenceId: studentId,
          relatedEntityType: 'fee',
        });
      };

      const isPhotoOnlyStudentPatch =
        Object.keys(patch).length > 0 &&
        Object.keys(patch).every((k) => k === 'avatarUrl' || k === 'photoDataUrl');

      const hasStudentPhotoPatch = 'photoDataUrl' in patch || 'avatarUrl' in patch;
      const rawStuPhoto =
        patch.photoDataUrl !== undefined ? patch.photoDataUrl : patch.avatarUrl;
      const cleanStuPhoto = hasStudentPhotoPatch
        ? rawStuPhoto === ''
          ? ''
          : sanitizePermanentPhotoUrl(rawStuPhoto)
        : resolvePreferredPhotoUrl(existing?.photoDataUrl, existing?.avatarUrl);
      const effectiveStuPhoto =
        hasStudentPhotoPatch && rawStuPhoto !== '' && !cleanStuPhoto
          ? resolvePreferredPhotoUrl(existing?.photoDataUrl, existing?.avatarUrl)
          : cleanStuPhoto;
      const sanitizedPatch: Partial<StudentRecord> = {
        ...patch,
        ...(hasStudentPhotoPatch
          ? { avatarUrl: effectiveStuPhoto, photoDataUrl: effectiveStuPhoto }
          : {}),
      };

      if (hasStudentPhotoPatch) {
        const nowMediaIso = new Date().toISOString();
        const linkedStuUser = existing ? findLinkedUserForStudent(existing, users) : null;
        const targetMediaIds = [
          studentId,
          ...(linkedStuUser ? [linkedStuUser.uid || linkedStuUser.id] : []),
        ].filter(Boolean);
        for (const mid of targetMediaIds) {
          if (effectiveStuPhoto === '') {
            explicitlyClearedPhotoIdsRef.current.add(mid);
          } else {
            explicitlyClearedPhotoIdsRef.current.delete(mid);
          }
          const mediaKey = getAvatarMediaStorageKey(mid);
          if (!mediaKey) continue;
          profileMediaCacheRef.current = {
            ...profileMediaCacheRef.current,
            [mediaKey]: {
              ...(getProfileMediaEntryForId(profileMediaCacheRef.current, mid) || {}),
              avatarUrl: effectiveStuPhoto,
              photoDataUrl: effectiveStuPhoto,
              updatedAt: nowMediaIso,
            },
          };
        }
        await saveProfilePhotoLocally(targetMediaIds, effectiveStuPhoto);
      }

      if (isMobileMode) {
        await runSchoolActionApi('updateStudent', { studentId, patch: sanitizedPatch });
        const nextFullName =
          typeof sanitizedPatch.fullName === 'string' && sanitizedPatch.fullName.trim()
            ? sanitizedPatch.fullName.trim()
            : existing?.fullName;
        const nextRollNumber =
          typeof sanitizedPatch.rollNumber === 'string' && sanitizedPatch.rollNumber.trim()
            ? sanitizedPatch.rollNumber.trim()
            : existing?.rollNumber;
        setStudents((prev) =>
          prev.map((s) =>
            s.id === studentId ? { ...s, ...sanitizedPatch, updatedAt: new Date().toISOString() } : s
          )
        );
        // Mirror strictly onto ONLY this student's dedicated login account (never siblings!)
        if (hasStudentPhotoPatch) {
          const expectedStuUid = `usr_stu_${String(studentId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
          setUsers((prev) =>
            prev.map((u) =>
              u.role === 'student' &&
              (u.linkedStudentId === studentId || u.uid === expectedStuUid || u.id === expectedStuUid)
                ? { ...u, avatarUrl: effectiveStuPhoto, photoDataUrl: effectiveStuPhoto, updatedAt: new Date().toISOString() }
                : u
            )
          );
        }
        if (nextFullName || nextRollNumber) {
          setResults((prev) =>
            prev.map((r) =>
              r.studentId === studentId
                ? {
                    ...r,
                    ...(nextFullName ? { studentName: nextFullName } : {}),
                    ...(nextRollNumber ? { rollNumber: nextRollNumber } : {}),
                  }
                : r
            )
          );
        }
        setGdrivePendingSync(true);
        if (!isPhotoOnlyStudentPatch) {
          try {
            await refreshServerState();
          } catch {
            // Local state + storage already committed
          }
        }
        notifyDiscountIfChanged();
        pushToast(
          'success',
          isPhotoOnlyStudentPatch
            ? effectiveStuPhoto
              ? 'Profile photo updated'
              : 'Profile photo removed.'
            : 'Profile & Photo Saved Successfully!'
        );
        return;
      }
      if (!existing) return;
      if (isPhotoOnlyStudentPatch) {
        const nextAvatar = effectiveStuPhoto.slice(0, 350000);
        setStudents((prev) =>
          prev.map((s) =>
            s.id === studentId
              ? { ...s, avatarUrl: nextAvatar, photoDataUrl: nextAvatar, updatedAt: new Date().toISOString() }
              : s
          )
        );
        try {
          await updateDoc(doc(db, 'students', studentId), {
            avatarUrl: nextAvatar,
            photoDataUrl: nextAvatar,
            updatedAt: serverTimestamp(),
          });
          const linkedStuUser = findLinkedUserForStudent(existing, users);
          if (linkedStuUser) {
            await updateDoc(doc(db, 'users', linkedStuUser.uid || linkedStuUser.id), {
              avatarUrl: nextAvatar,
              photoDataUrl: nextAvatar,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
          setGdrivePendingSync(true);
          pushToast('success', nextAvatar ? 'Profile photo updated' : 'Profile photo removed.');
          return;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `students/${studentId}`);
          return;
        }
      }
      const code = patch.phoneCode ?? existing.phoneCode ?? '+880';
      const num = patch.phoneNumber ?? existing.phoneNumber ?? '';
      const norm = num ? normalizePhone(code, num) : existing.normalizedPhone;
      if (norm && !isSamePhoneNumber(norm, existing.normalizedPhone)) {
        const linkedStuUserPre = findLinkedUserForStudent(existing, users);
        const stuExcludeIds = [
          studentId,
          ...(linkedStuUserPre ? [linkedStuUserPre.uid, linkedStuUserPre.id] : []),
        ];
        await checkDuplicatePhone(norm, stuExcludeIds, { allowStudentSiblingShare: true });
      }
      const updatePayload: Record<string, unknown> = {
        fullName: (patch.fullName ?? existing.fullName).slice(0, 120),
        fullNameBn: (patch.fullNameBn ?? existing.fullNameBn ?? '').slice(0, 120),
        fatherName: (patch.fatherName ?? existing.fatherName ?? '').slice(0, 120),
        fatherNameBn: (patch.fatherNameBn ?? existing.fatherNameBn ?? '').slice(0, 120),
        motherName: (patch.motherName ?? existing.motherName ?? '').slice(0, 120),
        motherNameBn: (patch.motherNameBn ?? existing.motherNameBn ?? '').slice(0, 120),
        className: (patch.className ?? existing.className).slice(0, 40),
        section: (patch.section ?? existing.section ?? 'A').slice(0, 20),
        rollNumber: (patch.rollNumber ?? existing.rollNumber).slice(0, 30),
        session: (patch.session ?? existing.session ?? settings.academicSession).slice(0, 32),
        guardianName: (patch.guardianName ?? existing.guardianName).slice(0, 120),
        guardianNameBn: (patch.guardianNameBn ?? existing.guardianNameBn ?? '').slice(0, 160),
        guardianType: patch.guardianType ?? existing.guardianType ?? '',
        guardianRelation: (patch.guardianRelation ?? existing.guardianRelation ?? '').slice(0, 60),
        phoneCode: code.slice(0, 10),
        phoneNumber: num.slice(0, 24),
        normalizedPhone: norm,
        address: (patch.address ?? existing.address ?? '').slice(0, 240),
        ...(patch.presentAddress !== undefined ? { presentAddress: patch.presentAddress } : {}),
        ...(patch.permanentAddress !== undefined ? { permanentAddress: patch.permanentAddress } : {}),
        sameAsPresentAddress: Boolean(patch.sameAsPresentAddress ?? existing.sameAsPresentAddress ?? false),
        avatarUrl: effectiveStuPhoto.slice(0, 350000),
        photoDataUrl: effectiveStuPhoto.slice(0, 350000),
        identityDocType: patch.identityDocType ?? existing.identityDocType ?? 'birth_certificate',
        ...(patch.identityDoc !== undefined ? { identityDoc: patch.identityDoc } : {}),
        ...(patch.fatherNidDoc !== undefined ? { fatherNidDoc: patch.fatherNidDoc } : {}),
        ...(patch.motherNidDoc !== undefined ? { motherNidDoc: patch.motherNidDoc } : {}),
        ...(patch.nidDocuments !== undefined ? { nidDocuments: patch.nidDocuments } : {}),
        bloodGroup: (patch.bloodGroup ?? existing.bloodGroup ?? '').slice(0, 10),
        dateOfBirth: (patch.dateOfBirth ?? existing.dateOfBirth ?? '').slice(0, 24),
        gender: (patch.gender ?? existing.gender ?? 'Male').slice(0, 20),
        status: patch.status ?? existing.status,
        ...('admissionType' in patch || 'includeAdmissionFee' in patch
          ? (() => {
              const nextAdmType =
                patch.admissionType === 'new_admission' ||
                (patch.admissionType === undefined && patch.includeAdmissionFee === true)
                  ? 'new_admission'
                  : 'regular';
              return {
                admissionType: nextAdmType,
                includeAdmissionFee: nextAdmType === 'new_admission',
                ...(nextAdmType === 'new_admission'
                  ? {
                      admissionYear: (
                        patch.admissionYear ||
                        patch.session ||
                        existing.admissionYear ||
                        existing.session ||
                        settings.academicSession
                      ).slice(0, 16),
                    }
                  : {}),
              };
            })()
          : {}),
        ...('admissionYear' in patch && patch.admissionYear
          ? { admissionYear: String(patch.admissionYear).slice(0, 16) }
          : {}),
        ...(effectiveRole === 'admin' || effectiveRole === 'headteacher'
          ? {
              ...('leftDate' in patch
                ? { leftDate: String(patch.leftDate || '').trim().slice(0, 24) }
                : {}),
              ...('leftReason' in patch
                ? { leftReason: String(patch.leftReason || '').trim().slice(0, 240) }
                : {}),
              ...('dafEnabled' in patch ? { dafEnabled: Boolean(patch.dafEnabled) } : {}),
              ...('customAdmissionFee' in patch
                ? {
                    customAdmissionFee:
                      patch.customAdmissionFee === null || patch.customAdmissionFee === undefined
                        ? null
                        : Math.max(0, Math.min(1000000, Math.round(Number(patch.customAdmissionFee) || 0))),
                  }
                : {}),
              ...('dmfEnabled' in patch ? { dmfEnabled: Boolean(patch.dmfEnabled) } : {}),
              ...('customMonthlyFee' in patch
                ? {
                    customMonthlyFee:
                      patch.customMonthlyFee === null || patch.customMonthlyFee === undefined
                        ? null
                        : Math.max(0, Math.min(1000000, Math.round(Number(patch.customMonthlyFee) || 0))),
                  }
                : {}),
              ...('monthlyDiscountType' in patch
                ? {
                    monthlyDiscountType:
                      patch.monthlyDiscountType === 'fixed' || patch.monthlyDiscountType === 'percent'
                        ? patch.monthlyDiscountType
                        : 'none',
                  }
                : {}),
              ...('monthlyDiscountValue' in patch
                ? {
                    monthlyDiscountValue:
                      patch.monthlyDiscountValue === null || patch.monthlyDiscountValue === undefined
                        ? null
                        : Math.max(
                            0,
                            Math.min(
                              patch.monthlyDiscountType === 'percent' ? 100 : 1000000,
                              Math.round(Number(patch.monthlyDiscountValue) * 100) / 100 || 0
                            )
                          ),
                  }
                : {}),
              ...('monthlyDiscountNote' in patch
                ? { monthlyDiscountNote: String(patch.monthlyDiscountNote || '').trim().slice(0, 200) }
                : {}),
            }
          : {}),
        ...('extraDues' in patch &&
        (effectiveRole === 'admin' || effectiveRole === 'headteacher' || effectiveRole === 'accountant')
          ? { extraDues: Array.isArray(patch.extraDues) ? patch.extraDues.slice(0, 50) : [] }
          : {}),
        qrCodeValue: `CCS|STUDENT|${studentId}|${(patch.fullName ?? existing.fullName)}|${(patch.className ?? existing.className)}|${(patch.rollNumber ?? existing.rollNumber)}`.slice(0, 120),
        updatedAt: serverTimestamp(),
      };
      try {
        await updateDoc(doc(db, 'students', studentId), updatePayload);
        // Mirror student profile/photo updates strictly onto THIS student's linked account (never overwrite siblings)
        const linkedStuUser = findLinkedUserForStudent(existing, users);
        if (linkedStuUser) {
          try {
            await updateDoc(doc(db, 'users', linkedStuUser.uid || linkedStuUser.id), {
              fullName: updatePayload.fullName,
              fullNameBn: updatePayload.fullNameBn,
              fatherName: updatePayload.fatherName,
              fatherNameBn: updatePayload.fatherNameBn,
              motherName: updatePayload.motherName,
              motherNameBn: updatePayload.motherNameBn,
              guardianName: updatePayload.guardianName,
              studentClass: updatePayload.className,
              studentRoll: updatePayload.rollNumber,
              bloodGroup: updatePayload.bloodGroup,
              address: updatePayload.address,
              avatarUrl: updatePayload.avatarUrl,
              phoneCode: updatePayload.phoneCode,
              phoneNumber: updatePayload.phoneNumber,
              normalizedPhone: updatePayload.normalizedPhone,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-fatal mirror
          }
        }
        // Sync updated student name / roll onto existing results for this permanent studentId
        const nextStuName = String(updatePayload.fullName || existing.fullName);
        const nextStuRoll = String(updatePayload.rollNumber || existing.rollNumber);
        if (nextStuName !== existing.fullName || nextStuRoll !== existing.rollNumber) {
          const matchingRes = results.filter((r) => r.studentId === studentId);
          if (matchingRes.length > 0) {
            setResults((prev) =>
              prev.map((r) =>
                r.studentId === studentId
                  ? { ...r, studentName: nextStuName, rollNumber: nextStuRoll }
                  : r
              )
            );
            for (const mr of matchingRes) {
              await setDoc(
                doc(db, 'results', mr.id),
                {
                  studentName: nextStuName,
                  rollNumber: nextStuRoll,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ).catch(() => {});
            }
          }
        }
        notifyDiscountIfChanged();
        pushToast('success', 'Profile & Photo Saved Successfully!');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `students/${studentId}`);
      }
    },
    [
      checkDuplicatePhone,
      effectiveRole,
      isMobileMode,
      pushToast,
      refreshServerState,
      registerPhoneLock,
      releasePhoneLock,
      resolveStudentTargetContacts,
      settings,
      students,
      triggerNotification,
      users,
    ]
  );

  const deleteStudent = useCallback(
    async (student: StudentRecord) => {
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error(
          'Only Headteacher Md. Sohel Rana or Admin is authorized to permanently delete student accounts.'
        );
      }
      const stuNorm =
        student.normalizedPhone || normalizePhone(student.phoneCode || '+880', student.phoneNumber || '');
      const siblingUsesPhone =
        Boolean(stuNorm) &&
        students.some((s) => s.id !== student.id && isSamePhoneNumber(s.normalizedPhone, stuNorm));
      const expectedUid = `usr_stu_${student.id}`;
      // Always remove THIS student's own login account (leaving siblings sharing the same guardian phone intact)
      const linkedUsers = users.filter(
        (u) =>
          u.role === 'student' &&
          !u.isProtected &&
          u.uid !== 'core_admin_main' &&
          (u.linkedStudentId === student.id ||
            u.uid === expectedUid ||
            u.id === expectedUid ||
            (!siblingUsesPhone && Boolean(stuNorm) && isSamePhoneNumber(u.normalizedPhone, stuNorm)))
      );
      const removedIds = Array.from(
        new Set([student.id, expectedUid, ...linkedUsers.map((u) => u.uid || u.id)].filter(Boolean))
      );

      await recordDeletedAccountIdsLocally(removedIds);
      const nextStudents = students.filter((s) => s.id !== student.id);
      const uidSet = new Set(linkedUsers.map((u) => u.uid));
      const nextUsers =
        linkedUsers.length > 0
          ? users.filter((u) => !uidSet.has(u.uid) && !uidSet.has(u.id))
          : users;
      const nextPhoneRegistry = !siblingUsesPhone && stuNorm
        ? phoneRegistry.filter(
            (r) => !isSamePhoneNumber(r.normalizedPhone, stuNorm) && !removedIds.includes(r.entityId)
          )
        : phoneRegistry.filter((r) => !removedIds.includes(r.entityId));

      if (isMobileMode) {
        await runSchoolActionApi('deleteStudent', { studentId: student.id });
        if (!siblingUsesPhone) {
          await clearPasswordChangeLocally(stuNorm, linkedUsers[0]?.uid);
        }
        setStudents(nextStudents);
        if (linkedUsers.length > 0) setUsers(nextUsers);
        setPhoneRegistry(nextPhoneRegistry);
        await pushAccountDeletionImmediately({
          nextUsers,
          nextStudents,
          nextPhoneRegistry,
          deletedIds: removedIds,
        });
        await refreshServerState();
        pushToast('info', `Student "${student.fullName}" permanently deleted`);
        return;
      }
      try {
        await deleteDoc(doc(db, 'students', student.id));
        for (const lu of linkedUsers) {
          try {
            await deleteDoc(doc(db, 'users', lu.id));
          } catch {
            // Non-fatal linked student login cleanup
          }
        }
        if (!siblingUsesPhone) {
          await releasePhoneLock(stuNorm, removedIds);
          await clearPasswordChangeLocally(stuNorm, linkedUsers[0]?.uid);
        } else {
          await releasePhoneLock('', removedIds);
        }
        setStudents(nextStudents);
        if (linkedUsers.length > 0) setUsers(nextUsers);
        setPhoneRegistry(nextPhoneRegistry);
        await pushAccountDeletionImmediately({
          nextUsers,
          nextStudents,
          nextPhoneRegistry,
          deletedIds: removedIds,
        });
        pushToast('info', `Student "${student.fullName}" permanently deleted`);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `students/${student.id}`);
      }
    },
    [
      actualRole,
      isMobileMode,
      phoneRegistry,
      pushAccountDeletionImmediately,
      pushToast,
      refreshServerState,
      releasePhoneLock,
      students,
      users,
    ]
  );

  const archiveStudentToStore = useCallback(
    async (student: StudentRecord, reason = '') => {
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error('Only Headteacher or Admin can delete student accounts.');
      }
      const cleanNote = reason.trim();
      const leftReason = cleanNote ? `[DELETED] ${cleanNote}` : '[DELETED]';
      await updateStudent(student.id, {
        status: 'left',
        leftDate: getTodayISO(),
        leftReason,
      });
      pushToast(
        'info',
        `"${student.fullName}" moved to Settings → Store Account.`
      );
    },
    [actualRole, pushToast, updateStudent]
  );

  const restoreStudentFromStore = useCallback(
    async (student: StudentRecord) => {
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error('Only Headteacher or Admin can restore archived student accounts.');
      }
      const targetSession = extractEducationYear(
        student.session || student.admissionYear || settings.academicSession
      );
      const dupRoll = findDuplicateClassSessionRollStudent(students, {
        className: student.className,
        session: targetSession,
        rollNumber: student.rollNumber,
        excludeStudentId: student.id,
        defaultSession: settings.academicSession,
      });
      if (dupRoll) {
        throw new Error(
          formatDuplicateClassSessionRollError(
            student.rollNumber,
            student.className,
            targetSession,
            uiLanguage
          )
        );
      }
      await updateStudent(student.id, {
        status: 'active',
        leftDate: '',
        leftReason: '',
      });
      pushToast(
        'success',
        `"${student.fullName}" restored to active Students list.`
      );
    },
    [actualRole, pushToast, settings.academicSession, students, uiLanguage, updateStudent]
  );

  const restoreHiddenClassStudents = useCallback(
    async (className: string, targetSession?: string) => {
      const targetClassKey = normalizeClassNameKey(className);
      const activeSession =
        extractEducationYear(targetSession || settings.academicSession || '2026') || '2026';
      const nowIso = new Date().toISOString();

      const idbSnap = await getIndexedDbSchoolSnapshot().catch(() => null);
      const lsSnap = getLocalSchoolSnapshotSync();
      const cachedMedia = await getMergedProfileMediaAsync();
      profileMediaCacheRef.current = cachedMedia;

      const byId = new Map<string, StudentRecord>();
      for (const s of students) {
        if (s?.id) byId.set(s.id, s);
      }

      const restoredRecords: StudentRecord[] = [];
      const unblacklistIds: string[] = [];

      // 1. Check IndexedDB & localStorage snapshots for any missing student records of this class (never delete existing)
      const snapshotStudents = [
        ...(Array.isArray(idbSnap?.students) ? idbSnap.students : []),
        ...(Array.isArray(lsSnap?.students) ? lsSnap.students : []),
      ];
      for (const snapStu of snapshotStudents) {
        const sid = String(snapStu?.id || '').trim();
        if (!sid || sid.includes('_seed_') || byId.has(sid)) continue;
        if (targetClassKey && normalizeClassNameKey(snapStu.className) !== targetClassKey) continue;
        if (snapStu.status === 'left' || snapStu.status === 'alumni') continue;
        const restored: StudentRecord = {
          ...snapStu,
          className: className || snapStu.className,
          session:
            String(snapStu.session || '').trim() &&
            !/^(null|undefined|none|n\/a|-)$/i.test(String(snapStu.session).trim())
              ? snapStu.session
              : activeSession,
          status: 'active',
          avatarUrl: snapStu.avatarUrl || cachedMedia[sid]?.avatarUrl || '',
          updatedAt: nowIso,
        };
        byId.set(sid, restored);
        restoredRecords.push(restored);
        unblacklistIds.push(sid);
      }

      // 2. Check approved Admissions for this class that lack an active StudentRecord
      for (const adm of admissions) {
        if (adm.status !== 'approved') continue;
        if (targetClassKey && normalizeClassNameKey(adm.appliedClass) !== targetClassKey) continue;
        const admNameKey = String(adm.applicantName || '').trim().toLowerCase();
        const admPhone = adm.normalizedPhone || normalizePhone(adm.phoneCode || '+880', adm.phoneNumber || '');
        const alreadyExists = Array.from(byId.values()).some((s) => {
          if (s.id === `stu_adm_${adm.id}`) return true;
          const sameClass = normalizeClassNameKey(s.className) === targetClassKey;
          const sameName = String(s.fullName || '').trim().toLowerCase() === admNameKey;
          const samePhone = admPhone && s.normalizedPhone && isSamePhoneNumber(s.normalizedPhone, admPhone);
          return sameClass && sameName && Boolean(samePhone || !admPhone);
        });
        if (alreadyExists) continue;
        const recoveredId = `stu_adm_${adm.id}`;
        const restored: StudentRecord = {
          id: recoveredId,
          fullName: adm.applicantName,
          fullNameBn: adm.applicantNameBn,
          fatherName: adm.fatherName,
          fatherNameBn: adm.fatherNameBn,
          motherName: adm.motherName,
          motherNameBn: adm.motherNameBn,
          className: className || adm.appliedClass,
          section: 'A',
          rollNumber: '',
          session: extractEducationYear(adm.admissionYear || '') || activeSession,
          admissionType: adm.admissionType || 'new_admission',
          admissionYear: extractEducationYear(adm.admissionYear || '') || activeSession,
          includeAdmissionFee: true,
          guardianName: adm.guardianName || adm.fatherName || adm.applicantName,
          guardianNameBn: adm.guardianNameBn,
          guardianType: adm.guardianType,
          guardianRelation: adm.guardianRelation,
          phoneCode: adm.phoneCode || '+880',
          phoneNumber: adm.phoneNumber || '',
          normalizedPhone: admPhone,
          address: adm.address || '',
          presentAddress: adm.presentAddress,
          permanentAddress: adm.permanentAddress,
          sameAsPresentAddress: adm.sameAsPresentAddress,
          avatarUrl: adm.studentPhotoUrl || cachedMedia[recoveredId]?.avatarUrl || '',
          dateOfBirth: adm.dateOfBirth,
          gender: adm.gender || 'Male',
          status: 'active',
          qrCodeValue: `CCS|STUDENT|${recoveredId}|${adm.applicantName}|${className || adm.appliedClass}|`.slice(0, 120),
          schoolId: SCHOOL_ID,
          ownerId: adm.submittedBy || authUser?.uid || 'system',
          createdAt: adm.createdAt || nowIso,
          updatedAt: nowIso,
        };
        byId.set(recoveredId, restored);
        restoredRecords.push(restored);
        unblacklistIds.push(recoveredId);
      }

      // 3. Check student UserProfile accounts whose studentClass matches this class and lack a StudentRecord
      for (const u of users) {
        if (u.role !== 'student' || String(u.status || '').toLowerCase() === 'rejected') continue;
        if (targetClassKey && normalizeClassNameKey(u.studentClass || '') !== targetClassKey) continue;
        const linkedId =
          u.linkedStudentId ||
          (u.uid.startsWith('usr_stu_') ? u.uid.slice('usr_stu_'.length) : '') ||
          `stu_usr_${u.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
        const uNameKey = String(u.fullName || '').trim().toLowerCase();
        const alreadyExists = Array.from(byId.values()).some((s) => {
          if (s.id === linkedId || (u.linkedStudentId && s.id === u.linkedStudentId)) return true;
          const sameClass = normalizeClassNameKey(s.className) === targetClassKey;
          const sameName = String(s.fullName || '').trim().toLowerCase() === uNameKey;
          const samePhone =
            u.normalizedPhone && s.normalizedPhone && isSamePhoneNumber(s.normalizedPhone, u.normalizedPhone);
          return sameClass && sameName && Boolean(samePhone || !u.normalizedPhone);
        });
        if (alreadyExists) continue;
        const restored: StudentRecord = {
          id: linkedId,
          fullName: u.fullName,
          fullNameBn: u.fullNameBn,
          fatherName: u.fatherName,
          fatherNameBn: u.fatherNameBn,
          motherName: u.motherName,
          motherNameBn: u.motherNameBn,
          className: className || u.studentClass || 'Play',
          section: 'A',
          rollNumber: u.studentRoll || '',
          session: activeSession,
          admissionType: 'regular',
          admissionYear: activeSession,
          includeAdmissionFee: true,
          guardianName: u.guardianName || u.fatherName || u.fullName,
          guardianNameBn: u.guardianNameBn,
          guardianType: u.guardianType,
          guardianRelation: u.guardianRelation,
          phoneCode: u.phoneCode || '+880',
          phoneNumber: u.phoneNumber || '',
          normalizedPhone: u.normalizedPhone || '',
          address: u.address || '',
          presentAddress: u.presentAddress,
          permanentAddress: u.permanentAddress,
          sameAsPresentAddress: u.sameAsPresentAddress,
          avatarUrl: u.avatarUrl || cachedMedia[linkedId]?.avatarUrl || cachedMedia[u.uid]?.avatarUrl || '',
          bloodGroup: u.bloodGroup,
          dateOfBirth: u.dateOfBirth,
          gender: u.gender || 'Male',
          status: 'active',
          qrCodeValue: `CCS|STUDENT|${linkedId}|${u.fullName}|${className || u.studentClass || 'Play'}|${u.studentRoll || ''}`.slice(0, 120),
          schoolId: SCHOOL_ID,
          ownerId: u.uid,
          createdAt: u.createdAt || nowIso,
          updatedAt: nowIso,
        };
        byId.set(linkedId, restored);
        restoredRecords.push(restored);
        unblacklistIds.push(linkedId);
      }

      // 4. Normalize missing/empty session or hidden/pending status on existing records of this class
      let normalizedSessionCount = 0;
      let reactivatedCount = 0;
      const patchedExisting: StudentRecord[] = [];
      for (const [sid, stu] of byId.entries()) {
        if (targetClassKey && normalizeClassNameKey(stu.className) !== targetClassKey) continue;
        if (stu.status === 'left' || stu.status === 'alumni') continue;
        const rawSession = String(stu.session || '').trim();
        const missingSession = !rawSession || /^(null|undefined|none|n\/a|-)$/i.test(rawSession);
        const rawStatus = String(stu.status || '').trim().toLowerCase();
        const isHiddenStatus = rawStatus !== 'active' && rawStatus !== 'promoted';
        if (missingSession || isHiddenStatus) {
          const updatedStu: StudentRecord = {
            ...stu,
            ...(missingSession ? { session: activeSession } : {}),
            ...(isHiddenStatus ? { status: 'active' } : {}),
            updatedAt: nowIso,
          };
          byId.set(sid, updatedStu);
          if (!restoredRecords.some((r) => r.id === sid)) {
            patchedExisting.push(updatedStu);
          }
          if (missingSession) normalizedSessionCount += 1;
          if (isHiddenStatus) reactivatedCount += 1;
        }
      }

      const nextStudentsList = Array.from(byId.values());

      if (unblacklistIds.length > 0) {
        await removeExplicitDeletionIdsLocally(unblacklistIds);
      }

      if (restoredRecords.length > 0 || patchedExisting.length > 0) {
        setStudents(nextStudentsList);
        const snapBase = idbSnap || lsSnap;
        if (snapBase) {
          void persistSchoolSnapshotLocally({
            ...snapBase,
            students: nextStudentsList,
          });
        }
        if (isMobileMode) {
          if (restoredRecords.length > 0) {
            await runSchoolActionApi('restoreMissingRecords', {
              forceRestoreIds: unblacklistIds,
              students: restoredRecords,
            }).catch(() => {});
          }
          for (const patched of patchedExisting) {
            await runSchoolActionApi('updateStudent', {
              studentId: patched.id,
              patch: { session: patched.session, status: patched.status },
            }).catch(() => {});
          }
          setGdrivePendingSync(true);
        } else if (actualRole === 'headteacher' || actualRole === 'admin') {
          for (const rec of [...restoredRecords, ...patchedExisting]) {
            await setDoc(
              doc(db, 'students', rec.id),
              {
                ...rec,
                schoolId: SCHOOL_ID,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {});
          }
        }
      }

      const classAll = nextStudentsList.filter(
        (s) => !targetClassKey || normalizeClassNameKey(s.className) === targetClassKey
      );
      const activeClass = classAll.filter((s) => s.status !== 'left' && s.status !== 'alumni');
      const totalVisibleInSession = activeClass.filter((s) => {
        const stuYr = getStudentSessionYear(s, settings.academicSession);
        return stuYr === activeSession;
      }).length;
      const otherSessionCount = activeClass.length - totalVisibleInSession;
      const archivedCount = classAll.length - activeClass.length;
      const pendingAdmissionsCount = admissions.filter(
        (a) =>
          a.status === 'pending' &&
          (!targetClassKey || normalizeClassNameKey(a.appliedClass) === targetClassKey)
      ).length;

      return {
        restoredCount: restoredRecords.length,
        normalizedSessionCount,
        reactivatedCount,
        totalVisibleInSession,
        otherSessionCount,
        pendingAdmissionsCount,
        archivedCount,
      };
    },
    [actualRole, admissions, authUser?.uid, isMobileMode, settings.academicSession, students, users]
  );

  const promoteStudents = useCallback(
    async (studentIds: string[], targetClass: string, targetSession: string) => {
      const isGraduated = targetClass === 'Graduated/Passed Out';
      if (isMobileMode) {
        await runSchoolActionApi('promoteStudents', { studentIds, targetClass, targetSession });
        await refreshServerState();
        pushToast(
          'success',
          isGraduated
            ? `Marked ${studentIds.length} student(s) as ${targetClass} (${targetSession})`
            : `Promoted ${studentIds.length} student(s) to ${targetClass} (${targetSession})`
        );
        return;
      }
      for (const sid of studentIds) {
        const s = students.find((x) => x.id === sid);
        if (!s) continue;
        try {
          await updateDoc(doc(db, 'students', sid), {
            className: targetClass,
            session: targetSession,
            status: isGraduated ? 'alumni' : 'promoted',
            admissionType: 'regular',
            includeAdmissionFee: false,
            qrCodeValue: `CCS|STUDENT|${sid}|${s.fullName}|${targetClass}|${s.rollNumber}`.slice(0, 120),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `students/${sid}`);
        }
      }
      pushToast(
        'success',
        isGraduated
          ? `Marked ${studentIds.length} student(s) as ${targetClass} (${targetSession})`
          : `Promoted ${studentIds.length} student(s) to ${targetClass} (${targetSession})`
      );
    },
    [isMobileMode, pushToast, refreshServerState, students]
  );

  const applyPromotionDemotion = useCallback<SchoolContextValue['applyPromotionDemotion']>(
    async ({ mode, updates, existingTargetRollUpdates = [] }) => {
      if (!updates || updates.length === 0) return;

      const promotedCount = updates.filter((u) => u.action === 'promoted').length;
      const retainedCount = updates.filter((u) => u.action === 'retained').length;
      const demotedCount = updates.filter((u) => u.action === 'demoted').length;

      if (isMobileMode) {
        await runSchoolActionApi('applyMeritPromotionDemotion', {
          mode,
          updates,
          existingTargetRollUpdates,
        });
        await refreshServerState();
      } else {
        // Persist directly to Firestore (historical exam results & marksheetSnapshots remain untouched)
        for (const item of updates) {
          const s = students.find((x) => x.id === item.studentId);
          if (!s) continue;
          const isGraduated = item.targetClass === 'Graduated/Passed Out';
          const nextStatus: StudentRecord['status'] = isGraduated
            ? 'alumni'
            : item.action === 'promoted'
              ? 'promoted'
              : 'active';
          try {
            await updateDoc(doc(db, 'students', item.studentId), {
              className: item.targetClass,
              session: item.targetSession || s.session || settings.academicSession,
              rollNumber: item.newRollNumber,
              status: nextStatus,
              admissionType: 'regular',
              includeAdmissionFee: false,
              qrCodeValue: `CCS|STUDENT|${item.studentId}|${s.fullName.slice(0, 40)}|${item.targetClass}|${item.newRollNumber}`.slice(
                0,
                120
              ),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `students/${item.studentId}`);
          }
          // Sync linked student user account if present
          const linkedUser = users.find(
            (u) =>
              u.role === 'student' &&
              ((s.ownerId && u.uid === s.ownerId) ||
                (s.normalizedPhone && isSamePhoneNumber(u.normalizedPhone, s.normalizedPhone)))
          );
          if (linkedUser) {
            try {
              await updateDoc(doc(db, 'users', linkedUser.uid), {
                studentClass: item.targetClass,
                studentRoll: item.newRollNumber,
                updatedAt: serverTimestamp(),
              });
            } catch {
              // ignore non-critical user mirror sync failures
            }
          }
        }

        // Re-sequence existing students in target class to guarantee zero duplicate roll numbers
        for (const extra of existingTargetRollUpdates) {
          if (updates.some((u) => u.studentId === extra.studentId)) continue;
          const s = students.find((x) => x.id === extra.studentId);
          if (!s) continue;
          try {
            await updateDoc(doc(db, 'students', extra.studentId), {
              rollNumber: extra.newRollNumber,
              qrCodeValue: `CCS|STUDENT|${extra.studentId}|${s.fullName.slice(0, 40)}|${s.className}|${extra.newRollNumber}`.slice(
                0,
                120
              ),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `students/${extra.studentId}`);
          }
        }
      }

      if (mode === 'demote') {
        pushToast(
          'success',
          `Demoted / reverted ${demotedCount} student(s) and recalculated sequential Roll Numbers ✓`
        );
      } else {
        const parts: string[] = [];
        if (promotedCount > 0) parts.push(`${promotedCount} promoted`);
        if (retainedCount > 0) parts.push(`${retainedCount} retained`);
        pushToast(
          'success',
          `Applied Merit Promotion (${parts.join(', ')}) and updated Roll Numbers ✓`
        );
      }
    },
    [isMobileMode, pushToast, refreshServerState, settings.academicSession, students, users]
  );

  const addStaff: SchoolContextValue['addStaff'] = useCallback(
    async (input) => {
      if (!authUser) return;
      const norm = normalizePhone(input.phoneCode || '+880', input.phoneNumber || '');
      if (!norm || norm.length < 6) {
        throw new Error('Please enter a valid mobile number.');
      }
      const canSetSalary = actualRole === 'headteacher';
      const cleanMonthlySalary =
        canSetSalary && Number(input.monthlySalary) > 0
          ? Math.max(0, Math.min(10000000, Math.round(Number(input.monthlySalary))))
          : 0;
      const cleanSalaryStartMonth =
        canSetSalary && cleanMonthlySalary > 0
          ? isValidYYYYMM(input.salaryStartMonth)
            ? input.salaryStartMonth!.trim()
            : getCurrentYYYYMM()
          : '';
      if (isMobileMode) {
        const sanitizedInput = canSetSalary
          ? {
              ...input,
              monthlySalary: cleanMonthlySalary,
              ...(cleanSalaryStartMonth ? { salaryStartMonth: cleanSalaryStartMonth } : {}),
            }
          : { ...input, monthlySalary: 0, salaryStartMonth: '' };
        await runSchoolActionApi('addStaff', sanitizedInput);
        await refreshServerState();
        pushToast('success', `${input.fullName.trim()} added to Teachers & Staff`);
        return;
      }
      await checkDuplicatePhone(norm);
      const id = generateSafeId('stf');
      const subjects = (input.subjects || []).map((s) => s.trim()).filter(Boolean).slice(0, 20);
      const assignedClasses = (input.assignedClasses || [])
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 15);
      const assignedClassSubjects = (input.assignedClassSubjects || []).slice(0, 40);
      const payload = {
        fullName: input.fullName.trim().slice(0, 120),
        fullNameBn: (input.fullNameBn || '').trim().slice(0, 120),
        fatherName: (input.fatherName || '').trim().slice(0, 120),
        fatherNameBn: (input.fatherNameBn || '').trim().slice(0, 120),
        motherName: (input.motherName || '').trim().slice(0, 120),
        motherNameBn: (input.motherNameBn || '').trim().slice(0, 160),
        guardianName: (input.guardianName || '').trim().slice(0, 120),
        guardianNameBn: (input.guardianNameBn || '').trim().slice(0, 160),
        guardianType: input.guardianType || '',
        guardianRelation: (input.guardianRelation || '').trim().slice(0, 60),
        roleType: input.roleType,
        designation: '',
        qualification: (input.qualification || '').trim().slice(0, 160),
        nidNumber: (input.nidNumber || '').trim().slice(0, 40),
        bloodGroup: (input.bloodGroup || '').trim().slice(0, 10),
        subjects,
        assignedClasses,
        assignedClassSubjects,
        bio: (input.bio || '').trim().slice(0, 500),
        avatarUrl: (input.avatarUrl || '').slice(0, 160000),
        signatureDataUrl: (input.signatureDataUrl || '').slice(0, 120000),
        address: (input.address || '').slice(0, 240),
        ...(input.presentAddress ? { presentAddress: input.presentAddress } : {}),
        ...(input.permanentAddress ? { permanentAddress: input.permanentAddress } : {}),
        sameAsPresentAddress: Boolean(input.sameAsPresentAddress),
        identityDocType: input.identityDocType || 'nid',
        ...(input.identityDoc !== undefined ? { identityDoc: input.identityDoc } : {}),
        ...(input.nidDocuments !== undefined ? { nidDocuments: input.nidDocuments } : {}),
        ...(input.academicCertificates !== undefined ? { academicCertificates: input.academicCertificates } : {}),
        ...(input.trainingCertificates !== undefined ? { trainingCertificates: input.trainingCertificates } : {}),
        phoneCode: (input.phoneCode || '+880').slice(0, 10),
        phoneNumber: (input.phoneNumber || '').slice(0, 24),
        normalizedPhone: norm,
        email: (input.email || '').trim().slice(0, 160),
        joiningDate: (input.joiningDate || getTodayISO()).slice(0, 24),
        monthlySalary: cleanMonthlySalary,
        ...(cleanSalaryStartMonth ? { salaryStartMonth: cleanSalaryStartMonth } : {}),
        status: input.status || 'active',
        qrCodeValue: `CCS|STAFF|${id}|${input.fullName.trim()}|${input.roleType}`.slice(0, 120),
        schoolId: SCHOOL_ID,
        ownerId: authUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'staff', id), payload);
        await registerPhoneLock(norm, 'staff', id);
        pushToast('success', `${payload.fullName} added to Teachers & Staff`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `staff/${id}`);
      }
    },
    [actualRole, authUser, checkDuplicatePhone, isMobileMode, pushToast, refreshServerState, registerPhoneLock]
  );

  const updateStaff = useCallback(
    async (staffId: string, patch: Partial<StaffMember>) => {
      const existing = staff.find((s) => s.id === staffId);
      if ('avatarUrl' in patch || 'signatureDataUrl' in patch) {
        const mediaPayload: { avatarUrl?: string; signatureDataUrl?: string } = {};
        if ('avatarUrl' in patch) mediaPayload.avatarUrl = patch.avatarUrl || '';
        if ('signatureDataUrl' in patch) mediaPayload.signatureDataUrl = patch.signatureDataUrl || '';
        await persistProfileMediaLocally(staffId, mediaPayload);
        const linkedStaffUser = existing ? findLinkedUserForStaff(existing, users) : null;
        if (linkedStaffUser) {
          await persistProfileMediaLocally(linkedStaffUser.uid || linkedStaffUser.id, mediaPayload);
        }
      }

      const isHtEditor = actualRole === 'headteacher';
      const isArchiveEditor = actualRole === 'headteacher' || actualRole === 'admin';
      const safePatch: Partial<StaffMember> = { ...patch };
      if (!isHtEditor) {
        delete safePatch.monthlySalary;
        delete safePatch.salaryStartMonth;
      }
      if (!isArchiveEditor) {
        delete safePatch.resignationDate;
        delete safePatch.resignationReason;
      }
      if (isHtEditor && 'monthlySalary' in safePatch) {
        const cleanNextSalary = Math.max(
          0,
          Math.min(10000000, Math.round(Number(safePatch.monthlySalary ?? 0) || 0))
        );
        safePatch.monthlySalary = cleanNextSalary;
        if (
          cleanNextSalary > 0 &&
          !isValidYYYYMM(safePatch.salaryStartMonth) &&
          !isValidYYYYMM(existing?.salaryStartMonth)
        ) {
          safePatch.salaryStartMonth = getCurrentYYYYMM();
        }
      }

      if (isMobileMode) {
        await runSchoolActionApi('updateStaff', { staffId, patch: safePatch });
        setStaff((prev) =>
          prev.map((m) =>
            m.id === staffId ? { ...m, ...safePatch, updatedAt: new Date().toISOString() } : m
          )
        );
        // Immediately mirror updated teacher name/phone onto any Class Teacher assignments pointing to this staffId
        if (
          settings.classTeachers &&
          ('fullName' in safePatch || 'fullNameBn' in safePatch || 'phoneNumber' in safePatch || 'phoneCode' in safePatch)
        ) {
          const nextName = String(safePatch.fullName ?? existing?.fullName ?? '').trim();
          const nextNameBn = String(safePatch.fullNameBn ?? existing?.fullNameBn ?? '').trim();
          const nextCode = safePatch.phoneCode ?? existing?.phoneCode ?? '+880';
          const nextNum = safePatch.phoneNumber ?? existing?.phoneNumber ?? '';
          const nextNorm = nextNum ? normalizePhone(nextCode, nextNum) : existing?.normalizedPhone || '';
          const nextCt = { ...settings.classTeachers };
          let ctUpdated = false;
          for (const [clsKey, ctVal] of Object.entries(nextCt)) {
            if (ctVal && ctVal.staffId === staffId) {
              nextCt[clsKey] = {
                ...ctVal,
                name: nextName || ctVal.name,
                nameBn: nextNameBn || ctVal.nameBn || '',
                phone: nextNorm || ctVal.phone || '',
              };
              ctUpdated = true;
            }
          }
          if (ctUpdated) {
            setSettings((prev) => {
              const updated = { ...prev, classTeachers: nextCt };
              void persistSchoolSettingsLocally(updated);
              return updated;
            });
          }
        }
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state & storage already updated
        }
        pushToast('success', 'Profile & Photo Saved Successfully!');
        return;
      }
      if (!existing) return;
      const code = safePatch.phoneCode ?? existing.phoneCode ?? '+880';
      const num = safePatch.phoneNumber ?? existing.phoneNumber ?? '';
      const norm = num ? normalizePhone(code, num) : existing.normalizedPhone;
      if (norm && !isSamePhoneNumber(norm, existing.normalizedPhone)) {
        const linkedStaffUserPre = findLinkedUserForStaff(existing, users);
        const staffExcludeIds = [
          staffId,
          ...(linkedStaffUserPre ? [linkedStaffUserPre.uid, linkedStaffUserPre.id] : []),
        ];
        await checkDuplicatePhone(norm, staffExcludeIds);
        await releasePhoneLock(existing.normalizedPhone, staffExcludeIds);
        await registerPhoneLock(norm, 'staff', staffId);
      }
      const subjects = (safePatch.subjects ?? existing.subjects ?? []).slice(0, 20);
      const assignedClasses = (safePatch.assignedClasses ?? existing.assignedClasses ?? []).slice(0, 15);
      const assignedClassSubjects = (
        safePatch.assignedClassSubjects ??
        existing.assignedClassSubjects ??
        []
      ).slice(0, 40);
      const nextAvatarUrl = (safePatch.avatarUrl ?? existing.avatarUrl ?? '').slice(0, 350000);
      const nextSignatureUrl = (safePatch.signatureDataUrl ?? existing.signatureDataUrl ?? '').slice(0, 180000);
      const htSalaryFields: Record<string, unknown> = {};
      if (isHtEditor) {
        if ('monthlySalary' in safePatch) {
          htSalaryFields.monthlySalary = Math.max(
            0,
            Math.min(10000000, Math.round(Number(safePatch.monthlySalary ?? 0) || 0))
          );
        }
        if ('salaryStartMonth' in safePatch) {
          htSalaryFields.salaryStartMonth = isValidYYYYMM(safePatch.salaryStartMonth)
            ? safePatch.salaryStartMonth!.trim()
            : '';
        }
      }
      if (isArchiveEditor) {
        if ('resignationDate' in safePatch) {
          htSalaryFields.resignationDate = isValidISODate(safePatch.resignationDate)
            ? safePatch.resignationDate!.trim()
            : '';
        }
        if ('resignationReason' in safePatch) {
          htSalaryFields.resignationReason = (safePatch.resignationReason || '').trim().slice(0, 240);
        }
      }
      try {
        await updateDoc(doc(db, 'staff', staffId), {
          fullName: (safePatch.fullName ?? existing.fullName).slice(0, 120),
          fullNameBn: (safePatch.fullNameBn ?? existing.fullNameBn ?? '').slice(0, 120),
          fatherName: (safePatch.fatherName ?? existing.fatherName ?? '').slice(0, 120),
          fatherNameBn: (safePatch.fatherNameBn ?? existing.fatherNameBn ?? '').slice(0, 120),
          motherName: (safePatch.motherName ?? existing.motherName ?? '').slice(0, 120),
          motherNameBn: (safePatch.motherNameBn ?? existing.motherNameBn ?? '').slice(0, 160),
          guardianName: (safePatch.guardianName ?? existing.guardianName ?? '').slice(0, 120),
          guardianNameBn: (safePatch.guardianNameBn ?? existing.guardianNameBn ?? '').slice(0, 160),
          guardianType: safePatch.guardianType ?? existing.guardianType ?? '',
          guardianRelation: (safePatch.guardianRelation ?? existing.guardianRelation ?? '').slice(0, 60),
          roleType: safePatch.roleType ?? existing.roleType,
          designation: '',
          qualification: (safePatch.qualification ?? existing.qualification ?? '').slice(0, 160),
          nidNumber: (safePatch.nidNumber ?? existing.nidNumber ?? '').trim().slice(0, 40),
          bloodGroup: (safePatch.bloodGroup ?? existing.bloodGroup ?? '').trim().slice(0, 10),
          subjects,
          assignedClasses,
          assignedClassSubjects,
          bio: (safePatch.bio ?? existing.bio ?? '').slice(0, 500),
          avatarUrl: nextAvatarUrl,
          signatureDataUrl: nextSignatureUrl,
          address: (safePatch.address ?? existing.address ?? '').slice(0, 240),
          ...(safePatch.presentAddress !== undefined ? { presentAddress: safePatch.presentAddress } : {}),
          ...(safePatch.permanentAddress !== undefined ? { permanentAddress: safePatch.permanentAddress } : {}),
          sameAsPresentAddress: Boolean(safePatch.sameAsPresentAddress ?? existing.sameAsPresentAddress ?? false),
          identityDocType: safePatch.identityDocType ?? existing.identityDocType ?? 'nid',
          ...(safePatch.identityDoc !== undefined ? { identityDoc: safePatch.identityDoc } : {}),
          ...(safePatch.nidDocuments !== undefined ? { nidDocuments: safePatch.nidDocuments } : {}),
          ...(safePatch.academicCertificates !== undefined ? { academicCertificates: safePatch.academicCertificates } : {}),
          ...(safePatch.trainingCertificates !== undefined ? { trainingCertificates: safePatch.trainingCertificates } : {}),
          phoneCode: code.slice(0, 10),
          phoneNumber: num.slice(0, 24),
          normalizedPhone: norm,
          email: (safePatch.email ?? existing.email ?? '').slice(0, 160),
          joiningDate: (safePatch.joiningDate ?? existing.joiningDate ?? '').slice(0, 24),
          ...htSalaryFields,
          status: safePatch.status ?? existing.status,
          qrCodeValue: `CCS|STAFF|${staffId}|${(safePatch.fullName ?? existing.fullName)}|${(safePatch.roleType ?? existing.roleType)}`.slice(0, 120),
          updatedAt: serverTimestamp(),
        });
        // Mirror edits strictly to this staff member's 1:1 linked user account (NEVER via ownerId)
        const linkedStaffUser = findLinkedUserForStaff(existing, users);
        if (linkedStaffUser) {
          try {
            await updateDoc(doc(db, 'users', linkedStaffUser.uid || linkedStaffUser.id), {
              fullName: (patch.fullName ?? existing.fullName).slice(0, 120),
              fullNameBn: (patch.fullNameBn ?? existing.fullNameBn ?? '').slice(0, 160),
              fatherName: (patch.fatherName ?? existing.fatherName ?? '').slice(0, 120),
              fatherNameBn: (patch.fatherNameBn ?? existing.fatherNameBn ?? '').slice(0, 160),
              motherName: (patch.motherName ?? existing.motherName ?? '').slice(0, 120),
              motherNameBn: (patch.motherNameBn ?? existing.motherNameBn ?? '').slice(0, 160),
              designation: '',
              qualification: (patch.qualification ?? existing.qualification ?? '').slice(0, 160),
              nidNumber: (patch.nidNumber ?? existing.nidNumber ?? '').trim().slice(0, 40),
              joiningDate: (patch.joiningDate ?? existing.joiningDate ?? '').trim().slice(0, 24),
              bloodGroup: (patch.bloodGroup ?? existing.bloodGroup ?? '').trim().slice(0, 10),
              subjects,
              assignedClasses,
              assignedClassSubjects,
              bio: (patch.bio ?? existing.bio ?? '').slice(0, 500),
              avatarUrl: nextAvatarUrl,
              signatureDataUrl: nextSignatureUrl,
              address: (patch.address ?? existing.address ?? '').slice(0, 320),
              ...(safePatch.presentAddress !== undefined ? { presentAddress: safePatch.presentAddress } : {}),
              ...(safePatch.permanentAddress !== undefined ? { permanentAddress: safePatch.permanentAddress } : {}),
              sameAsPresentAddress: Boolean(safePatch.sameAsPresentAddress ?? existing.sameAsPresentAddress ?? false),
              phoneCode: code.slice(0, 10),
              phoneNumber: num.slice(0, 24),
              normalizedPhone: norm,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-fatal mirror
          }
        }
        // Keep any Class Teacher assignments referencing this staffId synced with updated real name/phone
        if (
          settings.classTeachers &&
          ('fullName' in safePatch || 'fullNameBn' in safePatch || 'phoneNumber' in safePatch || 'phoneCode' in safePatch)
        ) {
          const nextName = (safePatch.fullName ?? existing.fullName).slice(0, 120);
          const nextNameBn = (safePatch.fullNameBn ?? existing.fullNameBn ?? '').slice(0, 120);
          const nextCt = { ...settings.classTeachers };
          let ctUpdated = false;
          for (const [clsKey, ctVal] of Object.entries(nextCt)) {
            if (ctVal && ctVal.staffId === staffId) {
              nextCt[clsKey] = {
                ...ctVal,
                name: nextName || ctVal.name,
                nameBn: nextNameBn || ctVal.nameBn || '',
                phone: norm || ctVal.phone || '',
              };
              ctUpdated = true;
            }
          }
          if (ctUpdated) {
            try {
              await setDoc(
                doc(db, 'settings', 'main'),
                { classTeachers: nextCt, updatedAt: serverTimestamp() },
                { merge: true }
              );
            } catch {
              // Non-fatal mirror
            }
          }
        }
        pushToast('success', 'Profile & Photo Saved Successfully!');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `staff/${staffId}`);
      }
    },
    [
      actualRole,
      checkDuplicatePhone,
      isMobileMode,
      pushToast,
      refreshServerState,
      registerPhoneLock,
      releasePhoneLock,
      settings.classTeachers,
      staff,
      users,
    ]
  );

  const deleteStaff = useCallback(
    async (member: StaffMember) => {
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error(
          'Only Headteacher Md. Sohel Rana or Admin is authorized to permanently delete teacher/staff accounts.'
        );
      }
      const memberNorm =
        member.normalizedPhone || normalizePhone(member.phoneCode || '+880', member.phoneNumber || '');
      const linkedUsers = users.filter(
        (u) =>
          u.role !== 'student' &&
          !u.isProtected &&
          u.uid !== 'core_admin_main' &&
          u.uid !== authUser?.uid &&
          ((memberNorm && isSamePhoneNumber(u.normalizedPhone, memberNorm)) ||
            u.uid === `usr_stf_${member.id}` ||
            member.id === `stf_usr_${u.uid}`)
      );
      const removedIds = Array.from(
        new Set([member.id, `usr_stf_${member.id}`, ...linkedUsers.map((u) => u.uid || u.id)].filter(Boolean))
      );

      await recordDeletedAccountIdsLocally(removedIds);
      const nextStaff = staff.filter((s) => s.id !== member.id);
      const uidSet = new Set(linkedUsers.map((u) => u.uid));
      const nextUsers =
        linkedUsers.length > 0
          ? users.filter((u) => !uidSet.has(u.uid) && !uidSet.has(u.id))
          : users;
      const nextPhoneRegistry = phoneRegistry.filter(
        (r) =>
          !(memberNorm && isSamePhoneNumber(r.normalizedPhone, memberNorm)) &&
          !removedIds.includes(r.entityId)
      );

      if (isMobileMode) {
        await runSchoolActionApi('deleteStaff', { staffId: member.id });
        await clearPasswordChangeLocally(memberNorm, linkedUsers[0]?.uid);
        setStaff(nextStaff);
        if (linkedUsers.length > 0) setUsers(nextUsers);
        setPhoneRegistry(nextPhoneRegistry);
        await pushAccountDeletionImmediately({
          nextUsers,
          nextStaff,
          nextPhoneRegistry,
          deletedIds: removedIds,
        });
        await refreshServerState();
        pushToast('info', `${member.fullName} permanently deleted`);
        return;
      }
      const allMatchingUsers = users.filter(
        (u) =>
          u.role !== 'student' &&
          ((memberNorm && isSamePhoneNumber(u.normalizedPhone, memberNorm)) ||
            u.uid === `usr_stf_${member.id}` ||
            member.id === `stf_usr_${u.uid}`)
      );
      if (allMatchingUsers.some((u) => u.isProtected || u.uid === 'core_admin_main')) {
        throw new Error('Core Admin account cannot be deleted.');
      }
      const approvedHeadteachersCount = users.filter(
        (u) => u.role === 'headteacher' && u.status === 'approved'
      ).length;
      if (
        (member.roleType === 'headteacher' ||
          allMatchingUsers.some((u) => u.role === 'headteacher' && u.status === 'approved')) &&
        approvedHeadteachersCount <= 1
      ) {
        throw new Error(
          'Cannot delete the active Headteacher profile. Transfer the Headteacher role to another approved teacher first.'
        );
      }
      try {
        await deleteDoc(doc(db, 'staff', member.id));
        for (const lu of linkedUsers) {
          try {
            await deleteDoc(doc(db, 'users', lu.id));
          } catch {
            // Non-fatal linked login cleanup
          }
        }
        await releasePhoneLock(memberNorm, removedIds);
        await clearPasswordChangeLocally(memberNorm, linkedUsers[0]?.uid);
        setStaff(nextStaff);
        if (linkedUsers.length > 0) setUsers(nextUsers);
        setPhoneRegistry(nextPhoneRegistry);
        await pushAccountDeletionImmediately({
          nextUsers,
          nextStaff,
          nextPhoneRegistry,
          deletedIds: removedIds,
        });
        pushToast('info', `${member.fullName} permanently deleted`);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `staff/${member.id}`);
      }
    },
    [
      actualRole,
      authUser?.uid,
      isMobileMode,
      phoneRegistry,
      pushAccountDeletionImmediately,
      pushToast,
      refreshServerState,
      releasePhoneLock,
      staff,
      users,
    ]
  );

  const archiveStaffToStore = useCallback(
    async (member: StaffMember, reason = '') => {
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error('Only Headteacher or Admin can delete teacher or staff accounts.');
      }
      const memberNorm = member.normalizedPhone || normalizePhone(member.phoneCode || '+880', member.phoneNumber || '');
      const matchingUsers = users.filter(
        (u) =>
          u.role !== 'student' &&
          ((memberNorm && isSamePhoneNumber(u.normalizedPhone, memberNorm)) ||
            u.uid === `usr_stf_${member.id}` ||
            member.id === `stf_usr_${u.uid}`)
      );
      if (matchingUsers.some((u) => u.isProtected || u.uid === 'core_admin_main')) {
        throw new Error('Core Admin account cannot be archived or deleted.');
      }
      const activeHeadteachersCount = staff.filter(
        (m) => m.roleType === 'headteacher' && m.status !== 'inactive'
      ).length;
      if (member.roleType === 'headteacher' && activeHeadteachersCount <= 1) {
        throw new Error(
          'Cannot archive the active Headteacher profile. Transfer the Headteacher role first.'
        );
      }
      const cleanNote = reason.trim();
      const resignationReason = cleanNote ? `[DELETED] ${cleanNote}` : '[DELETED]';
      await updateStaff(member.id, {
        status: 'inactive',
        resignationDate: getTodayISO(),
        resignationReason,
      });
      pushToast('info', `"${member.fullName}" moved to Settings → Store Account.`);
    },
    [actualRole, pushToast, staff, updateStaff, users]
  );

  const restoreStaffFromStore = useCallback(
    async (member: StaffMember) => {
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error('Only Headteacher or Admin can restore archived teacher or staff accounts.');
      }
      await updateStaff(member.id, {
        status: 'active',
        resignationDate: '',
        resignationReason: '',
      });
      pushToast('success', `"${member.fullName}" restored to active Teachers & Staff list.`);
    },
    [actualRole, pushToast, updateStaff]
  );

  const triggerThreeDayLateAlarmFirestore = useCallback(
    async (
      targetType: 'student' | 'staff',
      targetId: string,
      targetName: string,
      date: string,
      inTime: string,
      className?: string
    ) => {
      if (!authUser) return;
      const streak = detectThreeDayConsecutiveLate(attendance, targetType, targetId, date, inTime);
      if (!streak.triggered) return;
      if (notifications.some((n) => n.relatedEntityId === streak.streakKey)) return;

      let targetPhone = '';
      let personTargetUid = targetId;
      let assignedClassTeacherUid = '';

      if (targetType === 'student') {
        const stu = students.find((s) => s.id === targetId);
        targetPhone = (stu?.normalizedPhone || stu?.phoneNumber || '').trim();
        const stuUser = users.find(
          (u) =>
            (targetPhone && isSamePhoneNumber(u.normalizedPhone, targetPhone)) ||
            (u.role === 'student' &&
              u.studentClass?.toLowerCase() === (className || stu?.className || '').toLowerCase() &&
              u.studentRoll === stu?.rollNumber)
        );
        if (stuUser) personTargetUid = stuUser.uid;
        const ct = resolveAssignedClassTeacher(settings, className || stu?.className, staff, users);
        if (ct?.userId) assignedClassTeacherUid = ct.userId;
      } else {
        const stf = staff.find((s) => s.id === targetId);
        const usr =
          (stf ? findLinkedUserForStaff(stf, users) : null) ||
          users.find((u) => u.uid === targetId) ||
          null;
        targetPhone = (stf?.normalizedPhone || usr?.normalizedPhone || '').trim();
        if (usr) personTargetUid = usr.uid;
      }

      const personCopy = buildConsecutiveLatePersonNotice({
        headteacherName: settings.headteacherName || 'Md. Sohel Rana',
        headteacherNameBn: settings.headteacherNameBn || 'মোঃ সোহেল রানা',
        lateDates: streak.streakDates,
      });
      const mgmtCopy = buildConsecutiveLateManagementNotice({
        headteacherName: settings.headteacherName || 'Md. Sohel Rana',
        headteacherNameBn: settings.headteacherNameBn || 'মোঃ সোহেল রানা',
        targetType,
        targetName,
        className,
        lateDates: streak.streakDates,
      });

      const personNotifId = generateSafeId('notif');
      const mgmtNotifId = generateSafeId('notif');

      try {
        await setDoc(doc(db, 'notifications', personNotifId), {
          title: personCopy.title.slice(0, 180),
          message: personCopy.message.slice(0, 700),
          category: 'attendance',
          targetUid: personTargetUid.slice(0, 128),
          relatedEntityType: 'attendance',
          relatedEntityId: streak.streakKey.slice(0, 128),
          alarmType: 'consecutive_late_person',
          senderName: personCopy.senderName.slice(0, 140),
          senderNameBn: personCopy.senderNameBn.slice(0, 140),
          lateTargetType: targetType,
          lateTargetId: targetId.slice(0, 128),
          lateTargetName: targetName.slice(0, 120),
          ...(className ? { lateTargetClass: className.slice(0, 40) } : {}),
          ...(targetPhone ? { lateTargetPhone: targetPhone.slice(0, 30) } : {}),
          lateDates: streak.streakDates.slice(0, 5),
          requiresReasonReply: true,
          isRead: false,
          createdBy: authUser.uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
        });

        await setDoc(doc(db, 'notifications', mgmtNotifId), {
          title: mgmtCopy.title.slice(0, 180),
          message: mgmtCopy.message.slice(0, 700),
          category: 'attendance',
          targetUid: 'late_managers',
          relatedEntityType: 'attendance',
          relatedEntityId: `${streak.streakKey}_mgmt`.slice(0, 128),
          alarmType: 'consecutive_late_management',
          senderName: mgmtCopy.senderName.slice(0, 140),
          senderNameBn: mgmtCopy.senderNameBn.slice(0, 140),
          lateTargetType: targetType,
          lateTargetId: targetId.slice(0, 128),
          lateTargetName: targetName.slice(0, 120),
          ...(className ? { lateTargetClass: className.slice(0, 40) } : {}),
          ...(targetPhone ? { lateTargetPhone: targetPhone.slice(0, 30) } : {}),
          lateDates: streak.streakDates.slice(0, 5),
          ...(assignedClassTeacherUid ? { assignedClassTeacherUid } : {}),
          linkedPersonNotifId: personNotifId,
          isRead: false,
          createdBy: authUser.uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking automatic alarm
      }
    },
    [attendance, authUser, notifications, settings, staff, students, users]
  );

  const markStudentAttendance = useCallback(
    async (
      student: StudentRecord,
      date: string,
      status: AttendanceRecord['status'],
      geo?: { lat: number; lng: number; distanceMeters?: number; withinGeofence?: boolean }
    ) => {
      if (!authUser) return;
      let verifiedGeo: { lat: number; lng: number; distanceMeters: number; withinGeofence: boolean } | null = null;
      if (status === 'present' || status === 'late') {
        const geoEval = evaluateCampusGeofence(
          geo?.lat,
          geo?.lng,
          settings.schoolLat,
          settings.schoolLng,
          settings.geofenceRadiusMeters
        );
        if (!geoEval.validCoordinates || !geoEval.withinGeofence) {
          throw new Error(geoEval.messageEn);
        }
        verifiedGeo = {
          lat: Number(geo!.lat),
          lng: Number(geo!.lng),
          distanceMeters: geoEval.distanceMeters,
          withinGeofence: true,
        };
      }
      const nowTime = getCurrentHHMM();
      const notifyStudentAttendance = (recordedTime: string) => {
        // Never send push or in-app bell notifications when marked Absent (keep only in Attendance Reports & Absence Call List)
        if (status === 'absent') return;
        const contacts = resolveStudentTargetContacts(student);
        const statusLabel =
          status === 'present'
            ? 'On Time'
            : status === 'late'
              ? 'Late'
              : 'On Leave';
        triggerNotification({
          title: `Attendance Recorded: ${student.fullName}`,
          message:
            status === 'present' || status === 'late'
              ? `Attendance Recorded: ${student.fullName} checked in at ${recordedTime} (${statusLabel}).`
              : `Attendance Recorded: ${student.fullName} marked ${statusLabel} on ${formatDateDMY(date, 'en')}.`,
          type: 'attendance',
          targetUserIds: contacts.targetUserIds,
          targetPhones: contacts.targetPhones,
          actionTab: 'attendance',
          referenceId: `${date}_${student.id}`,
          relatedEntityType: 'attendance',
        });
      };

      if (isMobileMode) {
        await runSchoolActionApi('markStudentAttendance', {
          date,
          targetId: student.id,
          targetName: student.fullName.slice(0, 120),
          className: student.className.slice(0, 40),
          rollNumber: student.rollNumber.slice(0, 30),
          status,
          inTime: nowTime,
          ...(verifiedGeo || {}),
        });
        await refreshServerState();
        notifyStudentAttendance(nowTime);
        return;
      }
      const existing = attendance.find(
        (a) => a.date === date && a.targetType === 'student' && a.targetId === student.id
      );
      if (existing) {
        try {
          const effectiveTime =
            status === 'present' || status === 'late' ? existing.inTime || nowTime : existing.inTime || '';
          await updateDoc(doc(db, 'attendance', existing.id), {
            status,
            ...(status === 'present' || status === 'late'
              ? { inTime: effectiveTime, isAutoAbsent: false, ...(verifiedGeo || {}) }
              : status === 'leave'
                ? { isAutoAbsent: false }
                : {}),
            updatedAt: serverTimestamp(),
          });
          notifyStudentAttendance(effectiveTime || nowTime);
          if (status === 'late') {
            void triggerThreeDayLateAlarmFirestore(
              'student',
              student.id,
              student.fullName,
              date,
              effectiveTime || nowTime,
              student.className
            );
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `attendance/${existing.id}`);
        }
        return;
      }
      const id = buildAttendanceDocId(date, student.id);
      try {
        await setDoc(doc(db, 'attendance', id), {
          date,
          targetType: 'student',
          targetId: student.id,
          targetName: student.fullName.slice(0, 120),
          className: student.className.slice(0, 40),
          rollNumber: student.rollNumber.slice(0, 30),
          status,
          inTime: status === 'present' || status === 'late' ? nowTime : '',
          ...(verifiedGeo || {}),
          isAutoAbsent: false,
          markedBy: authUser.uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        notifyStudentAttendance(nowTime);
        if (status === 'late') {
          void triggerThreeDayLateAlarmFirestore(
            'student',
            student.id,
            student.fullName,
            date,
            nowTime,
            student.className
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `attendance/${id}`);
      }
    },
    [
      attendance,
      authUser,
      isMobileMode,
      refreshServerState,
      resolveStudentTargetContacts,
      settings.geofenceRadiusMeters,
      settings.schoolLat,
      settings.schoolLng,
      triggerNotification,
      triggerThreeDayLateAlarmFirestore,
    ]
  );

  const markStaffCheckIn = useCallback(
    async (
      memberId: string,
      memberName: string,
      roleType: string,
      lat: number,
      lng: number,
      _distanceMeters: number,
      _withinGeofence: boolean
    ) => {
      if (!authUser) return;
      const geoEval = evaluateCampusGeofence(
        lat,
        lng,
        settings.schoolLat,
        settings.schoolLng,
        settings.geofenceRadiusMeters
      );
      if (!geoEval.validCoordinates || !geoEval.withinGeofence) {
        throw new Error(geoEval.messageEn);
      }
      const verifiedDistance = geoEval.distanceMeters;
      const verifiedWithinGeofence = true;
      const date = getTodayISO();
      const inTime = getCurrentHHMM();
      const cutoffState = evaluateAttendanceCutoffState(settings, inTime);
      const nowMin = parseTimeToMinutes(inTime);
      const lateMin = parseTimeToMinutes(settings.lateThresholdTime || '08:30');
      const isPastCutoff = cutoffState.isPastCutoff;
      const isLate =
        !isPastCutoff &&
        nowMin !== null &&
        lateMin !== null &&
        nowMin > lateMin;
      const computedStatus: AttendanceRecord['status'] = isPastCutoff
        ? 'absent'
        : isLate
          ? 'late'
          : 'present';

      const notifyStaffAttendanceAlert = () => {
        // Only alert for Late arrivals; never send bell notifications when marked Absent (past cutoff)
        if (isLate && !isPastCutoff) {
          triggerNotification({
            title: `Attendance Alert: ${memberName} marked Late`,
            message: `Attendance Alert: ${memberName} checked in at ${formatTime12h(inTime)} and was marked Late.`,
            type: 'attendance',
            targetRoles: ['headteacher', 'admin'],
            actionTab: 'attendance',
            referenceId: buildAttendanceDocId(date, memberId),
            relatedEntityType: 'attendance',
          });
        }
      };

      if (isMobileMode) {
        await runSchoolActionApi('markStaffCheckIn', {
          date,
          targetId: memberId,
          targetName: memberName.slice(0, 120),
          roleType: roleType.slice(0, 40),
          status: computedStatus,
          inTime,
          lat,
          lng,
          distanceMeters: verifiedDistance,
          withinGeofence: verifiedWithinGeofence,
        });
        await refreshServerState();
        notifyStaffAttendanceAlert();
        pushToast('success', `Checked in at ${formatTime12h(inTime)} · Inside Campus (${verifiedDistance}m)`);
        return;
      }
      const existing = attendance.find(
        (a) => a.date === date && a.targetType === 'staff' && a.targetId === memberId
      );
      if (existing) {
        try {
          await updateDoc(doc(db, 'attendance', existing.id), {
            status: computedStatus,
            inTime,
            isAutoAbsent: false,
            lat,
            lng,
            distanceMeters: verifiedDistance,
            withinGeofence: verifiedWithinGeofence,
            updatedAt: serverTimestamp(),
          });
          pushToast('success', `Checked in at ${formatTime12h(inTime)} · Inside Campus (${verifiedDistance}m)`);
          notifyStaffAttendanceAlert();
          if (isLate) {
            void triggerThreeDayLateAlarmFirestore('staff', memberId, memberName, date, inTime);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `attendance/${existing.id}`);
        }
        return;
      }
      const id = buildAttendanceDocId(date, memberId);
      try {
        await setDoc(doc(db, 'attendance', id), {
          date,
          targetType: 'staff',
          targetId: memberId,
          targetName: memberName.slice(0, 120),
          roleType: roleType.slice(0, 40),
          status: computedStatus,
          inTime,
          outTime: '',
          workMinutes: 0,
          overtimeMinutes: 0,
          lat,
          lng,
          distanceMeters: verifiedDistance,
          withinGeofence: verifiedWithinGeofence,
          isAutoAbsent: false,
          markedBy: authUser.uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast('success', `Checked in at ${formatTime12h(inTime)} · Inside Campus (${verifiedDistance}m)`);
        notifyStaffAttendanceAlert();
        if (isLate) {
          void triggerThreeDayLateAlarmFirestore('staff', memberId, memberName, date, inTime);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `attendance/${id}`);
      }
    },
    [
      attendance,
      authUser,
      isMobileMode,
      pushToast,
      refreshServerState,
      settings,
      triggerNotification,
      triggerThreeDayLateAlarmFirestore,
    ]
  );

  const markStaffCheckOut = useCallback(
    async (
      record: AttendanceRecord,
      lat?: number,
      lng?: number,
      distanceMeters?: number,
      withinGeofence?: boolean
    ) => {
      const outTime = getCurrentHHMM();
      const { workMinutes } = calculateWorkAndOvertime(
        record.inTime || settings.attendanceStartTime || '08:00',
        outTime
      );
      if (isMobileMode) {
        await runSchoolActionApi('markStaffCheckOut', {
          recordId: record.id,
          outTime,
          workMinutes,
          overtimeMinutes: 0,
          lat,
          lng,
          distanceMeters,
          withinGeofence,
        });
        await refreshServerState();
        pushToast('success', `Out-Time recorded (${outTime})`);
        return;
      }
      const updatePayload: Record<string, unknown> = {
        outTime,
        workMinutes,
        overtimeMinutes: 0,
        updatedAt: serverTimestamp(),
      };
      if (lat !== undefined) updatePayload.lat = lat;
      if (lng !== undefined) updatePayload.lng = lng;
      if (distanceMeters !== undefined) updatePayload.distanceMeters = distanceMeters;
      if (withinGeofence !== undefined) updatePayload.withinGeofence = withinGeofence;
      try {
        await updateDoc(doc(db, 'attendance', record.id), updatePayload);
        pushToast('success', `Out-Time recorded (${outTime})`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `attendance/${record.id}`);
      }
    },
    [isMobileMode, pushToast, refreshServerState, settings.attendanceStartTime]
  );

  const markBypassPresent: SchoolContextValue['markBypassPresent'] = useCallback(
    async (input) => {
      if (!authUser) return;
      if (effectiveRole !== 'headteacher' && effectiveRole !== 'admin') {
        throw new Error('Only Admin or Headteacher can mark Bypass Present.');
      }
      const cleanReason = input.bypassReason.trim().slice(0, 300);
      if (cleanReason.length < 2) {
        throw new Error('A mandatory reason is required to mark Bypass Present.');
      }
      const inTime = getCurrentHHMM();
      const markerName = (currentProfile?.fullName || authUser.displayName || 'School Admin').slice(0, 120);
      if (isMobileMode) {
        await runSchoolActionApi('markBypassPresent', {
          targetType: input.targetType,
          targetId: input.targetId,
          targetName: input.targetName.slice(0, 120),
          date: input.date,
          inTime,
          bypassReason: cleanReason,
          className: input.className || '',
          rollNumber: input.rollNumber || '',
          roleType: input.roleType || 'teacher',
        });
        await refreshServerState();
        pushToast('success', `Bypass Present saved for ${input.targetName}`);
        return;
      }
      const existing = attendance.find(
        (a) =>
          a.date === input.date &&
          a.targetType === input.targetType &&
          a.targetId === input.targetId
      );
      if (existing) {
        try {
          await updateDoc(doc(db, 'attendance', existing.id), {
            status: 'present',
            inTime: existing.inTime || inTime,
            isAutoAbsent: false,
            isBypassPresent: true,
            bypassReason: cleanReason,
            bypassMarkedByName: markerName,
            markedBy: authUser.uid,
            updatedAt: serverTimestamp(),
          });
          pushToast('success', `Bypass Present saved for ${input.targetName}`);
          void pushNotificationDoc(
            'Bypass Present Recorded',
            `${input.targetName} was marked Bypass Present for ${input.date} by ${markerName}. Reason: ${cleanReason}`,
            'attendance',
            'all',
            'attendance',
            existing.id
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `attendance/${existing.id}`);
        }
        return;
      }
      const id = buildAttendanceDocId(input.date, input.targetId);
      try {
        await setDoc(doc(db, 'attendance', id), {
          date: input.date,
          targetType: input.targetType,
          targetId: input.targetId,
          targetName: input.targetName.slice(0, 120),
          ...(input.targetType === 'student'
            ? {
                className: (input.className || '').slice(0, 40),
                rollNumber: (input.rollNumber || '').slice(0, 30),
              }
            : {
                roleType: (input.roleType || 'teacher').slice(0, 40),
                outTime: '',
                workMinutes: 0,
                overtimeMinutes: 0,
                withinGeofence: true,
              }),
          status: 'present',
          inTime,
          isAutoAbsent: false,
          isBypassPresent: true,
          bypassReason: cleanReason,
          bypassMarkedByName: markerName,
          markedBy: authUser.uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast('success', `Bypass Present saved for ${input.targetName}`);
        void pushNotificationDoc(
          'Bypass Present Recorded',
          `${input.targetName} was marked Bypass Present for ${input.date} by ${markerName}. Reason: ${cleanReason}`,
          'attendance',
          'all',
          'attendance',
          id
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `attendance/${id}`);
      }
    },
    [
      attendance,
      authUser,
      currentProfile?.fullName,
      effectiveRole,
      isMobileMode,
      pushNotificationDoc,
      pushToast,
      refreshServerState,
    ]
  );

  const createNotice: SchoolContextValue['createNotice'] = useCallback(
    async (input) => {
      if (!authUser) return;
      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok?: boolean; id?: string; record?: NoticeRecord }>('createNotice', { ...input });
        if (res?.record) {
          setNotices((prev) => [res.record!, ...prev.filter((n) => n.id !== res.record!.id)]);
        }
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        triggerNotification({
          title: `New Notice: ${input.title.trim().slice(0, 100)}`,
          message: input.body.trim().slice(0, 220),
          type: 'notice',
          targetRoles: ALL_SCHOOL_ROLES,
          actionTab: 'notices',
          referenceId: res?.id || res?.record?.id,
          relatedEntityType: 'notice',
        });
        pushToast('success', 'Saved successfully! Notice published to Notice Board.');
        return;
      }
      const id = generateSafeId('notice');
      try {
        await setDoc(doc(db, 'notices', id), {
          title: input.title.trim().slice(0, 200),
          body: input.body.trim().slice(0, 4000),
          category: input.category.trim().slice(0, 40) || 'General',
          attachmentLabel: (input.attachmentLabel || '').trim().slice(0, 160),
          priority: input.priority,
          status: 'published',
          authorName: (currentProfile?.fullName || authUser.displayName || 'School Admin').slice(0, 120),
          authorRole: actualRole,
          authorId: authUser.uid,
          isPinned: Boolean(input.isPinned),
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast('success', 'Notice published to Notice Board');
        triggerNotification({
          title: `New Notice: ${input.title.trim().slice(0, 100)}`,
          message: input.body.trim().slice(0, 220),
          type: 'notice',
          targetRoles: ALL_SCHOOL_ROLES,
          actionTab: 'notices',
          referenceId: id,
          relatedEntityType: 'notice',
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `notices/${id}`);
      }
    },
    [actualRole, authUser, currentProfile?.fullName, isMobileMode, pushToast, refreshServerState, triggerNotification]
  );

  const toggleArchiveNotice = useCallback(
    async (notice: NoticeRecord) => {
      const nextStatus = notice.status === 'published' ? 'archived' : 'published';
      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok?: boolean; record?: NoticeRecord }>(
          'toggleArchiveNotice',
          { noticeId: notice.id }
        );
        if (res?.record) {
          setNotices((prev) => prev.map((n) => (n.id === notice.id ? res.record! : n)));
        }
        await refreshServerState();
        pushToast('info', nextStatus === 'archived' ? 'Notice archived (preserved in Notice Board)' : 'Notice republished');
        return;
      }
      try {
        await updateDoc(doc(db, 'notices', notice.id), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        pushToast('info', nextStatus === 'archived' ? 'Notice archived (preserved in Notice Board)' : 'Notice republished');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `notices/${notice.id}`);
      }
    },
    [isMobileMode, pushToast, refreshServerState]
  );

  const updateNotice: SchoolContextValue['updateNotice'] = useCallback(
    async (noticeId, patch) => {
      if (!noticeId) return;
      const cleanPatch: Record<string, unknown> = {};
      if (typeof patch.title === 'string') cleanPatch.title = patch.title.trim().slice(0, 200);
      if (typeof patch.body === 'string') cleanPatch.body = patch.body.trim().slice(0, 4000);
      if (typeof patch.category === 'string') cleanPatch.category = patch.category.trim().slice(0, 40) || 'General';
      if (typeof patch.attachmentLabel === 'string') {
        cleanPatch.attachmentLabel = patch.attachmentLabel.trim().slice(0, 160);
      }
      if (patch.priority) cleanPatch.priority = patch.priority;
      if (typeof patch.isPinned === 'boolean') cleanPatch.isPinned = patch.isPinned;

      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok?: boolean; record?: NoticeRecord }>('updateNotice', {
          noticeId,
          ...cleanPatch,
        });
        if (res?.record) {
          setNotices((prev) => prev.map((n) => (n.id === noticeId ? res.record! : n)));
        }
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state already updated
        }
        pushToast('success', 'Notice updated successfully.');
        return;
      }
      try {
        await updateDoc(doc(db, 'notices', noticeId), {
          ...cleanPatch,
          updatedAt: serverTimestamp(),
        });
        pushToast('success', 'Notice updated successfully.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `notices/${noticeId}`);
      }
    },
    [isMobileMode, pushToast, refreshServerState]
  );

  const togglePinNotice = useCallback(
    async (notice: NoticeRecord) => {
      const nextPinned = !Boolean(notice.isPinned);
      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok?: boolean; record?: NoticeRecord }>(
          'togglePinNotice',
          { noticeId: notice.id }
        );
        if (res?.record) {
          setNotices((prev) => prev.map((n) => (n.id === notice.id ? res.record! : n)));
        }
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state already updated
        }
        pushToast('info', nextPinned ? 'Notice pinned to top.' : 'Notice unpinned from top.');
        return;
      }
      try {
        await updateDoc(doc(db, 'notices', notice.id), {
          isPinned: nextPinned,
          updatedAt: serverTimestamp(),
        });
        pushToast('info', nextPinned ? 'Notice pinned to top.' : 'Notice unpinned from top.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `notices/${notice.id}`);
      }
    },
    [isMobileMode, pushToast, refreshServerState]
  );

  const deleteNotice = useCallback(
    async (noticeId: string) => {
      if (isMobileMode) {
        await runSchoolActionApi('deleteNotice', { noticeId });
        await refreshServerState();
        pushToast('info', 'Notice removed');
        return;
      }
      try {
        await deleteDoc(doc(db, 'notices', noticeId));
        pushToast('info', 'Notice removed');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `notices/${noticeId}`);
      }
    },
    [isMobileMode, pushToast, refreshServerState]
  );

  const togglePostLike: SchoolContextValue['togglePostLike'] = useCallback(
    async (postType, postId) => {
      const actorUid = String(authUser?.uid || currentProfile?.uid || currentProfile?.id || '').trim();
      if (!actorUid || !postId) return;

      const targetItem =
        postType === 'notice'
          ? notices.find((n) => n.id === postId)
          : examRoutineSheets.find((s) => s.id === postId);
      if (!targetItem) return;

      const prevLikedBy = Array.isArray(targetItem.likedBy)
        ? targetItem.likedBy.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        : [];
      const alreadyLiked = prevLikedBy.includes(actorUid);
      const nextLikedBy = alreadyLiked
        ? prevLikedBy.filter((u) => u !== actorUid)
        : Array.from(new Set([...prevLikedBy, actorUid])).slice(0, 500);
      const nextLikesCount = nextLikedBy.length;

      const applyLocalLikeState = (likedByList: string[], count: number) => {
        if (postType === 'notice') {
          setNotices((prev) =>
            prev.map((n) => (n.id === postId ? { ...n, likedBy: likedByList, likesCount: count } : n))
          );
        } else {
          setExamRoutineSheets((prev) =>
            prev.map((s) => (s.id === postId ? { ...s, likedBy: likedByList, likesCount: count } : s))
          );
        }
      };

      // Optimistic UI update (never modifies updatedAt so chronological feed order stays intact)
      applyLocalLikeState(nextLikedBy, nextLikesCount);

      if (isMobileMode) {
        try {
          const res = await runSchoolActionApi<{
            ok?: boolean;
            likedBy?: string[];
            likesCount?: number;
          }>('togglePostLike', { postType, postId });
          if (res?.ok && Array.isArray(res.likedBy)) {
            applyLocalLikeState(res.likedBy, res.likesCount ?? res.likedBy.length);
          }
          setGdrivePendingSync(true);
        } catch {
          applyLocalLikeState(prevLikedBy, prevLikedBy.length);
          pushToast('error', 'Could not update like right now.');
        }
        return;
      }

      const collectionName = postType === 'notice' ? 'notices' : 'examRoutineSheets';
      try {
        await updateDoc(doc(db, collectionName, postId), {
          likedBy: nextLikedBy,
          likesCount: nextLikesCount,
        });
      } catch (err) {
        applyLocalLikeState(prevLikedBy, prevLikedBy.length);
        handleFirestoreError(err, OperationType.UPDATE, `${collectionName}/${postId}`);
      }
    },
    [authUser?.uid, currentProfile?.id, currentProfile?.uid, examRoutineSheets, isMobileMode, notices, pushToast]
  );

  const submitAdmission: SchoolContextValue['submitAdmission'] = useCallback(
    async (input) => {
      if (!authUser) return;
      const norm = normalizePhone(input.phoneCode, input.phoneNumber);
      if (!norm || norm.length < 6) {
        throw new Error('Please enter a valid parents mobile number.');
      }
      const guardianNorm =
        input.guardianPhoneNumber && input.guardianPhoneNumber.trim()
          ? normalizePhone(input.guardianPhoneCode || '+880', input.guardianPhoneNumber)
          : '';
      const cleanFeeAmount =
        input.admissionFeeAmount !== undefined &&
        input.admissionFeeAmount !== null &&
        Number.isFinite(Number(input.admissionFeeAmount))
          ? Math.max(0, Math.min(1000000, Math.round(Number(input.admissionFeeAmount))))
          : undefined;
      const cleanFeeStatus: AdmissionRecord['admissionFeeStatus'] =
        input.admissionFeeStatus === 'paid' ||
        input.admissionFeeStatus === 'partial' ||
        input.admissionFeeStatus === 'unpaid'
          ? input.admissionFeeStatus
          : 'unpaid';
      const cleanFeePaid =
        cleanFeeStatus === 'paid'
          ? cleanFeeAmount ?? 0
          : cleanFeeStatus === 'partial'
            ? Math.max(
                0,
                Math.min(
                  cleanFeeAmount ?? 1000000,
                  Math.round(Number(input.admissionFeePaidAmount || 0))
                )
              )
            : 0;
      const isPlayClass = input.appliedClass.trim().toLowerCase() === 'play';
      const mismatches = Array.isArray(input.verificationMismatches)
        ? input.verificationMismatches.slice(0, 25)
        : [];
      const verificationStatus =
        input.verificationStatus || (mismatches.length > 0 ? 'mismatch' : 'unverified');
      const checkedAt = input.verificationCheckedAt || new Date().toISOString();
      const cleanAdmissionYear = extractEducationYear(
        input.admissionYear || settings.academicSession
      );
      if (isMobileMode) {
        const res = await runSchoolActionApi('submitAdmission', {
          ...input,
          admissionYear: cleanAdmissionYear,
          guardianNormalizedPhone: guardianNorm,
          previousSchool: isPlayClass ? '' : (input.previousSchool || '').trim(),
          previousClass: isPlayClass ? '' : (input.previousClass || '').trim(),
          previousRoll: isPlayClass ? '' : (input.previousRoll || '').trim(),
          ...(cleanFeeAmount !== undefined ? { admissionFeeAmount: cleanFeeAmount } : {}),
          admissionFeeStatus: cleanFeeStatus,
          admissionFeePaidAmount: cleanFeePaid,
          verificationStatus,
          verificationMismatches: mismatches,
          verificationSummary: input.verificationSummary || '',
          verificationCheckedAt: checkedAt,
        });
        const createdAdm = (res as { record?: AdmissionRecord } | undefined)?.record;
        if (createdAdm?.id) {
          setAdmissions((prev) => [createdAdm, ...prev.filter((a) => a.id !== createdAdm.id)]);
        }
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        const admRefId = createdAdm?.id;
        if (verificationStatus === 'mismatch' && mismatches.length > 0) {
          const fieldSummary = mismatches
            .slice(0, 4)
            .map((m) => m.labelEn)
            .join(', ');
          triggerNotification({
            title: `⚠️ Admission Document Mismatch: ${input.applicantName}`,
            message: `New Admission Application: ${input.applicantName} applied for Class ${input.appliedClass} (Session ${cleanAdmissionYear}, ${mismatches.length} document mismatch issue(s): ${fieldSummary}).`,
            type: 'admission',
            targetRoles: ['headteacher', 'admin'],
            actionTab: 'admission',
            referenceId: admRefId,
            relatedEntityType: 'admission',
          });
        } else {
          triggerNotification({
            title: `New Admission Application: ${input.applicantName}`,
            message: `New Admission Application: ${input.applicantName} applied for Class ${input.appliedClass} (Session ${cleanAdmissionYear}).`,
            type: 'admission',
            targetRoles: ['headteacher', 'admin'],
            actionTab: 'admission',
            referenceId: admRefId,
            relatedEntityType: 'admission',
          });
        }
        pushToast(
          verificationStatus === 'mismatch' ? 'info' : 'success',
          verificationStatus === 'mismatch'
            ? 'Admission submitted with document verification alert for Admin & Headteacher review'
            : 'Admission application submitted for Head Teacher approval'
        );
        return createdAdm;
      }
      await checkDuplicatePhone(norm, undefined, { allowStudentSiblingShare: true });
      const id = generateSafeId('adm');
      const nowIso = new Date().toISOString();
      const createdRecord: AdmissionRecord = {
        id,
        applicantName: input.applicantName.trim().slice(0, 120),
        applicantNameBn: (input.applicantNameBn || '').trim().slice(0, 120),
        fatherName: (input.fatherName || '').trim().slice(0, 120),
        fatherNameBn: (input.fatherNameBn || '').trim().slice(0, 120),
        motherName: (input.motherName || '').trim().slice(0, 120),
        motherNameBn: (input.motherNameBn || '').trim().slice(0, 120),
        birthCertificateNo: (input.birthCertificateNo || '').trim().slice(0, 40),
        fatherNidNo: (input.fatherNidNo || '').trim().slice(0, 40),
        motherNidNo: (input.motherNidNo || '').trim().slice(0, 40),
        ...(input.studentPhotoUrl ? { studentPhotoUrl: input.studentPhotoUrl } : {}),
        appliedClass: input.appliedClass.slice(0, 40),
        guardianName: (input.guardianName || input.fatherName || input.applicantName || '').trim().slice(0, 120),
        guardianNameBn: (input.guardianNameBn || '').trim().slice(0, 160),
        guardianType: input.guardianType || '',
        guardianRelation: (input.guardianRelation || '').trim().slice(0, 60),
        guardianPhoneCode: (input.guardianPhoneCode || '+880').slice(0, 10),
        guardianPhoneNumber: (input.guardianPhoneNumber || '').trim().slice(0, 24),
        guardianNormalizedPhone: guardianNorm,
        phoneCode: input.phoneCode.slice(0, 10),
        phoneNumber: input.phoneNumber.slice(0, 24),
        normalizedPhone: norm,
        previousSchool: isPlayClass ? '' : (input.previousSchool || '').trim().slice(0, 160),
        previousClass: isPlayClass ? '' : (input.previousClass || '').trim().slice(0, 40),
        previousRoll: isPlayClass ? '' : (input.previousRoll || '').trim().slice(0, 30),
        dateOfBirth: (input.dateOfBirth || '').slice(0, 24),
        gender: (input.gender || 'Male').slice(0, 20),
        address: (input.address || '').trim().slice(0, 240),
        ...(input.presentAddress ? { presentAddress: input.presentAddress } : {}),
        ...(input.permanentAddress ? { permanentAddress: input.permanentAddress } : {}),
        sameAsPresentAddress: Boolean(input.sameAsPresentAddress),
        identityDocType: input.identityDocType || 'birth_certificate',
        ...(input.identityDoc !== undefined ? { identityDoc: input.identityDoc } : {}),
        ...(input.fatherNidDoc !== undefined ? { fatherNidDoc: input.fatherNidDoc } : {}),
        ...(input.motherNidDoc !== undefined ? { motherNidDoc: input.motherNidDoc } : {}),
        ...(input.nidDocuments !== undefined ? { nidDocuments: input.nidDocuments } : {}),
        admissionType: 'new_admission',
        admissionYear: cleanAdmissionYear.slice(0, 16),
        ...(cleanFeeAmount !== undefined ? { admissionFeeAmount: cleanFeeAmount } : {}),
        admissionFeeStatus: cleanFeeStatus,
        admissionFeePaidAmount: cleanFeePaid,
        dafEnabled: Boolean(input.dafEnabled),
        ...(input.dafEnabled && input.customAdmissionFee !== undefined && input.customAdmissionFee !== null
          ? { customAdmissionFee: Math.max(0, Math.min(1000000, Math.round(Number(input.customAdmissionFee) || 0))) }
          : {}),
        dmfEnabled: Boolean(input.dmfEnabled),
        ...(input.dmfEnabled && input.customMonthlyFee !== undefined && input.customMonthlyFee !== null
          ? { customMonthlyFee: Math.max(0, Math.min(1000000, Math.round(Number(input.customMonthlyFee) || 0))) }
          : {}),
        verificationStatus,
        verificationMismatches: mismatches,
        ...(input.verificationSummary ? { verificationSummary: input.verificationSummary.slice(0, 500) } : {}),
        verificationCheckedAt: checkedAt,
        status: 'pending',
        submittedBy: authUser.uid,
        schoolId: SCHOOL_ID,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      try {
        await setDoc(doc(db, 'admissions', id), {
          ...createdRecord,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast(
          verificationStatus === 'mismatch' ? 'info' : 'success',
          verificationStatus === 'mismatch'
            ? 'Admission submitted with document verification alert for Admin & Headteacher review'
            : 'Admission application submitted for Head Teacher approval'
        );
        if (verificationStatus === 'mismatch' && mismatches.length > 0) {
          const fieldSummary = mismatches
            .slice(0, 4)
            .map((m) => m.labelEn)
            .join(', ');
          triggerNotification({
            title: `⚠️ Admission Document Mismatch: ${input.applicantName}`,
            message: `New Admission Application: ${input.applicantName} applied for Class ${input.appliedClass} (Session ${cleanAdmissionYear}, ${mismatches.length} mismatch/typing issue(s): ${fieldSummary}).`,
            type: 'admission',
            targetRoles: ['headteacher', 'admin'],
            actionTab: 'admission',
            referenceId: id,
            relatedEntityType: 'admission',
          });
        } else {
          triggerNotification({
            title: `New Admission Application: ${input.applicantName}`,
            message: `New Admission Application: ${input.applicantName} applied for Class ${input.appliedClass} (Session ${cleanAdmissionYear}).`,
            type: 'admission',
            targetRoles: ['headteacher', 'admin'],
            actionTab: 'admission',
            referenceId: id,
            relatedEntityType: 'admission',
          });
        }
        return createdRecord;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `admissions/${id}`);
      }
    },
    [authUser, checkDuplicatePhone, isMobileMode, pushToast, refreshServerState, registerPhoneLock, settings.academicSession, triggerNotification]
  );

  const updateAdmission: SchoolContextValue['updateAdmission'] = useCallback(
    async (admissionId, patch) => {
      if (!authUser) return;
      if (isMobileMode) {
        await runSchoolActionApi('updateAdmission', { admissionId, patch });
        await refreshServerState();
        pushToast(
          'success',
          patch.markResolved
            ? 'Admission fields corrected and red-marked errors resolved'
            : 'Admission application updated'
        );
        return;
      }
      const existing = admissions.find((a) => a.id === admissionId);
      const resolverName = (currentProfile?.fullName || authUser.displayName || 'School Admin').slice(0, 120);
      const nowIso = new Date().toISOString();
      const updatePayload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (patch.applicantName !== undefined && patch.applicantName.trim()) {
        updatePayload.applicantName = patch.applicantName.trim().slice(0, 120);
      }
      if (patch.applicantNameBn !== undefined) {
        updatePayload.applicantNameBn = patch.applicantNameBn.trim().slice(0, 160);
      }
      if (patch.fatherName !== undefined) {
        updatePayload.fatherName = patch.fatherName.trim().slice(0, 120);
      }
      if (patch.fatherNameBn !== undefined) {
        updatePayload.fatherNameBn = patch.fatherNameBn.trim().slice(0, 160);
      }
      if (patch.motherName !== undefined) {
        updatePayload.motherName = patch.motherName.trim().slice(0, 120);
      }
      if (patch.motherNameBn !== undefined) {
        updatePayload.motherNameBn = patch.motherNameBn.trim().slice(0, 160);
      }
      if (patch.birthCertificateNo !== undefined) {
        updatePayload.birthCertificateNo = patch.birthCertificateNo.trim().slice(0, 40);
      }
      if (patch.fatherNidNo !== undefined) {
        updatePayload.fatherNidNo = patch.fatherNidNo.trim().slice(0, 40);
      }
      if (patch.motherNidNo !== undefined) {
        updatePayload.motherNidNo = patch.motherNidNo.trim().slice(0, 40);
      }
      if (patch.guardianName !== undefined && patch.guardianName.trim()) {
        updatePayload.guardianName = patch.guardianName.trim().slice(0, 120);
      }
      if (patch.guardianNameBn !== undefined) {
        updatePayload.guardianNameBn = patch.guardianNameBn.trim().slice(0, 160);
      }
      if (patch.guardianType !== undefined) {
        updatePayload.guardianType = patch.guardianType;
      }
      if (patch.guardianRelation !== undefined) {
        updatePayload.guardianRelation = patch.guardianRelation.trim().slice(0, 60);
      }
      if (patch.guardianPhoneCode !== undefined) {
        updatePayload.guardianPhoneCode = patch.guardianPhoneCode.trim().slice(0, 10);
      }
      if (patch.guardianPhoneNumber !== undefined) {
        const gNum = patch.guardianPhoneNumber.trim().slice(0, 24);
        updatePayload.guardianPhoneNumber = gNum;
        updatePayload.guardianNormalizedPhone = gNum
          ? normalizePhone(patch.guardianPhoneCode || existing?.guardianPhoneCode || '+880', gNum)
          : '';
      }
      if (patch.appliedClass !== undefined) {
        updatePayload.appliedClass = patch.appliedClass.trim().slice(0, 40);
      }
      if (patch.admissionYear !== undefined) {
        const cleanYr = extractEducationYear(patch.admissionYear);
        if (cleanYr) {
          updatePayload.admissionYear = cleanYr.slice(0, 16);
        }
      }
      if (patch.dateOfBirth !== undefined) {
        updatePayload.dateOfBirth = patch.dateOfBirth.trim().slice(0, 24);
      }
      if (patch.gender !== undefined) {
        updatePayload.gender = patch.gender.trim().slice(0, 20);
      }
      if (patch.previousSchool !== undefined) {
        updatePayload.previousSchool = patch.previousSchool.trim().slice(0, 160);
      }
      if (patch.previousClass !== undefined) {
        updatePayload.previousClass = patch.previousClass.trim().slice(0, 40);
      }
      if (patch.previousRoll !== undefined) {
        updatePayload.previousRoll = patch.previousRoll.trim().slice(0, 30);
      }
      if (patch.admissionFeeAmount !== undefined && Number.isFinite(Number(patch.admissionFeeAmount))) {
        updatePayload.admissionFeeAmount = Math.max(0, Math.min(1000000, Math.round(Number(patch.admissionFeeAmount))));
      }
      if (patch.admissionFeeStatus !== undefined) {
        updatePayload.admissionFeeStatus = patch.admissionFeeStatus;
      }
      if (patch.admissionFeePaidAmount !== undefined && Number.isFinite(Number(patch.admissionFeePaidAmount))) {
        updatePayload.admissionFeePaidAmount = Math.max(0, Math.min(1000000, Math.round(Number(patch.admissionFeePaidAmount))));
      }
      if (patch.address !== undefined) {
        updatePayload.address = patch.address.trim().slice(0, 320);
      }
      if (patch.markResolved) {
        updatePayload.verificationStatus = 'verified';
        updatePayload.verificationMismatches = (existing?.verificationMismatches || []).map((m) => ({
          ...m,
          resolved: true,
        }));
        updatePayload.verificationResolvedAt = nowIso;
        updatePayload.verificationResolvedBy = resolverName;
        updatePayload.verificationSummary = `All flagged fields reviewed and resolved by ${resolverName}.`;
      }
      try {
        await updateDoc(doc(db, 'admissions', admissionId), updatePayload);
        pushToast(
          'success',
          patch.markResolved
            ? 'Admission fields corrected and red-marked errors resolved'
            : 'Admission application updated'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `admissions/${admissionId}`);
      }
    },
    [admissions, authUser, currentProfile?.fullName, isMobileMode, pushToast, refreshServerState]
  );

  const approveAdmission: SchoolContextValue['approveAdmission'] = useCallback(
    async (admission, options) => {
      if (!authUser) return;
      const unresolvedMismatches = (admission.verificationMismatches || []).filter((m) => !m.resolved);
      const hasUnresolved =
        admission.verificationStatus === 'mismatch' || unresolvedMismatches.length > 0;
      const cleanOverrideReason = (options?.overrideReason || '').trim().slice(0, 400);
      if (hasUnresolved && cleanOverrideReason.length < 3) {
        throw new Error(
          'Please resolve the red-marked verification errors first or provide a mandatory Override Reason.'
        );
      }

      const assignedSection = (options?.section || 'A').trim().slice(0, 20) || 'A';
      const assignedSession = extractEducationYear(
        options?.session || admission.admissionYear || settings.academicSession || '2026'
      ).slice(0, 32);
      const classStudents = students.filter(
        (s) =>
          s.status !== 'alumni' &&
          s.status !== 'left' &&
          s.className === admission.appliedClass &&
          getStudentSessionYear(s, settings.academicSession) === assignedSession
      );
      const assignedRoll =
        (options?.rollNumber || '').trim().slice(0, 30) || String(classStudents.length + 1);
      const duplicateAdmissionRoll = findDuplicateClassSessionRollStudent(students, {
        className: admission.appliedClass,
        session: assignedSession,
        rollNumber: assignedRoll,
        defaultSession: settings.academicSession,
      });
      if (duplicateAdmissionRoll) {
        throw new Error(
          formatDuplicateClassSessionRollError(
            assignedRoll,
            admission.appliedClass,
            assignedSession,
            uiLanguageRef.current
          )
        );
      }

      const finalFeeAmount =
        options?.admissionFeeAmount !== undefined && Number.isFinite(Number(options.admissionFeeAmount))
          ? Math.max(0, Math.min(1000000, Math.round(Number(options.admissionFeeAmount))))
          : admission.admissionFeeAmount !== undefined && Number.isFinite(Number(admission.admissionFeeAmount))
            ? Math.max(0, Math.min(1000000, Math.round(Number(admission.admissionFeeAmount))))
            : undefined;
      const finalDiscount =
        options?.admissionFeeDiscount !== undefined && Number.isFinite(Number(options.admissionFeeDiscount))
          ? Math.max(
              0,
              Math.min(finalFeeAmount ?? 1000000, Math.round(Number(options.admissionFeeDiscount)))
            )
          : 0;
      const cleanDiscountNote = (options?.discountNote || '').trim().slice(0, 120);
      const netFeeAmount =
        finalFeeAmount !== undefined ? Math.max(0, finalFeeAmount - finalDiscount) : undefined;
      const finalPaymentMethod: FeeReceiptRecord['paymentMethod'] =
        options?.paymentMethod === 'bKash' ||
        options?.paymentMethod === 'Nagad' ||
        options?.paymentMethod === 'Bank'
          ? options.paymentMethod
          : 'Cash';

      const finalFeeStatus: AdmissionRecord['admissionFeeStatus'] =
        options?.admissionFeeStatus || admission.admissionFeeStatus || 'unpaid';
      const finalFeePaid =
        finalFeeStatus === 'paid'
          ? netFeeAmount ?? 0
          : finalFeeStatus === 'partial'
            ? Math.max(
                0,
                Math.min(
                  netFeeAmount ?? 1000000,
                  Math.round(
                    Number(
                      options?.admissionFeePaidAmount !== undefined
                        ? options.admissionFeePaidAmount
                        : admission.admissionFeePaidAmount || 0
                    )
                  )
                )
              )
            : 0;

      if (isMobileMode) {
        const apiRes = await runSchoolActionApi<{
          ok: boolean;
          student?: StudentRecord;
          receipt?: FeeReceiptRecord;
        }>('approveAdmission', {
          admissionId: admission.id,
          rollNumber: assignedRoll,
          section: assignedSection,
          session: assignedSession,
          ...(finalFeeAmount !== undefined ? { admissionFeeAmount: finalFeeAmount } : {}),
          ...(finalDiscount > 0 ? { admissionFeeDiscount: finalDiscount } : {}),
          ...(cleanDiscountNote ? { discountNote: cleanDiscountNote } : {}),
          admissionFeeStatus: finalFeeStatus,
          admissionFeePaidAmount: finalFeePaid,
          paymentMethod: finalPaymentMethod,
          ...(cleanOverrideReason ? { overrideReason: cleanOverrideReason } : {}),
        });
        if (admission.studentPhotoUrl && apiRes?.student?.id) {
          await persistProfileMediaLocally(apiRes.student.id, {
            avatarUrl: admission.studentPhotoUrl,
          });
        }
        setAdmissions((prev) =>
          prev.map((a) => (a.id === admission.id ? { ...a, status: 'approved' } : a))
        );
        await refreshServerState();
        const admContacts = resolveStudentTargetContacts(null, admission.normalizedPhone);
        const admUserIds = [
          ...(admission.submittedBy ? [admission.submittedBy] : []),
          ...admContacts.targetUserIds,
        ];
        const receiptInfo = apiRes?.receipt
          ? ` Receipt ${apiRes.receipt.receiptNo} issued (৳${finalFeePaid} via ${finalPaymentMethod}).`
          : '';
        triggerNotification({
          title: 'Admission Approved!',
          message: `Admission Approved! Welcome ${admission.applicantName} to Class ${admission.appliedClass}, Section ${assignedSection}, Roll ${assignedRoll} (Session ${assignedSession}).${receiptInfo}`,
          type: 'admission',
          targetUserIds: admUserIds,
          targetPhones: admContacts.targetPhones,
          actionTab: 'home',
          referenceId: admission.id,
          relatedEntityType: 'admission',
        });
        pushToast(
          'success',
          apiRes?.receipt
            ? `${admission.applicantName} enrolled (Roll ${assignedRoll}, Sec ${assignedSection}) · Receipt ${apiRes.receipt.receiptNo} (৳${finalFeePaid} ${finalPaymentMethod})`
            : `${admission.applicantName} approved and enrolled (Roll ${assignedRoll}, Sec ${assignedSection}, Session ${assignedSession})`
        );
        return { receipt: apiRes?.receipt };
      }

      const duplicate = students.find(
        (s) =>
          s.status !== 'alumni' &&
          s.status !== 'left' &&
          s.className === admission.appliedClass &&
          (s.section || 'A').trim().toLowerCase() === assignedSection.toLowerCase() &&
          getStudentSessionYear(s, settings.academicSession) === assignedSession &&
          String(s.rollNumber || '').trim().toLowerCase() === assignedRoll.toLowerCase()
      );
      if (duplicate) {
        throw new Error(
          `Roll ${assignedRoll} is already assigned to ${duplicate.fullName} in Class ${admission.appliedClass} (Section ${assignedSection}, Session ${assignedSession}).`
        );
      }

      try {
        const approverName = (currentProfile?.fullName || authUser.displayName || 'Headteacher').slice(0, 120);
        const nowIso = new Date().toISOString();
        const stuId = generateUniqueStudentId(students, assignedSession);
        const generatedReceiptNo = finalFeePaid > 0 ? `CCS-${Date.now().toString().slice(-6)}` : undefined;

        await updateDoc(doc(db, 'admissions', admission.id), {
          status: 'approved',
          reviewedBy: authUser.uid,
          admissionYear: assignedSession.slice(0, 16),
          ...(finalFeeAmount !== undefined ? { admissionFeeAmount: finalFeeAmount } : {}),
          ...(finalDiscount > 0 ? { admissionFeeDiscount: finalDiscount } : {}),
          admissionFeeStatus: finalFeeStatus,
          admissionFeePaidAmount: finalFeePaid,
          ...(finalFeePaid > 0 ? { admissionFeePaymentMethod: finalPaymentMethod } : {}),
          ...(generatedReceiptNo ? { admissionFeeReceiptNo: generatedReceiptNo } : {}),
          ...(cleanOverrideReason
            ? {
                approvalOverrideReason: cleanOverrideReason,
                approvalOverrideBy: approverName,
                approvalOverrideAt: nowIso,
              }
            : {}),
          updatedAt: serverTimestamp(),
        });

        await setDoc(doc(db, 'students', stuId), {
          fullName: admission.applicantName.slice(0, 120),
          fullNameBn: (admission.applicantNameBn || '').slice(0, 120),
          fatherName: (admission.fatherName || '').slice(0, 120),
          fatherNameBn: (admission.fatherNameBn || '').slice(0, 120),
          motherName: (admission.motherName || '').slice(0, 120),
          motherNameBn: (admission.motherNameBn || '').slice(0, 120),
          ...(admission.birthCertificateNo ? { birthCertificateNo: admission.birthCertificateNo } : {}),
          ...(admission.fatherNidNo ? { fatherNidNo: admission.fatherNidNo } : {}),
          ...(admission.motherNidNo ? { motherNidNo: admission.motherNidNo } : {}),
          ...(admission.studentPhotoUrl ? { avatarUrl: admission.studentPhotoUrl } : {}),
          className: admission.appliedClass.slice(0, 40),
          section: assignedSection,
          rollNumber: assignedRoll,
          session: assignedSession,
          guardianName: admission.guardianName.slice(0, 120),
          ...(admission.guardianNameBn ? { guardianNameBn: admission.guardianNameBn } : {}),
          ...(admission.guardianType ? { guardianType: admission.guardianType } : {}),
          ...(admission.guardianRelation ? { guardianRelation: admission.guardianRelation } : {}),
          ...(admission.guardianPhoneCode ? { guardianPhoneCode: admission.guardianPhoneCode } : {}),
          ...(admission.guardianPhoneNumber ? { guardianPhoneNumber: admission.guardianPhoneNumber } : {}),
          ...(admission.guardianNormalizedPhone ? { guardianNormalizedPhone: admission.guardianNormalizedPhone } : {}),
          phoneCode: admission.phoneCode || '+880',
          phoneNumber: admission.phoneNumber || '',
          normalizedPhone: admission.normalizedPhone,
          ...(admission.previousSchool ? { previousSchool: admission.previousSchool } : {}),
          ...(admission.previousClass ? { previousClass: admission.previousClass } : {}),
          ...(admission.previousRoll ? { previousRoll: admission.previousRoll } : {}),
          address: admission.address || '',
          ...(admission.presentAddress ? { presentAddress: admission.presentAddress } : {}),
          ...(admission.permanentAddress ? { permanentAddress: admission.permanentAddress } : {}),
          sameAsPresentAddress: Boolean(admission.sameAsPresentAddress),
          identityDocType: admission.identityDocType || 'birth_certificate',
          ...(admission.identityDoc !== undefined ? { identityDoc: admission.identityDoc } : {}),
          ...(admission.fatherNidDoc !== undefined ? { fatherNidDoc: admission.fatherNidDoc } : {}),
          ...(admission.motherNidDoc !== undefined ? { motherNidDoc: admission.motherNidDoc } : {}),
          ...(admission.nidDocuments !== undefined ? { nidDocuments: admission.nidDocuments } : {}),
          bloodGroup: '',
          dateOfBirth: admission.dateOfBirth || '',
          gender: admission.gender || 'Male',
          status: 'active',
          admissionType: admission.admissionType === 'regular' ? 'regular' : 'new_admission',
          admissionYear: assignedSession.slice(0, 16),
          includeAdmissionFee: admission.admissionType !== 'regular',
          ...(finalFeeAmount !== undefined ? { admissionFeeAmount: finalFeeAmount } : {}),
          ...(finalDiscount > 0 ? { admissionFeeDiscount: finalDiscount } : {}),
          admissionFeeStatus: finalFeeStatus,
          admissionFeePaidAmount: finalFeePaid,
          ...(finalFeePaid > 0 ? { admissionFeePaymentMethod: finalPaymentMethod } : {}),
          ...(generatedReceiptNo ? { admissionFeeReceiptNo: generatedReceiptNo } : {}),
          ...(netFeeAmount !== undefined && (finalFeeAmount ?? 0) > 0
            ? { dafEnabled: true, customAdmissionFee: netFeeAmount }
            : admission.dafEnabled
              ? {
                  dafEnabled: true,
                  ...(admission.customAdmissionFee !== undefined && admission.customAdmissionFee !== null
                    ? { customAdmissionFee: Math.max(0, Math.min(1000000, Math.round(Number(admission.customAdmissionFee) || 0))) }
                    : {}),
                }
              : {}),
          ...(admission.dmfEnabled ? { dmfEnabled: true } : {}),
          ...(admission.dmfEnabled && admission.customMonthlyFee !== undefined && admission.customMonthlyFee !== null
            ? { customMonthlyFee: Math.max(0, Math.min(1000000, Math.round(Number(admission.customMonthlyFee) || 0))) }
            : {}),
          qrCodeValue: `CCS|STUDENT|${stuId}|${admission.applicantName}|${admission.appliedClass}|${assignedRoll}`.slice(0, 120),
          schoolId: SCHOOL_ID,
          ownerId: authUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Persist student photo locally & mirror strictly to this student's own login account (ZERO phone/name fallback — never overwrite a sibling!)
        const cleanAdmStuPhoto = sanitizePermanentPhotoUrl(admission.studentPhotoUrl);
        if (cleanAdmStuPhoto) {
          await persistProfileMediaLocally(stuId, {
            avatarUrl: cleanAdmStuPhoto,
            photoDataUrl: cleanAdmStuPhoto,
          });
          const expectedAdmStuUid = `usr_stu_${String(stuId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
          const linkedStuUser = users.find(
            (u) =>
              u.role === 'student' &&
              (u.linkedStudentId === stuId || u.uid === expectedAdmStuUid || u.id === expectedAdmStuUid)
          );
          if (linkedStuUser) {
            await persistProfileMediaLocally(linkedStuUser.uid || linkedStuUser.id, {
              avatarUrl: cleanAdmStuPhoto,
              photoDataUrl: cleanAdmStuPhoto,
            });
            try {
              await updateDoc(doc(db, 'users', linkedStuUser.uid || linkedStuUser.id), {
                avatarUrl: cleanAdmStuPhoto.slice(0, 350000),
                photoDataUrl: cleanAdmStuPhoto.slice(0, 350000),
                linkedStudentId: stuId,
                studentClass: admission.appliedClass.slice(0, 40),
                studentRoll: assignedRoll,
                updatedAt: serverTimestamp(),
              });
            } catch {
              // Non-fatal student account photo sync
            }
          }
        }

        // Auto-sync Admission Fee payment into student's Fee Ledger & generate receipt when Paid or Partial
        let createdReceipt: FeeReceiptRecord | undefined;
        if (finalFeePaid > 0 && generatedReceiptNo) {
          const feeId = generateSafeId('fee');
          const discountSuffix =
            finalDiscount > 0
              ? ` | Discount/Waiver: ৳${finalDiscount}${cleanDiscountNote ? ` (${cleanDiscountNote})` : ''}`
              : '';
          const receiptNotes =
            finalFeeStatus === 'partial'
              ? `Partial Admission Fee collected at enrollment (Net Payable: ৳${netFeeAmount ?? finalFeePaid}${discountSuffix})`
              : `Admission Fee collected at enrollment${discountSuffix}`;
          const receiptPayload = {
            receiptNo: generatedReceiptNo,
            studentId: stuId,
            studentName: admission.applicantName.slice(0, 120),
            studentOwnerPhone: admission.normalizedPhone,
            className: admission.appliedClass.slice(0, 40),
            rollNumber: assignedRoll,
            feeType: 'Admission Fee',
            month: '',
            session: assignedSession,
            amount: finalFeePaid,
            ...(finalDiscount > 0 ? { discountApplied: finalDiscount } : {}),
            ...(cleanDiscountNote ? { discountNote: cleanDiscountNote } : {}),
            paymentMethod: finalPaymentMethod,
            notes: receiptNotes,
            collectedBy: authUser.uid,
            collectedByName: approverName,
            schoolId: SCHOOL_ID,
          };
          await setDoc(doc(db, 'fees', feeId), {
            ...receiptPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdReceipt = {
            id: feeId,
            ...receiptPayload,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
        }

        pushToast(
          'success',
          createdReceipt
            ? `${admission.applicantName} enrolled (Roll ${assignedRoll}, Sec ${assignedSection}) · Receipt ${createdReceipt.receiptNo} (৳${finalFeePaid} ${finalPaymentMethod})`
            : `${admission.applicantName} approved and enrolled (Roll ${assignedRoll}, Sec ${assignedSection}, Session ${assignedSession})`
        );
        const admContacts = resolveStudentTargetContacts(null, admission.normalizedPhone);
        const admUserIds = [
          ...(admission.submittedBy ? [admission.submittedBy] : []),
          ...admContacts.targetUserIds,
        ];
        const receiptInfo = createdReceipt
          ? ` Receipt ${createdReceipt.receiptNo} issued (৳${finalFeePaid} via ${finalPaymentMethod}).`
          : '';
        triggerNotification({
          title: 'Admission Approved!',
          message: cleanOverrideReason
            ? `Admission Approved! Welcome ${admission.applicantName} to Class ${admission.appliedClass}, Section ${assignedSection}, Roll ${assignedRoll} (Session ${assignedSession}).${receiptInfo} Override Note: ${cleanOverrideReason}`
            : `Admission Approved! Welcome ${admission.applicantName} to Class ${admission.appliedClass}, Section ${assignedSection}, Roll ${assignedRoll} (Session ${assignedSession}).${receiptInfo}`,
          type: 'admission',
          targetUserIds: admUserIds,
          targetPhones: admContacts.targetPhones,
          actionTab: 'home',
          referenceId: admission.id,
          relatedEntityType: 'admission',
        });
        return { receipt: createdReceipt };
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `admissions/${admission.id}`);
      }
    },
    [authUser, currentProfile?.fullName, isMobileMode, pushToast, refreshServerState, resolveStudentTargetContacts, settings.academicSession, students, triggerNotification]
  );

  const rejectAndDeleteAdmission = useCallback(
    async (admission: AdmissionRecord) => {
      const notifyRejected = () => {
        const admContacts = resolveStudentTargetContacts(null, admission.normalizedPhone);
        triggerNotification({
          title: 'Admission Application Rejected',
          message: `The admission application for ${admission.applicantName} (Class ${admission.appliedClass}) was rejected by administration.`,
          type: 'admission',
          targetUserIds: [
            ...(admission.submittedBy ? [admission.submittedBy] : []),
            ...admContacts.targetUserIds,
          ],
          targetPhones: admContacts.targetPhones,
          actionTab: 'admission',
          referenceId: admission.id,
          relatedEntityType: 'admission',
        });
      };
      if (isMobileMode) {
        await runSchoolActionApi('rejectAndDeleteAdmission', { admissionId: admission.id });
        await refreshServerState();
        notifyRejected();
        pushToast('info', `Application for "${admission.applicantName}" rejected and permanently deleted`);
        return;
      }
      try {
        await deleteDoc(doc(db, 'admissions', admission.id));
        await releasePhoneLock(admission.normalizedPhone);
        notifyRejected();
        pushToast('info', `Application for "${admission.applicantName}" rejected and permanently deleted`);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `admissions/${admission.id}`);
      }
    },
    [isMobileMode, pushToast, refreshServerState, releasePhoneLock, resolveStudentTargetContacts, triggerNotification]
  );

  const addExamRoutine: SchoolContextValue['addExamRoutine'] = useCallback(
    async (input) => {
      if (!authUser) return;
      const resolvedSub = resolveOfficialSubject(input.subject, input.subjectCode);
      const subjectCode = String(input.subjectCode || resolvedSub.code).trim().slice(0, 16);
      const subjectName = resolvedSub.name;
      if (isMobileMode) {
        await runSchoolActionApi('addExamRoutine', {
          ...input,
          subjectCode,
          subject: subjectName,
        });
        await refreshServerState();
        pushToast('success', `Exam routine added: ${subjectCode} - ${subjectName}`);
        return;
      }
      const id = generateSafeId('rtn');
      try {
        await setDoc(doc(db, 'examRoutines', id), {
          examName: input.examName.trim().slice(0, 120),
          className: input.className.slice(0, 40),
          session: (input.session || settings.academicSession).slice(0, 32),
          subjectCode,
          subject: subjectName.slice(0, 100),
          examDate: input.examDate.slice(0, 24),
          startTime: input.startTime.slice(0, 16),
          endTime: input.endTime.slice(0, 16),
          roomNumber: (input.roomNumber || 'Room 101').slice(0, 40),
          createdBy: authUser.uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast('success', `Exam routine added: ${subjectCode} - ${subjectName}`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `examRoutines/${id}`);
      }
    },
    [authUser, isMobileMode, pushToast, refreshServerState, settings.academicSession]
  );

  const deleteExamRoutine = useCallback(
    async (id: string) => {
      if (isMobileMode) {
        await runSchoolActionApi('deleteExamRoutine', { id });
        await refreshServerState();
        pushToast('info', 'Exam schedule removed');
        return;
      }
      try {
        await deleteDoc(doc(db, 'examRoutines', id));
        pushToast('info', 'Exam schedule removed');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `examRoutines/${id}`);
      }
    },
    [isMobileMode, pushToast, refreshServerState]
  );

  const saveExamRoutineSheet: SchoolContextValue['saveExamRoutineSheet'] = useCallback(
    async (input) => {
      if (!authUser) throw new Error('Not signed in');
      const session = (input.session || settings.academicSession || '2026').trim().slice(0, 16);
      const examName = input.examName.trim().slice(0, 140);
      const startTime = (input.startTime || '10:00').trim().slice(0, 16);
      const endTime = (input.endTime || '12:00').trim().slice(0, 16);
      const cleanRows: ExamRoutineDateRow[] = sortRoutineRows(
        (input.rows || [])
          .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(String(r.examDate || '').trim()))
          .map((r) => {
            const iso = String(r.examDate).trim().slice(0, 10);
            const cleanSubjects: Record<string, string> = {};
            Object.entries(r.subjects || {}).forEach(([cls, sub]) => {
              const val = String(sub || '').trim().slice(0, 100);
              if (val) cleanSubjects[cls] = val;
            });
            return {
              id: (r.id || generateSafeId('rrow')).slice(0, 80),
              examDate: iso,
              dayName: (r.dayName || getDayNameFromISO(iso).en || '').slice(0, 24),
              subjects: cleanSubjects,
            };
          })
      );

      const hasAnySubject = cleanRows.some((r) => Object.keys(r.subjects || {}).length > 0);
      if (input.submitForApproval && (cleanRows.length === 0 || !hasAnySubject)) {
        throw new Error('Please add at least one exam date and subject before saving the final routine.');
      }

      const actorName = (currentProfile?.fullName || authUser.displayName || 'School Staff').slice(0, 140);
      const nowIso = new Date().toISOString();
      const existing = examRoutineSheets.find(
        (s) =>
          (input.id && s.id === input.id) ||
          (s.examKey === input.examKey && s.session === session)
      );
      const isHeadteacherDirectPublish = Boolean(
        input.submitForApproval && (actualRole === 'headteacher' || actualRole === 'admin')
      );
      const nextStatus: MasterExamRoutineRecord['status'] = input.submitForApproval
        ? isHeadteacherDirectPublish
          ? 'published'
          : 'pending_headteacher'
        : 'draft';

      const upsertLocalSheet = (record: MasterExamRoutineRecord) => {
        setExamRoutineSheets((prev) => {
          const idx = prev.findIndex(
            (s) => s.id === record.id || (s.examKey === record.examKey && s.session === record.session)
          );
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = record;
            return copy;
          }
          return [record, ...prev];
        });
      };

      const dispatchRoutineNotification = (sheetId: string) => {
        if (!input.submitForApproval) return;
        const firstDate = cleanRows[0]?.examDate || '';
        const lastDate = cleanRows[cleanRows.length - 1]?.examDate || '';
        if (isHeadteacherDirectPublish) {
          triggerNotification({
            title: `Exam Routine Published: ${examName}`,
            message: `${actorName} saved and published the official Exam Routine for ${examName} (${cleanRows.length} exam dates: ${formatDateDMY(firstDate, 'en')} to ${formatDateDMY(lastDate, 'en')}).`,
            type: 'exam_routine',
            targetRoles: ['teacher', 'student', 'admin', 'assistant_headteacher', 'staff'],
            actionTab: 'exam_routine',
            referenceId: sheetId,
            relatedEntityType: 'exam_routine',
          });
        } else {
          triggerNotification({
            title: `Exam Routine Approval Required: ${examName}`,
            message: `${actorName} saved and submitted the Exam Routine for ${examName} (${cleanRows.length} exam dates: ${formatDateDMY(firstDate, 'en')} to ${formatDateDMY(lastDate, 'en')}). Tap to review & approve.`,
            type: 'exam_routine',
            targetRoles: ['headteacher'],
            actionTab: 'exam_routine',
            referenceId: sheetId,
            relatedEntityType: 'exam_routine',
          });
        }
      };

      if (isMobileMode) {
        const res = await runSchoolActionApi<{
          ok: boolean;
          sheet?: MasterExamRoutineRecord;
          record?: MasterExamRoutineRecord;
        }>('saveExamRoutineSheet', {
          ...(input.id || existing?.id ? { id: input.id || existing?.id } : {}),
          examKey: input.examKey,
          examName,
          session,
          startTime,
          endTime,
          rows: cleanRows,
          submitForApproval: Boolean(input.submitForApproval),
        });
        const savedSheet: MasterExamRoutineRecord = res?.sheet || res?.record || {
          id: existing?.id || input.id || generateSafeId('exrtn'),
          examKey: input.examKey.slice(0, 48),
          examName,
          session,
          startTime,
          endTime,
          rows: cleanRows,
          status: nextStatus,
          createdBy: existing?.createdBy || authUser.uid,
          createdByName: existing?.createdByName || actorName,
          ...(input.submitForApproval ? { submittedAt: nowIso } : {}),
          ...(isHeadteacherDirectPublish
            ? {
                headteacherApprovedBy: authUser.uid,
                headteacherApprovedByName: actorName,
                headteacherApprovedAt: nowIso,
              }
            : {}),
          schoolId: SCHOOL_ID,
          createdAt: existing?.createdAt || nowIso,
          updatedAt: nowIso,
        };
        upsertLocalSheet(savedSheet);
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        dispatchRoutineNotification(savedSheet.id);
        pushToast(
          'success',
          input.submitForApproval
            ? isHeadteacherDirectPublish
              ? 'Exam Routine saved & published live!'
              : 'Exam Routine saved & sent to Headteacher for approval!'
            : 'Exam Routine draft saved successfully!'
        );
        return savedSheet;
      }

      const id = existing ? existing.id : generateSafeId('exrtn');
      const payload: Omit<MasterExamRoutineRecord, 'id'> = {
        examKey: input.examKey.slice(0, 48),
        examName,
        session,
        startTime,
        endTime,
        rows: cleanRows,
        status: nextStatus,
        createdBy: existing?.createdBy || authUser.uid,
        createdByName: existing?.createdByName || actorName,
        ...(input.submitForApproval ? { submittedAt: nowIso } : {}),
        ...(isHeadteacherDirectPublish
          ? {
              headteacherApprovedBy: authUser.uid,
              headteacherApprovedByName: actorName,
              headteacherApprovedAt: nowIso,
            }
          : {}),
        schoolId: SCHOOL_ID,
      };

      try {
        if (existing) {
          await updateDoc(doc(db, 'examRoutineSheets', id), {
            examName,
            startTime,
            endTime,
            rows: cleanRows,
            status: nextStatus,
            ...(input.submitForApproval ? { submittedAt: nowIso } : {}),
            ...(isHeadteacherDirectPublish
              ? {
                  headteacherApprovedBy: authUser.uid,
                  headteacherApprovedByName: actorName,
                  headteacherApprovedAt: nowIso,
                }
              : {}),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'examRoutineSheets', id), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const committedRecord: MasterExamRoutineRecord = {
          id,
          ...payload,
          createdAt: existing?.createdAt || nowIso,
          updatedAt: nowIso,
        };
        upsertLocalSheet(committedRecord);
        setGdrivePendingSync(true);
        dispatchRoutineNotification(id);

        if (input.submitForApproval) {
          pushToast(
            'success',
            isHeadteacherDirectPublish
              ? 'Exam Routine saved & published live!'
              : 'Exam Routine saved & sent to Headteacher for approval!'
          );
        } else {
          pushToast('success', 'Exam Routine draft saved successfully!');
        }

        return committedRecord;
      } catch (err) {
        handleFirestoreError(
          err,
          existing ? OperationType.UPDATE : OperationType.CREATE,
          `examRoutineSheets/${id}`
        );
        throw err;
      }
    },
    [
      actualRole,
      authUser,
      currentProfile?.fullName,
      examRoutineSheets,
      isMobileMode,
      pushToast,
      refreshServerState,
      settings.academicSession,
      triggerNotification,
    ]
  );

  const approveExamRoutineSheet: SchoolContextValue['approveExamRoutineSheet'] = useCallback(
    async (sheetId, edited) => {
      if (!authUser) throw new Error('Not signed in');
      const existingSheet = examRoutineSheets.find((s) => s.id === sheetId);
      if (isMobileMode) {
        await runSchoolActionApi('approveExamRoutineSheet', {
          id: sheetId,
          ...(edited || {}),
        });
        await refreshServerState();
        triggerNotification({
          title: `Exam Routine Published: ${existingSheet?.examName || 'Examination'}`,
          message: `Exam Routine Published: ${existingSheet?.examName || 'Examination'} schedule is now live across Home Pages, Teacher's Copy, Student's Copy & Admit Cards.`,
          type: 'exam_routine',
          targetRoles: ['teacher', 'student', 'admin', 'assistant_headteacher', 'staff'],
          actionTab: 'exam_routine',
          referenceId: sheetId,
          relatedEntityType: 'exam_routine',
        });
        pushToast(
          'success',
          "Exam Routine approved and published to all Home Pages, Teacher's Copy, Student's Copy & Admit Cards."
        );
        return;
      }
      const existing = existingSheet;
      if (!existing) throw new Error('Exam Routine not found.');
      const nextRows = edited?.rows
        ? sortRoutineRows(
            edited.rows
              .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(String(r.examDate || '').trim()))
              .map((r) => {
                const iso = String(r.examDate).trim().slice(0, 10);
                const cleanSubjects: Record<string, string> = {};
                Object.entries(r.subjects || {}).forEach(([cls, sub]) => {
                  const val = String(sub || '').trim().slice(0, 100);
                  if (val) cleanSubjects[cls] = val;
                });
                return {
                  id: (r.id || generateSafeId('rrow')).slice(0, 80),
                  examDate: iso,
                  dayName: (r.dayName || getDayNameFromISO(iso).en || '').slice(0, 24),
                  subjects: cleanSubjects,
                };
              })
          )
        : existing.rows;
      if (nextRows.length === 0) {
        throw new Error('At least one exam date row is required to approve the routine.');
      }
      const actorName = (currentProfile?.fullName || authUser.displayName || 'Headteacher').slice(0, 140);
      const nowIso = new Date().toISOString();
      try {
        await updateDoc(doc(db, 'examRoutineSheets', sheetId), {
          startTime: (edited?.startTime || existing.startTime || '10:00').trim().slice(0, 16),
          endTime: (edited?.endTime || existing.endTime || '12:00').trim().slice(0, 16),
          rows: nextRows,
          status: 'published',
          headteacherApprovedBy: authUser.uid,
          headteacherApprovedByName: actorName,
          headteacherApprovedAt: nowIso,
          updatedAt: serverTimestamp(),
        });
        const firstDate = nextRows[0]?.examDate || '';
        const lastDate = nextRows[nextRows.length - 1]?.examDate || '';
        triggerNotification({
          title: `Exam Routine Published: ${existing.examName}`,
          message: `Exam Routine Published: ${existing.examName} schedule is now live (${formatDateDMY(firstDate, 'en')} to ${formatDateDMY(lastDate, 'en')}). Approved by ${actorName}.`,
          type: 'exam_routine',
          targetRoles: ['teacher', 'student', 'admin', 'assistant_headteacher', 'staff'],
          actionTab: 'exam_routine',
          referenceId: sheetId,
          relatedEntityType: 'exam_routine',
        });
        pushToast(
          'success',
          "Exam Routine approved and published to all Home Pages, Teacher's Copy, Student's Copy & Admit Cards."
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `examRoutineSheets/${sheetId}`);
        throw err;
      }
    },
    [
      authUser,
      currentProfile?.fullName,
      examRoutineSheets,
      isMobileMode,
      pushToast,
      refreshServerState,
      triggerNotification,
    ]
  );

  const rejectExamRoutineSheet: SchoolContextValue['rejectExamRoutineSheet'] = useCallback(
    async (sheetId) => {
      if (!authUser) throw new Error('Not signed in');
      const existing = examRoutineSheets.find((s) => s.id === sheetId);
      const wasPublished = existing?.status === 'published';
      if (isMobileMode) {
        await runSchoolActionApi('rejectExamRoutineSheet', { id: sheetId });
        setExamRoutineSheets((prev) =>
          prev.map((s) => (s.id === sheetId ? { ...s, status: 'draft' } : s))
        );
        await refreshServerState();
        pushToast(
          'info',
          wasPublished
            ? 'Exam Routine unpublished and returned to draft.'
            : 'Exam Routine returned to draft for revision.'
        );
        return;
      }
      if (!existing) throw new Error('Exam Routine not found.');
      const actorName = (currentProfile?.fullName || authUser.displayName || 'Headteacher').slice(0, 140);
      try {
        await updateDoc(doc(db, 'examRoutineSheets', sheetId), {
          status: 'draft',
          updatedAt: serverTimestamp(),
        });
        setExamRoutineSheets((prev) =>
          prev.map((s) => (s.id === sheetId ? { ...s, status: 'draft' } : s))
        );
        void pushNotificationDoc(
          wasPublished
            ? `Exam Routine Unpublished: ${existing.examName}`
            : `Exam Routine Returned for Revision: ${existing.examName}`,
          `${actorName} moved the Exam Routine for ${existing.examName} back to draft.`,
          'exam_routine',
          existing.createdBy || 'all',
          'exam_routine',
          sheetId
        );
        pushToast(
          'info',
          wasPublished
            ? 'Exam Routine unpublished and returned to draft.'
            : 'Exam Routine returned to draft for revision.'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `examRoutineSheets/${sheetId}`);
        throw err;
      }
    },
    [
      authUser,
      currentProfile?.fullName,
      examRoutineSheets,
      isMobileMode,
      pushNotificationDoc,
      pushToast,
      refreshServerState,
    ]
  );

  const deleteExamRoutineSheet: SchoolContextValue['deleteExamRoutineSheet'] = useCallback(
    async (sheetId) => {
      if (!authUser) throw new Error('Not signed in');
      recordExplicitDeletionLocally(sheetId);
      if (isMobileMode) {
        await runSchoolActionApi('deleteExamRoutineSheet', { id: sheetId });
        await refreshServerState();
        pushToast('info', 'Exam Routine removed.');
        return;
      }
      try {
        await deleteDoc(doc(db, 'examRoutineSheets', sheetId));
        pushToast('info', 'Exam Routine removed.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `examRoutineSheets/${sheetId}`);
        throw err;
      }
    },
    [authUser, isMobileMode, pushToast, refreshServerState]
  );

  const saveExamSchedule: SchoolContextValue['saveExamSchedule'] = useCallback(
    async (input) => {
      if (!authUser) throw new Error('Not signed in');
      const session = (input.session || settings.academicSession || '2026').trim().slice(0, 16);
      const examName = input.examName.trim().slice(0, 140);
      const cleanDates: ExamScheduleDates = {
        examStartDate: input.dates.examStartDate.trim(),
        examEndDate: input.dates.examEndDate.trim(),
        markEntryDate: input.dates.markEntryDate.trim(),
        markEntryLastDate: input.dates.markEntryLastDate.trim(),
        resultPrepareDate: input.dates.resultPrepareDate.trim(),
        resultPublishedDate: input.dates.resultPublishedDate.trim(),
      };
      const dateVals = Object.values(cleanDates);
      if (dateVals.some((v) => !/^\d{4}-\d{2}-\d{2}$/.test(v))) {
        throw new Error('All 6 examination schedule dates are required.');
      }
      if (cleanDates.examEndDate < cleanDates.examStartDate) {
        throw new Error('Exam End Date cannot be earlier than Exam Start Date.');
      }
      if (cleanDates.markEntryLastDate < cleanDates.markEntryDate) {
        throw new Error('Mark Entry Last Date cannot be earlier than Mark Entry Date.');
      }

      if (isMobileMode) {
        const res = await runSchoolActionApi<{
          ok: boolean;
          stage: 'pending_headteacher' | 'pending_admin';
        }>('saveExamSchedule', {
          ...(input.id ? { id: input.id } : {}),
          examKey: input.examKey,
          examName,
          session,
          dates: cleanDates,
        });
        await refreshServerState();
        pushToast(
          'success',
          res.stage === 'pending_admin'
            ? 'Date change request sent to Admin for approval. Previous dates remain live until approved.'
            : 'Examination Schedule saved and sent to Headteacher for approval.'
        );
        return { stage: res.stage };
      }

      const actorName = (currentProfile?.fullName || authUser.displayName || 'School Staff').slice(0, 140);
      const nowIso = new Date().toISOString();
      const existing = examSchedules.find(
        (s) =>
          (input.id && s.id === input.id) ||
          (s.examKey === input.examKey && s.session === session)
      );

      // Stage 2: Already published -> NEVER alter publishedDates; route to strict Admin approval
      if (existing && existing.publishedDates) {
        const prev = existing.publishedDates;
        const changedParts: string[] = [];
        const shortLabels: Record<keyof ExamScheduleDates, string> = {
          examStartDate: 'Exam Start',
          examEndDate: 'Exam End',
          markEntryDate: 'Mark Entry',
          markEntryLastDate: 'Mark Entry Last',
          resultPrepareDate: 'Result Prepare',
          resultPublishedDate: 'Result Publish',
        };
        (Object.keys(shortLabels) as Array<keyof ExamScheduleDates>).forEach((k) => {
          if (prev[k] !== cleanDates[k]) {
            changedParts.push(
              `${shortLabels[k]}: ${formatDateDMY(prev[k], 'en')} → ${formatDateDMY(cleanDates[k], 'en')}`
            );
          }
        });
        if (changedParts.length === 0) {
          throw new Error('No date changes were made compared to the currently published schedule.');
        }
        try {
          await updateDoc(doc(db, 'examSchedules', existing.id), {
            status: 'pending_admin',
            pendingDates: cleanDates,
            changeRequestedBy: authUser.uid,
            changeRequestedByName: actorName,
            changeRequestedAt: nowIso,
            updatedAt: serverTimestamp(),
          });
          void pushNotificationDoc(
            `Urgent: Exam Schedule Date Change Approval Required — ${existing.examName}`,
            `${actorName} requested date changes for ${existing.examName} (${changedParts.join(' | ')}). Previous dates remain live on Home Page until Admin approves.`,
            'exam_schedule',
            'admin_only',
            'exam_schedule',
            existing.id
          );
          pushToast(
            'success',
            'Date change request sent to Admin for approval. Previous dates remain live until approved.'
          );
          return { stage: 'pending_admin' };
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `examSchedules/${existing.id}`);
          throw err;
        }
      }

      // Stage 1: Unpublished draft update
      if (existing) {
        try {
          await updateDoc(doc(db, 'examSchedules', existing.id), {
            examName,
            pendingDates: cleanDates,
            updatedAt: serverTimestamp(),
          });
          void pushNotificationDoc(
            `Exam Schedule Approval Required: ${examName}`,
            `${actorName} updated the pending Examination Schedule for ${examName} (Exam: ${formatDateDMY(cleanDates.examStartDate, 'en')} to ${formatDateDMY(cleanDates.examEndDate, 'en')}, Result Publish: ${formatDateDMY(cleanDates.resultPublishedDate, 'en')}). Tap to edit or Approve & Publish.`,
            'exam_schedule',
            'headteacher',
            'exam_schedule',
            existing.id
          );
          pushToast('success', 'Examination Schedule updated and sent to Headteacher for approval.');
          return { stage: 'pending_headteacher' };
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `examSchedules/${existing.id}`);
          throw err;
        }
      }

      // Stage 1: Brand new schedule
      const id = generateSafeId('exsch');
      try {
        await setDoc(doc(db, 'examSchedules', id), {
          examKey: input.examKey,
          examName,
          session,
          status: 'pending_headteacher',
          publishedDates: null,
          pendingDates: cleanDates,
          createdBy: authUser.uid,
          createdByName: actorName,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        void pushNotificationDoc(
          `Exam Schedule Approval Required: ${examName}`,
          `${actorName} submitted the Examination Schedule for ${examName} (Exam: ${formatDateDMY(cleanDates.examStartDate, 'en')} to ${formatDateDMY(cleanDates.examEndDate, 'en')}, Mark Entry: ${formatDateDMY(cleanDates.markEntryDate, 'en')} to ${formatDateDMY(cleanDates.markEntryLastDate, 'en')}, Result Publish: ${formatDateDMY(cleanDates.resultPublishedDate, 'en')}). Tap to review, edit, or Approve & Publish.`,
          'exam_schedule',
          'headteacher',
          'exam_schedule',
          id
        );
        pushToast('success', 'Examination Schedule saved and sent to Headteacher for approval.');
        return { stage: 'pending_headteacher' };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `examSchedules/${id}`);
        throw err;
      }
    },
    [
      authUser,
      currentProfile?.fullName,
      examSchedules,
      isMobileMode,
      pushNotificationDoc,
      pushToast,
      refreshServerState,
      settings.academicSession,
    ]
  );

  const approveExamScheduleInitial: SchoolContextValue['approveExamScheduleInitial'] = useCallback(
    async (scheduleId, editedDates) => {
      if (!authUser) throw new Error('Not signed in');
      if (editedDates) {
        if (editedDates.examEndDate < editedDates.examStartDate) {
          throw new Error('Exam End Date cannot be earlier than Exam Start Date.');
        }
        if (editedDates.markEntryLastDate < editedDates.markEntryDate) {
          throw new Error('Mark Entry Last Date cannot be earlier than Mark Entry Date.');
        }
      }
      if (isMobileMode) {
        await runSchoolActionApi('approveExamScheduleInitial', {
          id: scheduleId,
          ...(editedDates ? { dates: editedDates } : {}),
        });
        await refreshServerState();
        pushToast('success', 'Examination Schedule approved and published to the Home Page.');
        return;
      }
      const existing = examSchedules.find((s) => s.id === scheduleId);
      if (!existing) throw new Error('Examination Schedule not found.');
      const finalDates = editedDates || existing.pendingDates;
      if (!finalDates) throw new Error('Schedule dates are missing.');
      const actorName = (currentProfile?.fullName || authUser.displayName || 'Headteacher').slice(0, 140);
      const nowIso = new Date().toISOString();
      try {
        await updateDoc(doc(db, 'examSchedules', scheduleId), {
          status: 'published',
          publishedDates: finalDates,
          pendingDates: null,
          headteacherApprovedBy: authUser.uid,
          headteacherApprovedByName: actorName,
          headteacherApprovedAt: nowIso,
          updatedAt: serverTimestamp(),
        });
        void pushNotificationDoc(
          `Examination Schedule Published: ${existing.examName}`,
          `${existing.examName} schedule has been approved and published by Headteacher (${actorName}). Exam: ${formatDateDMY(finalDates.examStartDate, 'en')} to ${formatDateDMY(finalDates.examEndDate, 'en')} · Result Publish: ${formatDateDMY(finalDates.resultPublishedDate, 'en')}.`,
          'exam_schedule',
          'all',
          'exam_schedule',
          scheduleId
        );
        pushToast('success', 'Examination Schedule approved and published to the Home Page.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `examSchedules/${scheduleId}`);
        throw err;
      }
    },
    [
      authUser,
      currentProfile?.fullName,
      examSchedules,
      isMobileMode,
      pushNotificationDoc,
      pushToast,
      refreshServerState,
    ]
  );

  const approveExamScheduleChange: SchoolContextValue['approveExamScheduleChange'] = useCallback(
    async (scheduleId) => {
      if (!authUser) throw new Error('Not signed in');
      if (isMobileMode) {
        await runSchoolActionApi('approveExamScheduleChange', { id: scheduleId });
        await refreshServerState();
        pushToast('success', 'Updated Examination Schedule dates approved and live on Home Page.');
        return;
      }
      const existing = examSchedules.find((s) => s.id === scheduleId);
      if (!existing || !existing.pendingDates) {
        throw new Error('No pending date changes found for this Examination Schedule.');
      }
      const nextDates = existing.pendingDates;
      const actorName = (currentProfile?.fullName || authUser.displayName || 'Admin').slice(0, 140);
      const nowIso = new Date().toISOString();
      try {
        await updateDoc(doc(db, 'examSchedules', scheduleId), {
          status: 'published',
          publishedDates: nextDates,
          pendingDates: null,
          adminApprovedBy: authUser.uid,
          adminApprovedByName: actorName,
          adminApprovedAt: nowIso,
          updatedAt: serverTimestamp(),
        });
        void pushNotificationDoc(
          `Exam Schedule Date Changes Approved: ${existing.examName}`,
          `Admin (${actorName}) approved the updated dates for ${existing.examName}. New live dates are now displayed on the Home Page (Exam: ${formatDateDMY(nextDates.examStartDate, 'en')} to ${formatDateDMY(nextDates.examEndDate, 'en')} · Result Publish: ${formatDateDMY(nextDates.resultPublishedDate, 'en')}).`,
          'exam_schedule',
          'all',
          'exam_schedule',
          scheduleId
        );
        pushToast('success', 'Updated Examination Schedule dates approved and live on Home Page.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `examSchedules/${scheduleId}`);
        throw err;
      }
    },
    [
      authUser,
      currentProfile?.fullName,
      examSchedules,
      isMobileMode,
      pushNotificationDoc,
      pushToast,
      refreshServerState,
    ]
  );

  const rejectExamSchedule: SchoolContextValue['rejectExamSchedule'] = useCallback(
    async (scheduleId) => {
      if (!authUser) throw new Error('Not signed in');
      if (isMobileMode) {
        await runSchoolActionApi('rejectExamSchedule', { id: scheduleId });
        await refreshServerState();
        pushToast('info', 'Examination Schedule request declined.');
        return;
      }
      const existing = examSchedules.find((s) => s.id === scheduleId);
      if (!existing) throw new Error('Examination Schedule not found.');
      const actorName = (currentProfile?.fullName || authUser.displayName || 'Admin').slice(0, 140);
      if (existing.status === 'pending_headteacher') {
        try {
          await deleteDoc(doc(db, 'examSchedules', scheduleId));
          pushToast('info', 'Pending Examination Schedule rejected and removed.');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `examSchedules/${scheduleId}`);
          throw err;
        }
        return;
      }
      if (existing.status === 'pending_admin') {
        try {
          await updateDoc(doc(db, 'examSchedules', scheduleId), {
            status: 'published',
            pendingDates: null,
            updatedAt: serverTimestamp(),
          });
          void pushNotificationDoc(
            `Exam Schedule Date Change Declined: ${existing.examName}`,
            `Admin (${actorName}) declined the requested date changes for ${existing.examName}. Previously published dates remain live on the Home Page.`,
            'exam_schedule',
            'headteacher',
            'exam_schedule',
            scheduleId
          );
          pushToast('info', 'Date change request declined. Previous published dates remain live.');
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `examSchedules/${scheduleId}`);
          throw err;
        }
      }
    },
    [
      authUser,
      currentProfile?.fullName,
      examSchedules,
      isMobileMode,
      pushNotificationDoc,
      pushToast,
      refreshServerState,
    ]
  );

  const saveExamResult: SchoolContextValue['saveExamResult'] = useCallback(
    async (input) => {
      if (!authUser) return;
      const summary = calculateOverallResult(input.subjects, markSystem.gradeScale);
      const nowIso = new Date().toISOString();
      const sessionStr = (input.session || settings.academicSession || '2026').slice(0, 32);
      const id =
        input.id ||
        buildDeterministicResultDocId({
          session: sessionStr,
          examName: input.examName.trim().slice(0, 120),
          className: input.className.slice(0, 40),
          studentId: input.studentId,
        });
      const localRecord: ExamResultRecord = {
        id,
        examName: input.examName.trim().slice(0, 120),
        session: sessionStr,
        className: input.className.slice(0, 40),
        studentId: input.studentId,
        studentName: input.studentName.slice(0, 120),
        rollNumber: input.rollNumber.slice(0, 30),
        subjects: input.subjects.slice(0, 15),
        ...summary,
        published: input.published,
        enteredBy: authUser.uid,
        schoolId: SCHOOL_ID,
        updatedAt: nowIso,
      };
      const notifySingleResultSaved = (savedId: string) => {
        const actorName = (currentProfile?.fullName || authUser.displayName || 'Teacher').slice(0, 100);
        triggerNotification({
          title: `Marks Saved: ${input.studentName} (${input.className})`,
          message: `${actorName} saved ${input.examName} marks for ${input.studentName} (Class ${input.className}, Roll ${input.rollNumber} · GPA ${summary.gpa.toFixed(2)}).`,
          type: 'result',
          targetRoles: ['headteacher'],
          actionTab: 'results',
          referenceId: savedId,
          relatedEntityType: 'result',
        });
        if (input.published) {
          const matchedStu = students.find((s) => s.id === input.studentId);
          const contacts = resolveStudentTargetContacts(matchedStu);
          triggerNotification({
            title: `Result Published: ${input.examName}`,
            message: `${input.studentName}'s ${input.examName} result (Class ${input.className}) is now published — Grade ${summary.letterGrade}, GPA ${summary.gpa.toFixed(2)}.`,
            type: 'result',
            targetUserIds: contacts.targetUserIds,
            targetPhones: contacts.targetPhones,
            actionTab: 'results',
            referenceId: savedId,
            relatedEntityType: 'result',
          });
        }
      };

      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok?: boolean; id?: string; record?: ExamResultRecord }>(
          'saveExamResult',
          {
            ...input,
            ...summary,
          }
        );
        const persistedRec: ExamResultRecord = res?.record
          ? res.record
          : { ...localRecord, id: res?.id || id };
        const nextList = mergeExamResultLists([persistedRec], results, markSystem.gradeScale);
        setResults(nextList);
        await persistResultsLocally(nextList);
        mirrorMergedSnapshotToLocalAuthStore({ results: nextList });
        await refreshServerState();
        notifySingleResultSaved(persistedRec.id);
        pushToast('success', `Marks saved for ${input.studentName} (${summary.letterGrade} · GPA ${summary.gpa.toFixed(2)})`);
        return;
      }
      if (input.id) {
        try {
          await setDoc(
            doc(db, 'results', id),
            {
              subjects: input.subjects.slice(0, 15),
              ...summary,
              published: input.published,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          const nextList = mergeExamResultLists([localRecord], results, markSystem.gradeScale);
          setResults(nextList);
          await persistResultsLocally(nextList);
          notifySingleResultSaved(id);
          pushToast('success', `Result updated for ${input.studentName} (GPA ${summary.gpa.toFixed(2)})`);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `results/${id}`);
        }
        return;
      }
      try {
        await setDoc(doc(db, 'results', id), {
          examName: input.examName.trim().slice(0, 120),
          session: (input.session || settings.academicSession).slice(0, 32),
          className: input.className.slice(0, 40),
          studentId: input.studentId,
          studentName: input.studentName.slice(0, 120),
          rollNumber: input.rollNumber.slice(0, 30),
          subjects: input.subjects.slice(0, 15),
          ...summary,
          published: input.published,
          enteredBy: authUser.uid,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const nextList = mergeExamResultLists([localRecord], results, markSystem.gradeScale);
        setResults(nextList);
        await persistResultsLocally(nextList);
        notifySingleResultSaved(id);
        pushToast('success', `Marks saved for ${input.studentName} (${summary.letterGrade} · GPA ${summary.gpa.toFixed(2)})`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `results/${id}`);
      }
    },
    [
      authUser,
      currentProfile?.fullName,
      isMobileMode,
      markSystem.gradeScale,
      pushToast,
      refreshServerState,
      resolveStudentTargetContacts,
      results,
      settings.academicSession,
      students,
      triggerNotification,
    ]
  );

  const saveSubjectMarksBatch: SchoolContextValue['saveSubjectMarksBatch'] = useCallback(
    async (input) => {
      const isStrictHeadteacherRole = effectiveRole === 'headteacher';
      const lockedErrorMessage =
        'Marks are locked after entry. Submit a Mark Edit Request with a reason for Headteacher Md Sohel Rana to approve.';
      if (effectiveRole === 'teacher') {
        const allowedClasses = getAllowedMarkEntryClasses(
          effectiveRole,
          currentProfile,
          staff,
          settings
        );
        if (!allowedClasses.includes(input.className)) {
          throw new Error(
            uiLanguage === 'bn'
              ? `শ্রেণি শিক্ষক শুধুমাত্র নির্ধারিত শ্রেণির (${allowedClasses.join(', ') || 'কোনো শ্রেণি নির্ধারিত নেই'}) নম্বর এন্ট্রি করতে পারবেন।`
              : `Class Teachers can only enter marks for their assigned class(es)${allowedClasses.length ? ` (${allowedClasses.join(', ')})` : ''}.`
          );
        }
      }
      const rawClearIds = Array.isArray(input.clearStudentIds)
        ? Array.from(
            new Set(input.clearStudentIds.map((id) => String(id || '').trim()).filter(Boolean))
          )
        : [];
      if (!isStrictHeadteacherRole && rawClearIds.length > 0) {
        throw new Error(lockedErrorMessage);
      }
      const clearIds = isStrictHeadteacherRole ? rawClearIds : [];
      if (!authUser || (input.entries.length === 0 && clearIds.length === 0)) return 0;
      const cleanExam = input.examName.trim().slice(0, 120);
      const session = (input.session || settings.academicSession || '2026').slice(0, 32);
      const official = resolveOfficialSubject(input.subject, input.subjectCode);
      const subjectCode = String(official.code || input.subjectCode || '').trim().slice(0, 12);
      const targetSubjectKey = normalizeSubjectKey(official.name, subjectCode);
      const targetBucket = {
        className: input.className,
        examName: cleanExam,
        session,
      };

      // Filter entries for non-Headteacher roles: allow ONLY blank/unsubmitted subject marks
      const allowedEntries = isStrictHeadteacherRole
        ? input.entries
        : input.entries.filter((entry) => {
            const matchingRecords = effectiveResults.filter(
              (r) => r.studentId === entry.studentId && isSameExamBucket(r, targetBucket, session)
            );
            const alreadyHasSubjectMark = matchingRecords.some((rec) =>
              (rec.subjects || []).some(
                (s) =>
                  normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === targetSubjectKey
              )
            );
            return !alreadyHasSubjectMark;
          });

      if (!isStrictHeadteacherRole && input.entries.length > 0 && allowedEntries.length === 0) {
        throw new Error(lockedErrorMessage);
      }

      // Compute updated records locally for immediate optimistic + localStorage/IndexedDB persistence
      const updatedMap = new Map<string, ExamResultRecord>();
      effectiveResults.forEach((r) => updatedMap.set(r.id, r));

      const recordsToPersist: Array<{ record: ExamResultRecord; isUpdate: boolean }> = [];
      const deletedRecordIds: string[] = [];
      const savedStudentIdSet = new Set<string>();
      const nowIso = new Date().toISOString();

      for (const entry of allowedEntries) {
        savedStudentIdSet.add(entry.studentId);
        // Always reference the canonical active student profile's current name & roll
        const activeStudentProfile = canonicalStudents.find((s) => s.id === entry.studentId);
        const canonicalName = activeStudentProfile?.fullName || entry.studentName;
        const canonicalRoll = activeStudentProfile?.rollNumber || entry.rollNumber;

        // Match ALL existing record(s) for this student in the same normalized (class, exam, year) bucket
        const matchingRecords = effectiveResults.filter(
          (r) =>
            r.studentId === entry.studentId &&
            isSameExamBucket(r, targetBucket, session)
        );
        // Prefer an existing deterministic record ID if present, otherwise first matching record
        const existing =
          matchingRecords.find((r) => r.id.startsWith('res_')) || matchingRecords[0];
        const safeFull = Math.max(1, parseSafeMarkNumber(input.fullMarks) ?? 100);
        const parsedPass = parseSafeMarkNumber(input.passMarks);
        const safePass =
          parsedPass !== null ? Math.min(safeFull, parsedPass) : Math.round((safeFull * 33) / 100);
        const wNum = parseSafeMarkNumber(entry.writtenMarks);
        const oNum = parseSafeMarkNumber(entry.oralMarks);
        const pNum = parseSafeMarkNumber(entry.practicalMarks);
        const rawObt = parseSafeMarkNumber(entry.obtainedMarks);
        const hasComp = wNum !== null || oNum !== null || pNum !== null;
        const compSum = (wNum ?? 0) + (oNum ?? 0) + (pNum ?? 0);
        const safeObtained = hasComp
          ? compSum > 0
            ? Math.max(0, Math.min(safeFull, compSum))
            : rawObt !== null && rawObt > 0
              ? Math.max(0, Math.min(safeFull, rawObt))
              : 0
          : rawObt !== null
            ? Math.max(0, Math.min(safeFull, rawObt))
            : 0;
        const computedGrade = scoreToGrade(safeObtained, safeFull, safePass, markSystem.gradeScale);
        const subjectMark: SubjectMark = {
          subjectId: targetSubjectKey,
          subjectCode,
          subject: official.name,
          fullMarks: safeFull,
          passMarks: safePass,
          writtenFull: input.writtenFull,
          oralFull: input.oralFull,
          practicalFull: input.practicalFull,
          ...(wNum !== null ? { writtenMarks: wNum } : {}),
          ...(oNum !== null ? { oralMarks: oNum } : {}),
          ...(pNum !== null ? { practicalMarks: pNum } : {}),
          obtainedMarks: safeObtained,
          grade: computedGrade.grade,
          gpa: computedGrade.gpa,
        };
        const baseSubjects = mergeSubjectMarksList(
          matchingRecords.map((m) => m.subjects || []),
          markSystem.gradeScale
        );
        const sIdx = baseSubjects.findIndex(
          (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === targetSubjectKey
        );
        if (sIdx >= 0) baseSubjects[sIdx] = subjectMark;
        else baseSubjects.push(subjectMark);

        const remainingClearedKeys = Array.from(
          new Set(
            (existing?.clearedSubjectKeys || [])
              .map((k) => normalizeClearedSubjectKey(k))
              .filter((k) => k && k !== targetSubjectKey)
          )
        );
        const summary = calculateOverallResult(baseSubjects, markSystem.gradeScale);
        const id =
          existing?.id ||
          buildDeterministicResultDocId({
            session,
            examName: cleanExam,
            className: input.className,
            studentId: entry.studentId,
          });
        // Permanently prune any extra duplicate records in the same bucket so duplicates can never accumulate
        for (const dupRec of matchingRecords) {
          if (dupRec.id !== id) {
            updatedMap.delete(dupRec.id);
            deletedRecordIds.push(dupRec.id);
          }
        }
        const nextRec: ExamResultRecord = {
          id,
          examName: cleanExam,
          session,
          className: input.className,
          studentId: entry.studentId,
          studentName: canonicalName,
          rollNumber: canonicalRoll,
          subjects: baseSubjects.slice(0, 15),
          ...(remainingClearedKeys.length > 0 ? { clearedSubjectKeys: remainingClearedKeys } : {}),
          totalMarks: summary.totalMarks,
          obtainedTotal: summary.obtainedTotal,
          gpa: summary.gpa,
          letterGrade: summary.letterGrade,
          published: false,
          enteredBy: authUser.uid,
          schoolId: SCHOOL_ID,
          updatedAt: nowIso,
        };
        updatedMap.set(id, nextRec);
        recordsToPersist.push({ record: nextRec, isUpdate: Boolean(existing) });
      }

      // Remove/clear subject marks for students marked Absent / Not Attempted (never save as 0)
      let optimisticClearedCount = 0;
      for (const stuId of clearIds) {
        if (savedStudentIdSet.has(stuId)) continue;
        const matchingRecords = effectiveResults.filter(
          (r) => r.studentId === stuId && isSameExamBucket(r, targetBucket, session)
        );
        if (matchingRecords.length === 0) continue;
        const mergedSubjects = mergeSubjectMarksList(
          matchingRecords.map((m) => m.subjects || []),
          markSystem.gradeScale
        );
        const remainingSubjects = mergedSubjects.filter(
          (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) !== targetSubjectKey
        );
        if (remainingSubjects.length === mergedSubjects.length) continue;

        optimisticClearedCount += 1;
        if (remainingSubjects.length === 0) {
          for (const rec of matchingRecords) {
            updatedMap.delete(rec.id);
            deletedRecordIds.push(rec.id);
          }
        } else {
          const primaryRec = matchingRecords[0];
          for (let i = 1; i < matchingRecords.length; i += 1) {
            updatedMap.delete(matchingRecords[i].id);
            deletedRecordIds.push(matchingRecords[i].id);
          }
          const summary = calculateOverallResult(remainingSubjects, markSystem.gradeScale);
          const nextClearedKeys = Array.from(
            new Set([
              ...(primaryRec.clearedSubjectKeys || [])
                .map((k) => normalizeClearedSubjectKey(k))
                .filter(Boolean),
              targetSubjectKey,
            ])
          );
          const nextRec: ExamResultRecord = {
            ...primaryRec,
            subjects: remainingSubjects.slice(0, 15),
            clearedSubjectKeys: nextClearedKeys,
            totalMarks: summary.totalMarks,
            obtainedTotal: summary.obtainedTotal,
            gpa: summary.gpa,
            letterGrade: summary.letterGrade,
            updatedAt: nowIso,
          };
          updatedMap.set(primaryRec.id, nextRec);
          recordsToPersist.push({ record: nextRec, isUpdate: true });
        }
      }

      const optimisticList = Array.from(updatedMap.values());
      const savedResultIds = recordsToPersist
        .map((p) => String(p.record.id || '').trim())
        .filter(Boolean);
      const savedResultIdSet = new Set(savedResultIds);
      const effectiveDeletedRecordIds = Array.from(
        new Set(deletedRecordIds.filter((id) => id && !savedResultIdSet.has(id)))
      );

      // Immediately un-blacklist any saved deterministic result IDs so merge/sync NEVER drops them
      if (savedResultIds.length > 0) {
        await removeExplicitDeletionIdsLocally(savedResultIds);
      }

      const notifyBatchMarksSaved = (savedCount: number, clearedCount: number) => {
        const actorName = (currentProfile?.fullName || authUser.displayName || 'Teacher').slice(0, 100);
        const summaryParts: string[] = [];
        if (savedCount > 0) summaryParts.push(`saved marks for ${savedCount} student(s)`);
        if (clearedCount > 0) summaryParts.push(`cleared/removed ${clearedCount} absent mark(s)`);
        // Notify Admin, Headteacher & Teachers internally; NEVER notify Students/Guardians
        // until the Headteacher explicitly publishes/schedules the exam result.
        triggerNotification({
          title: `Mark Entry Updated (Pending Publication): Class ${input.className} — ${official.name}`,
          message: `${actorName} ${summaryParts.join(' and ')} in ${subjectCode} - ${official.name} for Class ${input.className} (${cleanExam}, ${session}).`,
          type: 'result',
          targetRoles: ['headteacher', 'admin', 'teacher'],
          actionTab: 'results',
          referenceId: `${input.className}_${cleanExam}_${subjectCode}`,
          relatedEntityType: 'result',
        });
      };

      if (isMobileMode) {
        // Atomic single-write commit to shared React state + unified localStorage/IndexedDB cache
        if (effectiveDeletedRecordIds.length > 0) {
          void recordExplicitDeletionLocally(effectiveDeletedRecordIds);
        }
        setResults(optimisticList);
        await persistResultsLocally(optimisticList);

        const res = await runSchoolActionApi<{
          ok: boolean;
          updatedCount: number;
          clearedCount?: number;
          deletedIds?: string[];
          records?: ExamResultRecord[];
        }>('saveSubjectMarksBatch', {
          examName: cleanExam,
          session,
          className: input.className,
          subjectCode,
          subject: official.name,
          fullMarks: input.fullMarks,
          passMarks: input.passMarks,
          writtenFull: input.writtenFull,
          oralFull: input.oralFull,
          practicalFull: input.practicalFull,
          entries: allowedEntries,
          ...(clearIds.length > 0 ? { clearStudentIds: clearIds } : {}),
        });

        const serverRecords = Array.isArray(res.records)
          ? res.records.filter((r): r is ExamResultRecord => Boolean(r?.id))
          : [];
        const allSavedIds = Array.from(
          new Set([
            ...savedResultIds,
            ...serverRecords.map((r) => String(r.id || '').trim()).filter(Boolean),
          ])
        );
        const allSavedIdSet = new Set(allSavedIds);
        if (allSavedIds.length > 0) {
          await removeExplicitDeletionIdsLocally(allSavedIds);
        }

        const serverDeletedIds = Array.isArray(res.deletedIds) ? res.deletedIds : [];
        const allDeletedIds = Array.from(
          new Set(
            [...effectiveDeletedRecordIds, ...serverDeletedIds].filter(
              (id) => id && !allSavedIdSet.has(id)
            )
          )
        );
        if (allDeletedIds.length > 0) {
          void recordExplicitDeletionLocally(allDeletedIds);
        }

        const deletedForMerge = new Set(allDeletedIds);
        // Non-destructively merge server response onto our complete optimistic batch so NO student row can ever be dropped
        const mergedAfterServer = mergeExamResultLists(
          serverRecords,
          optimisticList,
          markSystem.gradeScale,
          deletedForMerge
        );
        setResults(mergedAfterServer);
        await persistResultsLocally(mergedAfterServer);
        mirrorMergedSnapshotToLocalAuthStore({ results: mergedAfterServer });

        const existingSnap = getLocalSchoolSnapshotSync();
        if (existingSnap) {
          const { savedAt: _savedAt, ...snapRest } = existingSnap;
          await persistSchoolSnapshotLocally({
            ...snapRest,
            results: mergedAfterServer,
          });
        }

        setGdrivePendingSync(true);
        try {
          await refreshServerState();
          // Guarantee freshly committed batch records remain intact in React state even if a stale refresh raced
          setResults((prev) =>
            mergeExamResultLists(mergedAfterServer, prev, markSystem.gradeScale, deletedForMerge)
          );
        } catch {
          // Local state + storage already committed atomically
        }
        const savedCount = allowedEntries.length;
        const clearedCount = res.clearedCount ?? optimisticClearedCount;
        notifyBatchMarksSaved(savedCount, clearedCount);
        const toastMsg =
          savedCount > 0 && clearedCount > 0
            ? `Updated! Saved ${savedCount} and cleared ${clearedCount} mark(s) in ${subjectCode} - ${official.name}.`
            : clearedCount > 0
              ? `Cleared ${clearedCount} absent/unattempted mark${clearedCount > 1 ? 's' : ''} in ${subjectCode} - ${official.name}. Totals & GPA recalculated.`
              : `Saved successfully! ${subjectCode} - ${official.name} marks saved for ${savedCount} student${savedCount > 1 ? 's' : ''} in Class ${input.className}.`;
        pushToast('success', toastMsg);
        return savedCount + clearedCount;
      }

      // Firestore mode: prepare ALL atomic `/marks/{markId}` and `/results/{resultId}` payloads first,
      // then commit them in atomic Firestore `writeBatch` chunks while guarding live onSnapshot listeners
      // so partial mid-write snapshots can NEVER overwrite or drop other students' rows.
      const examBucketKey = normalizeExamKey(cleanExam).slice(0, 64) || 'exam';
      const existingAtomicById = new Map<string, SubjectMarkCloudDoc>();
      atomicMarks.forEach((m) => existingAtomicById.set(m.id, m));

      const nextAtomicMap = new Map<string, SubjectMarkCloudDoc>(existingAtomicById);
      const atomicCreatesOrUpdates: Array<{
        markId: string;
        createPayload: Record<string, unknown>;
        updatePayload: Record<string, unknown>;
      }> = [];

      for (const entry of allowedEntries) {
        const activeStudentProfile = canonicalStudents.find((s) => s.id === entry.studentId);
        const canonicalName = (activeStudentProfile?.fullName || entry.studentName || 'Student').slice(0, 120);
        const canonicalRoll = (activeStudentProfile?.rollNumber || entry.rollNumber || '').slice(0, 30);
        const safeFull = Math.max(1, parseSafeMarkNumber(input.fullMarks) ?? 100);
        const parsedPass = parseSafeMarkNumber(input.passMarks);
        const safePass =
          parsedPass !== null ? Math.min(safeFull, parsedPass) : Math.round((safeFull * 33) / 100);
        const wNum = parseSafeMarkNumber(entry.writtenMarks);
        const oNum = parseSafeMarkNumber(entry.oralMarks);
        const pNum = parseSafeMarkNumber(entry.practicalMarks);
        const rawObt = parseSafeMarkNumber(entry.obtainedMarks);
        const hasComp = wNum !== null || oNum !== null || pNum !== null;
        const compSum = (wNum ?? 0) + (oNum ?? 0) + (pNum ?? 0);
        const safeObtained = hasComp
          ? compSum > 0
            ? Math.max(0, Math.min(safeFull, compSum))
            : rawObt !== null && rawObt > 0
              ? Math.max(0, Math.min(safeFull, rawObt))
              : 0
          : rawObt !== null
            ? Math.max(0, Math.min(safeFull, rawObt))
            : 0;
        const computedGrade = scoreToGrade(safeObtained, safeFull, safePass, markSystem.gradeScale);

        const markId = buildDeterministicMarkDocId({
          session,
          examName: cleanExam,
          className: input.className,
          studentId: entry.studentId,
          subject: official.name,
          subjectCode,
          subjectId: targetSubjectKey,
        });
        const optionalNumbers: Record<string, number> = {};
        if (typeof input.writtenFull === 'number' && Number.isFinite(input.writtenFull)) {
          optionalNumbers.writtenFull = input.writtenFull;
        }
        if (typeof input.oralFull === 'number' && Number.isFinite(input.oralFull)) {
          optionalNumbers.oralFull = input.oralFull;
        }
        if (typeof input.practicalFull === 'number' && Number.isFinite(input.practicalFull)) {
          optionalNumbers.practicalFull = input.practicalFull;
        }
        if (wNum !== null) {
          optionalNumbers.writtenMarks = wNum;
        }
        if (oNum !== null) {
          optionalNumbers.oralMarks = oNum;
        }
        if (pNum !== null) {
          optionalNumbers.practicalMarks = pNum;
        }

        const updatePayload: Record<string, unknown> = {
          examName: cleanExam,
          studentName: canonicalName,
          rollNumber: canonicalRoll,
          subjectCode,
          subject: official.name.slice(0, 100),
          fullMarks: safeFull,
          passMarks: safePass,
          ...optionalNumbers,
          obtainedMarks: safeObtained,
          grade: String(computedGrade.grade || 'F').slice(0, 10),
          gpa: Number(computedGrade.gpa),
          enteredBy: authUser.uid,
          updatedAt: serverTimestamp(),
        };

        const createPayload: Record<string, unknown> = {
          session,
          examKey: examBucketKey,
          className: input.className,
          studentId: entry.studentId,
          subjectKey: targetSubjectKey.slice(0, 80),
          ...updatePayload,
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
        };

        nextAtomicMap.set(markId, {
          id: markId,
          session,
          examKey: examBucketKey,
          examName: cleanExam,
          className: input.className,
          studentId: entry.studentId,
          studentName: canonicalName,
          rollNumber: canonicalRoll,
          subjectKey: targetSubjectKey.slice(0, 80),
          subjectCode,
          subject: official.name.slice(0, 100),
          fullMarks: safeFull,
          passMarks: safePass,
          ...optionalNumbers,
          obtainedMarks: safeObtained,
          grade: String(computedGrade.grade || 'F').slice(0, 10),
          gpa: Number(computedGrade.gpa),
          enteredBy: authUser.uid,
          schoolId: SCHOOL_ID,
          updatedAt: nowIso,
        });

        atomicCreatesOrUpdates.push({
          markId,
          createPayload,
          updatePayload,
        });
      }

      const atomicMarkIdsToDelete: string[] = [];
      for (const stuId of clearIds) {
        if (savedStudentIdSet.has(stuId)) continue;
        const markId = buildDeterministicMarkDocId({
          session,
          examName: cleanExam,
          className: input.className,
          studentId: stuId,
          subject: official.name,
          subjectCode,
          subjectId: targetSubjectKey,
        });
        atomicMarkIdsToDelete.push(markId);
        nextAtomicMap.delete(markId);
      }

      const savedMarkIds = atomicCreatesOrUpdates.map((item) => item.markId);
      if (savedMarkIds.length > 0) {
        await removeExplicitDeletionIdsLocally(savedMarkIds);
      }
      if (effectiveDeletedRecordIds.length > 0) {
        void recordExplicitDeletionLocally(effectiveDeletedRecordIds);
      }

      // Single atomic optimistic commit to React state + local persistence BEFORE cloud write
      const nextAtomicList = Array.from(nextAtomicMap.values());
      setAtomicMarks(nextAtomicList);
      setResults(optimisticList);
      await persistResultsLocally(optimisticList);

      marksBatchWriteInFlightRef.current = true;
      try {
        // Pre-fetch remote doc existence in parallel so every batch write uses the exact
        // rule-compliant create vs update payload and merges any concurrent remote subjects.
        const [remoteMarkSnaps, remoteResultSnaps] = await Promise.all([
          Promise.all(
            atomicCreatesOrUpdates.map((item) =>
              getDoc(doc(db, 'marks', item.markId)).catch(() => null)
            )
          ),
          Promise.all(
            recordsToPersist.map(({ record }) =>
              getDoc(doc(db, 'results', record.id)).catch(() => null)
            )
          ),
        ]);

        const applyBatchOps = async (ops: Array<(batch: ReturnType<typeof writeBatch>) => void>) => {
          const CHUNK_SIZE = 380;
          for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
            const chunk = ops.slice(i, i + CHUNK_SIZE);
            const batch = writeBatch(db);
            for (const op of chunk) op(batch);
            await batch.commit();
          }
        };

        const batchOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

        atomicCreatesOrUpdates.forEach((item, idx) => {
          const markRef = doc(db, 'marks', item.markId);
          const remoteSnap = remoteMarkSnaps[idx];
          if (remoteSnap && remoteSnap.exists()) {
            batchOps.push((batch) => batch.set(markRef, item.updatePayload, { merge: true }));
          } else {
            batchOps.push((batch) => batch.set(markRef, item.createPayload));
          }
        });

        for (const delMarkId of atomicMarkIdsToDelete) {
          const delRef = doc(db, 'marks', delMarkId);
          batchOps.push((batch) => batch.delete(delRef));
        }

        for (const delId of effectiveDeletedRecordIds) {
          const delResRef = doc(db, 'results', delId);
          batchOps.push((batch) => batch.delete(delResRef));
        }

        recordsToPersist.forEach(({ record }, idx) => {
          const resultRef = doc(db, 'results', record.id);
          const remoteSnap = remoteResultSnaps[idx];
          if (remoteSnap && remoteSnap.exists()) {
            const remoteData = remoteSnap.data() as Partial<ExamResultRecord>;
            const remoteSubjects = Array.isArray(remoteData.subjects) ? remoteData.subjects : [];
            const clearedSet = new Set(
              (record.clearedSubjectKeys || [])
                .map((k) => normalizeClearedSubjectKey(k))
                .filter(Boolean)
            );
            const mergedSubjects = mergeSubjectMarksList(
              [remoteSubjects, record.subjects],
              markSystem.gradeScale
            ).filter(
              (s) => !clearedSet.has(normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId))
            );
            const mergedSummary = calculateOverallResult(mergedSubjects, markSystem.gradeScale);
            const mergedCleared = Array.from(
              new Set([
                ...(Array.isArray(remoteData.clearedSubjectKeys)
                  ? remoteData.clearedSubjectKeys.map((k) => normalizeClearedSubjectKey(k))
                  : []),
                ...Array.from(clearedSet),
              ])
            ).filter(
              (k) =>
                Boolean(k) &&
                !mergedSubjects.some(
                  (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === k
                )
            );
            const finalMergedRecord: ExamResultRecord = {
              ...record,
              subjects: mergedSubjects.slice(0, 15),
              ...(mergedCleared.length > 0
                ? { clearedSubjectKeys: mergedCleared }
                : { clearedSubjectKeys: undefined }),
              totalMarks: mergedSummary.totalMarks,
              obtainedTotal: mergedSummary.obtainedTotal,
              gpa: mergedSummary.gpa,
              letterGrade: mergedSummary.letterGrade,
              published: Boolean(remoteData.published ?? record.published ?? false),
              updatedAt: nowIso,
            };
            updatedMap.set(record.id, finalMergedRecord);
            batchOps.push((batch) =>
              batch.set(
                resultRef,
                {
                  subjects: finalMergedRecord.subjects,
                  clearedSubjectKeys: mergedCleared,
                  totalMarks: finalMergedRecord.totalMarks,
                  obtainedTotal: finalMergedRecord.obtainedTotal,
                  gpa: finalMergedRecord.gpa,
                  letterGrade: finalMergedRecord.letterGrade,
                  published: finalMergedRecord.published,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              )
            );
          } else {
            batchOps.push((batch) =>
              batch.set(resultRef, {
                examName: record.examName,
                session: record.session,
                className: record.className,
                studentId: record.studentId,
                studentName: record.studentName,
                rollNumber: record.rollNumber,
                subjects: record.subjects,
                clearedSubjectKeys: record.clearedSubjectKeys || [],
                totalMarks: record.totalMarks,
                obtainedTotal: record.obtainedTotal,
                gpa: record.gpa,
                letterGrade: record.letterGrade,
                published: Boolean(record.published ?? false),
                enteredBy: authUser.uid,
                schoolId: SCHOOL_ID,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
        });

        try {
          await applyBatchOps(batchOps);
        } catch (batchErr) {
          handleFirestoreError(
            batchErr,
            OperationType.WRITE,
            `marks+results batch (${recordsToPersist.length} students)`
          );
        }

        // Non-blocking cleanup of obsolete marksheet snapshots for removed duplicate results
        for (const delId of effectiveDeletedRecordIds) {
          void deleteDoc(doc(db, 'marksheetSnapshots', delId)).catch(() => {});
        }
      } finally {
        marksBatchWriteInFlightRef.current = false;
      }

      const nextList = Array.from(updatedMap.values());
      setAtomicMarks(nextAtomicList);
      setResults(nextList);
      await persistResultsLocally(nextList);
      const existingSnap = getLocalSchoolSnapshotSync();
      if (existingSnap) {
        const { savedAt: _savedAt, ...snapRest } = existingSnap;
        await persistSchoolSnapshotLocally({
          ...snapRest,
          results: nextList,
        });
      }
      setGdrivePendingSync(true);
      // Sync verifiable marksheet snapshots for the entire class/exam bucket so updated marks & peer Merit Ranks stay in sync
      const bucketRecords = nextList.filter((r) => isSameExamBucket(r, targetBucket, session));
      const mergedPeers = mergeAndRecalculateTabulationResults(
        bucketRecords.length > 0 ? bucketRecords : recordsToPersist.map((p) => p.record),
        markSystem.gradeScale,
        students
      );
      const activePeers = mergedPeers.filter((p) => {
        const stu = students.find((s) => s.id === p.studentId);
        return !stu || stu.status !== 'left';
      });
      const rankedPeers = [...activePeers].sort(compareStudentsByMerit);
      const snapshotTargets = new Map<string, ExamResultRecord>();
      for (const { record } of recordsToPersist) {
        snapshotTargets.set(record.id, record);
      }
      for (const peer of rankedPeers) {
        if (peer.id) snapshotTargets.set(peer.id, peer);
      }
      for (const record of snapshotTargets.values()) {
        const student = students.find((s) => s.id === record.studentId);
        const rankIdx = rankedPeers.findIndex(
          (p) => p.id === record.id || (p.studentId && p.studentId === record.studentId)
        );
        try {
          await setDoc(doc(db, 'marksheetSnapshots', record.id), {
            examName: record.examName.slice(0, 120),
            session: (record.session || settings.academicSession || '2026').slice(0, 32),
            className: record.className.slice(0, 40),
            studentId: record.studentId.slice(0, 128),
            studentName: (student?.fullName || record.studentName).slice(0, 120),
            studentNameBn: (student?.fullNameBn || '').slice(0, 160),
            fatherName: (student?.fatherName || '').slice(0, 120),
            fatherNameBn: (student?.fatherNameBn || '').slice(0, 160),
            motherName: (student?.motherName || '').slice(0, 120),
            motherNameBn: (student?.motherNameBn || '').slice(0, 160),
            rollNumber: record.rollNumber.slice(0, 30),
            section: (student?.section || 'A').slice(0, 20),
            studentAvatarUrl: (student?.avatarUrl || '').slice(0, 350000),
            subjects: record.subjects.slice(0, 15),
            totalMarks: Number(record.totalMarks),
            obtainedTotal: Number(record.obtainedTotal),
            gpa: Number(record.gpa),
            letterGrade: record.letterGrade.slice(0, 10),
            ...(rankIdx >= 0 && isMeritEligiblePassed(rankedPeers[rankIdx])
              ? { meritRank: rankIdx + 1 }
              : {}),
            classTotalStudents: rankedPeers.length,
            schoolName: (settings.schoolName || 'Council Collegiate School and College').slice(0, 140),
            schoolNameBn: (settings.schoolNameBn || '').slice(0, 180),
            eiin: (settings.eiin || '').slice(0, 32),
            address: (settings.address || '').slice(0, 240),
            schoolLogoUrl: resolveSchoolLogoUrl(settings.schoolLogoUrl).slice(0, 350000),
            headteacherName: (settings.headteacherName || '').slice(0, 120),
            headteacherNameBn: (settings.headteacherNameBn || '').slice(0, 120),
            headteacherSignature: (settings.headteacherSignature || '').slice(0, 120000),
            issuedAt: new Date().toISOString(),
            schoolId: SCHOOL_ID,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking snapshot sync
        }
      }
      const savedCount = allowedEntries.length;
      const clearedCount = optimisticClearedCount;
      notifyBatchMarksSaved(savedCount, clearedCount);
      const toastMsg =
        savedCount > 0 && clearedCount > 0
          ? `Updated! Saved ${savedCount} and cleared ${clearedCount} mark(s) in ${subjectCode} - ${official.name}.`
          : clearedCount > 0
            ? `Cleared ${clearedCount} absent/unattempted mark${clearedCount > 1 ? 's' : ''} in ${subjectCode} - ${official.name}. Totals & GPA recalculated.`
            : `Saved ${subjectCode} - ${official.name} marks for ${savedCount} student${savedCount > 1 ? 's' : ''} in Class ${input.className}`;
      pushToast('success', toastMsg);
      return savedCount + clearedCount;
    },
    [
      atomicMarks,
      authUser,
      canonicalStudents,
      currentProfile,
      effectiveResults,
      effectiveRole,
      isMobileMode,
      markSystem.gradeScale,
      pushToast,
      refreshServerState,
      resolveStudentTargetContacts,
      settings,
      staff,
      students,
      triggerNotification,
      uiLanguage,
    ]
  );

  const syncMarksheetSnapshot = useCallback(
    async (record: ExamResultRecord) => {
      if (isMobileMode || !authUser) return;
      if (
        actualRole !== 'headteacher' &&
        actualRole !== 'admin' &&
        actualRole !== 'assistant_headteacher' &&
        actualRole !== 'teacher'
      ) {
        return;
      }
      const student = students.find((s) => s.id === record.studentId);
      const assignedCt = resolveAssignedClassTeacher(settings, record.className, staff, users);
      const matchingPeers = results.filter((r) =>
        isSameExamBucket(r, record, settings.academicSession)
      );
      const mergedPeers = mergeAndRecalculateTabulationResults(
        matchingPeers.length > 0 ? matchingPeers : [record],
        markSystem.gradeScale,
        students
      );
      const peers = [...mergedPeers].sort(compareStudentsByMerit);
      const rankIdx = peers.findIndex(
        (p) => p.id === record.id || (p.studentId && p.studentId === record.studentId)
      );
      try {
        await setDoc(doc(db, 'marksheetSnapshots', record.id), {
          examName: record.examName.slice(0, 120),
          session: (record.session || settings.academicSession || '2026').slice(0, 32),
          className: record.className.slice(0, 40),
          studentId: record.studentId.slice(0, 128),
          studentName: (student?.fullName || record.studentName).slice(0, 120),
          studentNameBn: (student?.fullNameBn || '').slice(0, 160),
          fatherName: (student?.fatherName || '').slice(0, 120),
          fatherNameBn: (student?.fatherNameBn || '').slice(0, 160),
          motherName: (student?.motherName || '').slice(0, 120),
          motherNameBn: (student?.motherNameBn || '').slice(0, 160),
          rollNumber: record.rollNumber.slice(0, 30),
          section: (student?.section || 'A').slice(0, 20),
          studentAvatarUrl: (student?.avatarUrl || '').slice(0, 350000),
          subjects: record.subjects.slice(0, 15),
          totalMarks: Number(record.totalMarks),
          obtainedTotal: Number(record.obtainedTotal),
          gpa: Number(record.gpa),
          letterGrade: record.letterGrade.slice(0, 10),
          ...(rankIdx >= 0 && isMeritEligiblePassed(peers[rankIdx])
            ? { meritRank: rankIdx + 1 }
            : {}),
          classTotalStudents: peers.length,
          schoolName: (settings.schoolName || 'Council Collegiate School and College').slice(0, 140),
          schoolNameBn: (settings.schoolNameBn || '').slice(0, 180),
          eiin: (settings.eiin || '').slice(0, 32),
          address: (settings.address || '').slice(0, 240),
          schoolLogoUrl: resolveSchoolLogoUrl(settings.schoolLogoUrl).slice(0, 350000),
          headteacherName: (settings.headteacherName || '').slice(0, 120),
          headteacherNameBn: (settings.headteacherNameBn || '').slice(0, 120),
          headteacherSignature: (settings.headteacherSignature || '').slice(0, 120000),
          ...(assignedCt?.name ? { classTeacherName: assignedCt.name.slice(0, 120) } : {}),
          ...(assignedCt?.nameBn ? { classTeacherNameBn: assignedCt.nameBn.slice(0, 120) } : {}),
          ...(assignedCt?.signatureDataUrl
            ? { classTeacherSignature: assignedCt.signatureDataUrl.slice(0, 120000) }
            : {}),
          issuedAt: new Date().toISOString(),
          schoolId: SCHOOL_ID,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking snapshot sync
      }
    },
    [actualRole, authUser, isMobileMode, results, settings, staff, students, users]
  );

  const collectFee: SchoolContextValue['collectFee'] = useCallback(
    async (input) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error('Only Admin or Headteacher is authorized to collect student fees.');
      }
      const matchedStudent = students.find((s) => s.id === input.studentId);
      const feeSession = (input.session || settings.academicSession).slice(0, 32);
      const kindLower = (input.feeType || '').toLowerCase();
      let resolvedDiscountApplied =
        input.discountApplied !== undefined && Number.isFinite(Number(input.discountApplied))
          ? Math.max(0, Math.min(1000000, Math.round(Number(input.discountApplied))))
          : 0;
      let resolvedDiscountNote = (input.discountNote || '').trim().slice(0, 160);

      if (resolvedDiscountApplied === 0 && matchedStudent) {
        if (kindLower.includes('monthly') || kindLower.includes('tuition') || kindLower.includes('মাসিক')) {
          const monthlyInfo = getApplicableMonthlyFee(matchedStudent, settings, feeSession);
          if (monthlyInfo.discountAmount > 0) {
            resolvedDiscountApplied = monthlyInfo.discountAmount;
            if (!resolvedDiscountNote) {
              resolvedDiscountNote = (
                monthlyInfo.discountNote ||
                (monthlyInfo.discountType === 'percent'
                  ? `${monthlyInfo.discountValue}% Monthly Discount`
                  : `৳${monthlyInfo.discountAmount} Monthly Discount`)
              ).slice(0, 160);
            }
          }
        } else if (kindLower.includes('admission') || kindLower.includes('ভর্তি')) {
          const admInfo = getApplicableAdmissionFee(matchedStudent, settings, feeSession);
          const admDiscount = Math.max(0, admInfo.classDefault - admInfo.applicable);
          if (admInfo.hasCustom && admDiscount > 0) {
            resolvedDiscountApplied = admDiscount;
            if (!resolvedDiscountNote) {
              resolvedDiscountNote = 'Admission Fee Discount (DAF)';
            }
          }
        }
      }

      const notifyFeePaymentReceived = (receiptId: string, receiptNoLabel: string) => {
        const contacts = resolveStudentTargetContacts(matchedStudent);
        const purposeLabel = input.month ? `${input.feeType} (${input.month})` : input.feeType;
        triggerNotification({
          title: `Fee Payment Received: ৳${input.amount}`,
          message: `Fee Payment Received: ৳${input.amount} paid for ${purposeLabel} — ${input.studentName} (Class ${input.className}, Receipt ${receiptNoLabel}).`,
          type: 'fee',
          targetRoles: ['headteacher', 'admin'],
          targetUserIds: contacts.targetUserIds,
          targetPhones: contacts.targetPhones,
          actionTab: 'economic_account',
          referenceId: receiptId,
          relatedEntityType: 'fee',
        });
      };

      const buildNextReceiptNo = () => {
        const yearStr = feeSession.match(/\d{4}/)?.[0] || String(new Date().getFullYear());
        const prefix = `CCS-REC-${yearStr}-`;
        let maxSeq = 0;
        for (const existing of fees) {
          const rNo = String(existing.receiptNo || '');
          if (rNo.startsWith(prefix)) {
            const parsed = Number(rNo.slice(prefix.length).replace(/\D/g, ''));
            if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
          }
        }
        const nextSeq = Math.max(maxSeq + 1, fees.length + 1);
        return `${prefix}${String(nextSeq).padStart(4, '0')}`;
      };

      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok: boolean; record: FeeReceiptRecord }>(
          'collectFee',
          {
            ...input,
            studentOwnerPhone: (matchedStudent?.normalizedPhone || '').slice(0, 32),
            discountApplied: resolvedDiscountApplied,
            discountNote: resolvedDiscountNote,
          }
        );
        const createdRecord: FeeReceiptRecord = res?.record || {
          id: generateSafeId('fee'),
          receiptNo: buildNextReceiptNo(),
          studentId: input.studentId,
          studentName: input.studentName,
          studentOwnerPhone: matchedStudent?.normalizedPhone || '',
          className: input.className,
          rollNumber: input.rollNumber || '',
          feeType: input.feeType,
          month: input.month || '',
          session: feeSession,
          amount: Number(input.amount),
          ...(resolvedDiscountApplied > 0 ? { discountApplied: resolvedDiscountApplied } : {}),
          ...(resolvedDiscountNote ? { discountNote: resolvedDiscountNote } : {}),
          paymentMethod: input.paymentMethod,
          notes: input.notes || '',
          collectedBy: authUser.uid,
          collectedByName:
            currentProfile?.fullName ||
            authUser.displayName ||
            (actualRole === 'admin' ? 'Admin' : 'Md. Sohel Rana'),
          schoolId: SCHOOL_ID,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setFees((prev) => [createdRecord, ...prev.filter((f) => f.id !== createdRecord.id)]);
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        notifyFeePaymentReceived(createdRecord.id, createdRecord.receiptNo);
        pushToast('success', `Saved successfully! Receipt ${createdRecord.receiptNo} issued (৳${input.amount}).`);
        return createdRecord;
      }
      const id = generateSafeId('fee');
      const receiptNo = buildNextReceiptNo();
      const collectorName = (
        currentProfile?.fullName ||
        authUser.displayName ||
        (actualRole === 'admin' ? 'Admin' : 'Md. Sohel Rana')
      ).slice(0, 120);
      const payload = {
        receiptNo,
        studentId: input.studentId,
        studentName: input.studentName.slice(0, 120),
        studentOwnerPhone: (matchedStudent?.normalizedPhone || '').slice(0, 32),
        className: input.className.slice(0, 40),
        rollNumber: (input.rollNumber || '').slice(0, 30),
        feeType: input.feeType.slice(0, 60),
        month: (input.month || '').slice(0, 32),
        session: feeSession,
        amount: Number(input.amount),
        ...(resolvedDiscountApplied > 0 ? { discountApplied: resolvedDiscountApplied } : {}),
        ...(resolvedDiscountNote ? { discountNote: resolvedDiscountNote } : {}),
        paymentMethod: input.paymentMethod,
        notes: (input.notes || '').slice(0, 240),
        collectedBy: authUser.uid,
        collectedByName: collectorName,
        schoolId: SCHOOL_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'fees', id), payload);
        pushToast('success', `Receipt ${receiptNo} issued (৳${input.amount})`);
        notifyFeePaymentReceived(id, receiptNo);
        return { id, ...payload, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as FeeReceiptRecord;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `fees/${id}`);
      }
    },
    [
      actualRole,
      authUser,
      currentProfile?.fullName,
      fees,
      isMobileMode,
      pushToast,
      refreshServerState,
      resolveStudentTargetContacts,
      settings,
      students,
      triggerNotification,
    ]
  );

  const updateFee: SchoolContextValue['updateFee'] = useCallback(
    async (feeId, patch) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'admin') {
        throw new Error('Only Admin is authorized to edit Money Receipts.');
      }
      if (isMobileMode) {
        await runSchoolActionApi('updateFee', { feeId, ...patch });
        setFees((prev) =>
          prev.map((f) => (f.id === feeId ? { ...f, ...patch, updatedAt: new Date().toISOString() } : f))
        );
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        pushToast('success', 'Saved successfully! Money Receipt updated.');
        return;
      }
      try {
        const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (patch.feeType !== undefined) cleanPatch.feeType = patch.feeType.slice(0, 60);
        if (patch.month !== undefined) cleanPatch.month = patch.month.slice(0, 32);
        if (patch.amount !== undefined) cleanPatch.amount = Number(patch.amount);
        if (patch.paymentMethod !== undefined) cleanPatch.paymentMethod = patch.paymentMethod;
        if (patch.notes !== undefined) cleanPatch.notes = patch.notes.slice(0, 240);
        await updateDoc(doc(db, 'fees', feeId), cleanPatch);
        pushToast('success', 'Saved successfully! Money Receipt updated.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `fees/${feeId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState]
  );

  const deleteFee: SchoolContextValue['deleteFee'] = useCallback(
    async (feeId) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'admin') {
        throw new Error('Only Admin is authorized to delete Money Receipts.');
      }
      if (isMobileMode) {
        await runSchoolActionApi('deleteFee', { feeId });
        setFees((prev) => prev.filter((f) => f.id !== feeId));
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        pushToast('success', 'Money Receipt deleted permanently');
        return;
      }
      try {
        await deleteDoc(doc(db, 'fees', feeId));
        pushToast('success', 'Money Receipt deleted permanently');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `fees/${feeId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState]
  );

  const addStudentExtraDue: SchoolContextValue['addStudentExtraDue'] = useCallback(
    async (studentId, input) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error('Only Admin or Headteacher can add student due fees.');
      }
      const student = students.find((s) => s.id === studentId);
      if (!student) throw new Error('Student not found.');
      const cleanAmt = Math.max(0, Math.min(1000000, Math.round(Number(input.amount) || 0)));
      if (cleanAmt <= 0) {
        throw new Error('Please enter a valid due fee amount greater than 0.');
      }
      const cleanNote = String(input.note || '').trim().slice(0, 200) || 'Previous / Extra Due';
      const newItem: StudentExtraDueItem = {
        id: generateSafeId('due'),
        amount: cleanAmt,
        note: cleanNote,
        educationYear: (input.educationYear || settings.academicSession || '2026').slice(0, 16),
        addedBy: authUser.uid,
        addedByName: currentProfile?.fullName || authUser.displayName || 'Admin',
        addedAt: new Date().toISOString(),
      };
      const nextList = [...(student.extraDues || []), newItem].slice(0, 50);
      if (isMobileMode) {
        await runSchoolActionApi('updateStudent', {
          studentId,
          patch: { extraDues: nextList },
        });
        setStudents((prev) =>
          prev.map((s) => (s.id === studentId ? { ...s, extraDues: nextList } : s))
        );
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        pushToast('success', `Saved successfully! Due fee ৳${cleanAmt} added to ${student.fullName}.`);
        return;
      }
      try {
        await updateDoc(doc(db, 'students', studentId), {
          extraDues: nextList,
          updatedAt: serverTimestamp(),
        });
        pushToast('success', `Saved successfully! Due fee ৳${cleanAmt} added to ${student.fullName}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `students/${studentId}`);
      }
    },
    [
      actualRole,
      authUser,
      currentProfile?.fullName,
      isMobileMode,
      pushToast,
      refreshServerState,
      settings.academicSession,
      students,
    ]
  );

  const removeStudentExtraDue: SchoolContextValue['removeStudentExtraDue'] = useCallback(
    async (studentId, dueId) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'admin') {
        throw new Error('Admin approval is required to delete a student due fee entry.');
      }
      const student = students.find((s) => s.id === studentId);
      if (!student) throw new Error('Student not found.');
      const nextList = (student.extraDues || []).filter((d) => d.id !== dueId);
      if (isMobileMode) {
        await runSchoolActionApi('updateStudent', {
          studentId,
          patch: { extraDues: nextList },
        });
        setStudents((prev) =>
          prev.map((s) => (s.id === studentId ? { ...s, extraDues: nextList } : s))
        );
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        pushToast('success', 'Saved successfully! Extra due fee removed.');
        return;
      }
      try {
        await updateDoc(doc(db, 'students', studentId), {
          extraDues: nextList,
          updatedAt: serverTimestamp(),
        });
        pushToast('success', 'Extra due fee removed');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `students/${studentId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState, students]
  );

  const updateStaffMonthlySalary: SchoolContextValue['updateStaffMonthlySalary'] = useCallback(
    async (staffId, monthlySalary, salaryStartMonthInput) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'headteacher') {
        throw new Error('Only the Headteacher can set or edit teacher monthly salaries.');
      }
      const existing = staff.find((s) => s.id === staffId);
      const cleanSalary = Math.max(0, Math.min(10000000, Math.round(Number(monthlySalary) || 0)));
      const effectiveStartMonth = isValidYYYYMM(salaryStartMonthInput)
        ? salaryStartMonthInput!.trim()
        : isValidYYYYMM(existing?.salaryStartMonth)
          ? existing!.salaryStartMonth!.trim()
          : cleanSalary > 0
            ? getCurrentYYYYMM()
            : '';

      const patchPayload: Partial<StaffMember> = {
        monthlySalary: cleanSalary,
        ...(effectiveStartMonth ? { salaryStartMonth: effectiveStartMonth } : {}),
      };

      if (isMobileMode) {
        await runSchoolActionApi('updateStaff', {
          staffId,
          patch: patchPayload,
        });
        setStaff((prev) =>
          prev.map((m) =>
            m.id === staffId
              ? { ...m, ...patchPayload, updatedAt: new Date().toISOString() }
              : m
          )
        );
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state updated
        }
        pushToast(
          'success',
          effectiveStartMonth
            ? `Monthly salary set to ৳${cleanSalary.toLocaleString()} (starting ${effectiveStartMonth})`
            : `Monthly salary updated to ৳${cleanSalary.toLocaleString()}`
        );
        return;
      }
      try {
        await updateDoc(doc(db, 'staff', staffId), {
          ...patchPayload,
          updatedAt: serverTimestamp(),
        });
        pushToast(
          'success',
          effectiveStartMonth
            ? `Monthly salary set to ৳${cleanSalary.toLocaleString()} (starting ${effectiveStartMonth})`
            : `Monthly salary updated to ৳${cleanSalary.toLocaleString()}`
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `staff/${staffId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState, staff]
  );

  const markStaffResigned: SchoolContextValue['markStaffResigned'] = useCallback(
    async (staffId, resignationDate, resignationReason) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'headteacher') {
        throw new Error('Only the Headteacher can mark a teacher as resigned.');
      }
      const cleanDate = (resignationDate || '').trim();
      if (!isValidISODate(cleanDate)) {
        throw new Error('Please select a valid Resignation Date (YYYY-MM-DD).');
      }
      const member = staff.find((s) => s.id === staffId);
      if (!member) throw new Error('Teacher/Staff member not found.');
      if (member.roleType === 'headteacher') {
        const activeHeadteachers = staff.filter(
          (s) => s.roleType === 'headteacher' && s.status !== 'inactive'
        );
        if (activeHeadteachers.length <= 1) {
          throw new Error('Cannot mark the sole active Headteacher as resigned.');
        }
      }
      const cleanReason = (resignationReason || '').trim().slice(0, 240);
      const patchPayload: Partial<StaffMember> = {
        status: 'inactive',
        resignationDate: cleanDate,
        resignationReason: cleanReason,
      };
      if (isMobileMode) {
        await runSchoolActionApi('updateStaff', { staffId, patch: patchPayload });
        setStaff((prev) =>
          prev.map((m) =>
            m.id === staffId ? { ...m, ...patchPayload, updatedAt: new Date().toISOString() } : m
          )
        );
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state already updated
        }
        pushToast(
          'success',
          `${member.fullName} marked as Resigned (${cleanDate}). Monthly salary accrual frozen.`
        );
        return;
      }
      try {
        await updateDoc(doc(db, 'staff', staffId), {
          status: 'inactive',
          resignationDate: cleanDate,
          resignationReason: cleanReason,
          updatedAt: serverTimestamp(),
        });
        pushToast(
          'success',
          `${member.fullName} marked as Resigned (${cleanDate}). Monthly salary accrual frozen.`
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `staff/${staffId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState, staff]
  );

  const reactivateResignedStaff: SchoolContextValue['reactivateResignedStaff'] = useCallback(
    async (staffId) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'headteacher') {
        throw new Error('Only the Headteacher can restore a resigned teacher to active status.');
      }
      const member = staff.find((s) => s.id === staffId);
      if (!member) throw new Error('Teacher/Staff member not found.');
      const patchPayload: Partial<StaffMember> = {
        status: 'active',
        resignationDate: '',
        resignationReason: '',
      };
      if (isMobileMode) {
        await runSchoolActionApi('updateStaff', { staffId, patch: patchPayload });
        setStaff((prev) =>
          prev.map((m) =>
            m.id === staffId ? { ...m, ...patchPayload, updatedAt: new Date().toISOString() } : m
          )
        );
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state updated
        }
        pushToast('success', `${member.fullName} restored to Active status.`);
        return;
      }
      try {
        await updateDoc(doc(db, 'staff', staffId), {
          status: 'active',
          resignationDate: '',
          resignationReason: '',
          updatedAt: serverTimestamp(),
        });
        pushToast('success', `${member.fullName} restored to Active status.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `staff/${staffId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState, staff]
  );

  const recordTeacherSalary: SchoolContextValue['recordTeacherSalary'] = useCallback(
    async (input) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'headteacher') {
        throw new Error('Only the Headteacher can add or record teacher salaries, dues, or advances.');
      }
      const member = staff.find((s) => s.id === input.staffId);
      if (!member) throw new Error('Teacher/Staff member not found.');
      const cleanAmount = Math.max(0, Math.min(10000000, Math.round(Number(input.amount) || 0)));
      const cleanAdvAdj =
        input.type === 'salary_payment'
          ? Math.max(0, Math.min(10000000, Math.round(Number(input.advanceAdjusted) || 0)))
          : 0;
      if (input.type === 'salary_payment' && cleanAmount <= 0 && cleanAdvAdj <= 0) {
        throw new Error('Please enter a salary payment amount or advance adjustment greater than 0.');
      }
      if (input.type !== 'salary_payment' && cleanAmount <= 0) {
        throw new Error('Please enter an amount greater than 0.');
      }
      const successMsg =
        input.type === 'advance'
          ? `Salary advance ৳${cleanAmount.toLocaleString()} recorded for ${member.fullName}`
          : input.type === 'due_entry'
            ? `Due salary ৳${cleanAmount.toLocaleString()} added for ${member.fullName}`
            : input.type === 'due_payment'
              ? `Due payment ৳${cleanAmount.toLocaleString()} recorded for ${member.fullName}`
              : `Salary entry recorded for ${member.fullName}`;

      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok: boolean; record: TeacherSalaryTransaction }>(
          'recordTeacherSalary',
          {
            staffId: input.staffId,
            type: input.type,
            salaryMonth: input.salaryMonth,
            amount: cleanAmount,
            advanceAdjusted: cleanAdvAdj,
            paymentMethod: input.paymentMethod,
            paymentDate: input.paymentDate || getTodayISO(),
            notes: input.notes || '',
          }
        );
        await refreshServerState();
        pushToast('success', successMsg);
        return res.record;
      }
      const id = generateSafeId('sal');
      const matchedUser = findLinkedUserForStaff(member, users);
      const payload = {
        staffId: member.id,
        staffName: member.fullName.slice(0, 120),
        staffNameBn: (member.fullNameBn || '').slice(0, 160),
        staffDesignation: (member.designation || '').slice(0, 100),
        staffNormalizedPhone: (member.normalizedPhone || '').slice(0, 32),
        staffUserId: matchedUser ? matchedUser.uid.slice(0, 128) : '',
        type: input.type,
        salaryMonth: input.salaryMonth.slice(0, 10),
        amount: cleanAmount,
        advanceAdjusted: cleanAdvAdj,
        paymentMethod: input.paymentMethod,
        paymentDate: (input.paymentDate || getTodayISO()).slice(0, 16),
        notes: (input.notes || '').trim().slice(0, 300),
        recordedBy: authUser.uid,
        recordedByName: (currentProfile?.fullName || authUser.displayName || 'Admin').slice(0, 120),
        schoolId: SCHOOL_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'teacherSalaries', id), payload);
        pushToast('success', successMsg);
        return {
          id,
          ...payload,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as TeacherSalaryTransaction;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `teacherSalaries/${id}`);
      }
    },
    [actualRole, authUser, currentProfile?.fullName, isMobileMode, pushToast, refreshServerState, staff, users]
  );

  const deleteTeacherSalary: SchoolContextValue['deleteTeacherSalary'] = useCallback(
    async (salaryId) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'headteacher' && actualRole !== 'admin') {
        throw new Error('Only Admin or Headteacher can delete salary entries.');
      }
      if (isMobileMode) {
        await runSchoolActionApi('deleteTeacherSalary', { salaryId });
        await refreshServerState();
        pushToast('success', 'Salary transaction deleted');
        return;
      }
      try {
        await deleteDoc(doc(db, 'teacherSalaries', salaryId));
        pushToast('success', 'Salary transaction deleted');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teacherSalaries/${salaryId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState]
  );

  const addSchoolExpense: SchoolContextValue['addSchoolExpense'] = useCallback(
    async (input) => {
      if (!authUser) throw new Error('Not signed in');
      if (input.category === 'teacher_salary' && actualRole !== 'headteacher') {
        throw new Error('Only the Headteacher can record teacher salary payments.');
      }
      if (actualRole !== 'headteacher' && actualRole !== 'admin' && actualRole !== 'accountant') {
        throw new Error('Only Headteacher, Admin, or Accountant can record school expenses.');
      }
      const cleanAmount = Math.max(0, Math.min(10000000, Math.round(Number(input.amount) || 0)));
      if (cleanAmount <= 0) {
        throw new Error('Please enter a valid expense amount greater than 0.');
      }
      const defaultTitle =
        input.category === 'teacher_salary'
          ? input.recipientName
            ? `Teacher Salary - ${input.recipientName}`
            : 'Teacher Salary'
          : input.category === 'school_rent'
            ? 'School Rent'
            : 'Voucher Expense';
      const cleanTitle = (input.title || defaultTitle).trim().slice(0, 160) || defaultTitle;
      const cleanDate = (input.expenseDate || getTodayISO()).trim().slice(0, 16);
      const cleanMethod: SchoolExpenseRecord['paymentMethod'] = (
        ['Cash', 'bKash', 'Nagad', 'Bank'].includes(input.paymentMethod) ? input.paymentMethod : 'Cash'
      ) as SchoolExpenseRecord['paymentMethod'];
      const cleanRecipient = (input.recipientName || '').trim().slice(0, 120);
      const cleanStaffId = (input.staffId || '').trim().slice(0, 128);
      const cleanPeriodMonth = (input.periodMonth || '').trim().slice(0, 32);
      const cleanNotes = (input.notes || '').trim().slice(0, 300);
      const cleanLinkedSalaryId = (input.linkedSalaryId || '').trim().slice(0, 128);
      const recorderName = (currentProfile?.fullName || authUser.displayName || 'Admin').slice(0, 120);

      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok: boolean; record: SchoolExpenseRecord }>(
          'addSchoolExpense',
          {
            category: input.category,
            title: cleanTitle,
            recipientName: cleanRecipient,
            staffId: cleanStaffId,
            periodMonth: cleanPeriodMonth,
            expenseDate: cleanDate,
            amount: cleanAmount,
            paymentMethod: cleanMethod,
            notes: cleanNotes,
            linkedSalaryId: cleanLinkedSalaryId,
          }
        );
        const createdRecord: SchoolExpenseRecord = res?.record || {
          id: generateSafeId('exp'),
          category: input.category,
          title: cleanTitle,
          ...(cleanRecipient ? { recipientName: cleanRecipient } : {}),
          ...(cleanStaffId ? { staffId: cleanStaffId } : {}),
          ...(cleanPeriodMonth ? { periodMonth: cleanPeriodMonth } : {}),
          expenseDate: cleanDate,
          amount: cleanAmount,
          paymentMethod: cleanMethod,
          ...(cleanNotes ? { notes: cleanNotes } : {}),
          ...(cleanLinkedSalaryId ? { linkedSalaryId: cleanLinkedSalaryId } : {}),
          recordedBy: authUser.uid,
          recordedByName: recorderName,
          schoolId: SCHOOL_ID,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setSchoolExpenses((prev) => [createdRecord, ...prev.filter((e) => e.id !== createdRecord.id)]);
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state + storage already committed
        }
        pushToast('success', `Expense saved (৳${cleanAmount.toLocaleString()})`);
        return createdRecord;
      }

      const id = generateSafeId('exp');
      const payload = {
        category: input.category,
        title: cleanTitle,
        ...(cleanRecipient ? { recipientName: cleanRecipient } : {}),
        ...(cleanStaffId ? { staffId: cleanStaffId } : {}),
        ...(cleanPeriodMonth ? { periodMonth: cleanPeriodMonth } : {}),
        expenseDate: cleanDate,
        amount: cleanAmount,
        paymentMethod: cleanMethod,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        ...(cleanLinkedSalaryId ? { linkedSalaryId: cleanLinkedSalaryId } : {}),
        recordedBy: authUser.uid,
        recordedByName: recorderName,
        schoolId: SCHOOL_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'schoolExpenses', id), payload);
        pushToast('success', `Expense saved (৳${cleanAmount.toLocaleString()})`);
        return {
          id,
          ...payload,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as SchoolExpenseRecord;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `schoolExpenses/${id}`);
      }
    },
    [actualRole, authUser, currentProfile?.fullName, isMobileMode, pushToast, refreshServerState]
  );

  const updateSchoolExpense: SchoolContextValue['updateSchoolExpense'] = useCallback(
    async (expenseId, patch) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'headteacher' && actualRole !== 'admin' && actualRole !== 'accountant') {
        throw new Error('Only Headteacher, Admin, or Accountant can update school expenses.');
      }
      const existing = schoolExpenses.find((e) => e.id === expenseId);
      const nextPatch: Record<string, unknown> = {};
      if (patch.category !== undefined) nextPatch.category = patch.category;
      if (patch.title !== undefined) {
        const t = patch.title.trim().slice(0, 160);
        if (t) nextPatch.title = t;
      }
      if (patch.recipientName !== undefined) nextPatch.recipientName = patch.recipientName.trim().slice(0, 120);
      if (patch.staffId !== undefined) nextPatch.staffId = patch.staffId.trim().slice(0, 128);
      if (patch.periodMonth !== undefined) nextPatch.periodMonth = patch.periodMonth.trim().slice(0, 32);
      if (patch.expenseDate !== undefined) nextPatch.expenseDate = patch.expenseDate.trim().slice(0, 16);
      if (patch.amount !== undefined) {
        const amt = Math.max(1, Math.min(10000000, Math.round(Number(patch.amount) || 0)));
        nextPatch.amount = amt;
      }
      if (patch.paymentMethod !== undefined) nextPatch.paymentMethod = patch.paymentMethod;
      if (patch.notes !== undefined) nextPatch.notes = patch.notes.trim().slice(0, 300);

      if (isMobileMode) {
        await runSchoolActionApi('updateSchoolExpense', { expenseId, patch: nextPatch });
        setSchoolExpenses((prev) =>
          prev.map((e) =>
            e.id === expenseId
              ? { ...e, ...(nextPatch as Partial<SchoolExpenseRecord>), updatedAt: new Date().toISOString() }
              : e
          )
        );
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state already updated
        }
        pushToast('success', 'Expense updated');
        return;
      }

      if (!existing) throw new Error('Expense record not found');
      try {
        await updateDoc(doc(db, 'schoolExpenses', expenseId), {
          ...nextPatch,
          updatedAt: serverTimestamp(),
        });
        pushToast('success', 'Expense updated');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `schoolExpenses/${expenseId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState, schoolExpenses]
  );

  const deleteSchoolExpense: SchoolContextValue['deleteSchoolExpense'] = useCallback(
    async (expenseId) => {
      if (!authUser) throw new Error('Not signed in');
      if (actualRole !== 'admin') {
        throw new Error('Only Admin is authorized to permanently delete school expenses after approval.');
      }
      if (isMobileMode) {
        await runSchoolActionApi('deleteSchoolExpense', { expenseId });
        setSchoolExpenses((prev) => prev.filter((e) => e.id !== expenseId));
        setGdrivePendingSync(true);
        try {
          await refreshServerState();
        } catch {
          // Local state already updated
        }
        pushToast('success', 'Expense deleted');
        return;
      }
      try {
        await deleteDoc(doc(db, 'schoolExpenses', expenseId));
        pushToast('success', 'Expense deleted');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `schoolExpenses/${expenseId}`);
      }
    },
    [actualRole, authUser, isMobileMode, pushToast, refreshServerState]
  );

  const submitLeave: SchoolContextValue['submitLeave'] = useCallback(
    async (input) => {
      if (!authUser) return;
      const applicantName = (currentProfile?.fullName || authUser.displayName || 'Staff Member').slice(0, 120);
      const roleLabel = actualRole.replace(/_/g, ' ');
      const dateRange = `${formatDateDMY(input.startDate, 'en')} to ${formatDateDMY(input.endDate, 'en')}`;
      if (isMobileMode) {
        const res = await runSchoolActionApi<{ ok?: boolean; id?: string }>('submitLeave', { ...input });
        await refreshServerState();
        triggerNotification({
          title: `New Leave Request from ${applicantName}`,
          message: `New Leave Request from ${applicantName} (${roleLabel}) for ${dateRange} (${input.days} day(s) / ${input.hours} hr(s)).`,
          type: 'leave',
          targetRoles: ['headteacher', 'admin'],
          actionTab: 'leaves',
          referenceId: res?.id,
          relatedEntityType: 'leave',
        });
        pushToast('success', 'Leave request submitted for approval');
        return;
      }
      const id = generateSafeId('lv');
      try {
        await setDoc(doc(db, 'leaves', id), {
          applicantId: authUser.uid,
          applicantName,
          applicantRole: actualRole,
          leaveMode: input.leaveMode,
          startDate: input.startDate,
          endDate: input.endDate,
          days: Number(input.days),
          hours: Number(input.hours),
          reason: input.reason.trim().slice(0, 500),
          status: 'pending',
          schoolId: SCHOOL_ID,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushToast('success', 'Leave request submitted for approval');
        triggerNotification({
          title: `New Leave Request from ${applicantName}`,
          message: `New Leave Request from ${applicantName} (${roleLabel}) for ${dateRange} (${input.days} day(s) / ${input.hours} hr(s)).`,
          type: 'leave',
          targetRoles: ['headteacher', 'admin'],
          actionTab: 'leaves',
          referenceId: id,
          relatedEntityType: 'leave',
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `leaves/${id}`);
      }
    },
    [actualRole, authUser, currentProfile?.fullName, isMobileMode, pushToast, refreshServerState, triggerNotification]
  );

  const approveLeave = useCallback(
    async (leave: LeaveRecord) => {
      if (!authUser) return;
      const notifyApproved = () => {
        triggerNotification({
          title: 'Leave Request Approved',
          message: `Leave Request Approved by Headteacher (${formatDateDMY(leave.startDate, 'en')} to ${formatDateDMY(leave.endDate, 'en')}).`,
          type: 'leave',
          targetUserIds: leave.applicantId ? [leave.applicantId] : [],
          actionTab: 'leaves',
          referenceId: leave.id,
          relatedEntityType: 'leave',
        });
      };
      if (isMobileMode) {
        await runSchoolActionApi('approveLeave', { leaveId: leave.id });
        await refreshServerState();
        notifyApproved();
        pushToast('success', `Leave approved for ${leave.applicantName}`);
        return;
      }
      try {
        await updateDoc(doc(db, 'leaves', leave.id), {
          status: 'approved',
          approvedBy: authUser.uid,
          updatedAt: serverTimestamp(),
        });
        pushToast('success', `Leave approved for ${leave.applicantName}`);
        notifyApproved();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `leaves/${leave.id}`);
      }
    },
    [authUser, isMobileMode, pushToast, refreshServerState, triggerNotification]
  );

  const rejectAndDeleteLeave = useCallback(
    async (leave: LeaveRecord) => {
      const notifyRejected = () => {
        if (leave.applicantId && leave.applicantId !== authUser?.uid) {
          triggerNotification({
            title: 'Leave Request Rejected',
            message: `Leave Request Rejected by Headteacher (${formatDateDMY(leave.startDate, 'en')} to ${formatDateDMY(leave.endDate, 'en')}).`,
            type: 'leave',
            targetUserIds: [leave.applicantId],
            actionTab: 'leaves',
            referenceId: leave.id,
            relatedEntityType: 'leave',
          });
        }
      };
      if (isMobileMode) {
        await runSchoolActionApi('rejectAndDeleteLeave', { leaveId: leave.id });
        await refreshServerState();
        notifyRejected();
        pushToast('info', `Leave request for ${leave.applicantName} rejected and permanently deleted`);
        return;
      }
      try {
        await deleteDoc(doc(db, 'leaves', leave.id));
        notifyRejected();
        pushToast('info', `Leave request for ${leave.applicantName} rejected and permanently deleted`);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `leaves/${leave.id}`);
      }
    },
    [authUser?.uid, isMobileMode, pushToast, refreshServerState, triggerNotification]
  );

  const issueCertificate: SchoolContextValue['issueCertificate'] = useCallback(
    async (input) => {
      if (!authUser) throw new Error('Not signed in');
      const eduYear = normalizeEducationalYear(
        input.educationalYear || input.student.session || settings.academicSession,
        input.issueDate
      );
      const fixedIssueDate = getCertificateFixedIssueDateISO(eduYear);
      const includeResult = Boolean(input.includeResult && String(input.gpa || '').trim());
      const cleanGpa = includeResult ? String(input.gpa || '').trim().slice(0, 24) : '';
      const cleanExamName = includeResult ? String(input.examName || '').trim().slice(0, 120) : '';
      const rawRemarks = input.remarks.trim().slice(0, 400);
      const cleanRemarks = /[\u0980-\u09FF]/.test(rawRemarks) ? '' : rawRemarks;
      const rawG = String(input.student.gender || '').normalize('NFC').trim().toLowerCase();
      const studentGender: 'Male' | 'Female' | 'Other' | undefined = !rawG
        ? undefined
        : rawG === 'female' ||
            rawG === 'f' ||
            rawG === 'girl' ||
            rawG === 'woman' ||
            rawG.includes('female') ||
            rawG.includes('মেয়ে') ||
            rawG.includes('মেয়ে') ||
            rawG.includes('ছাত্রী') ||
            rawG.includes('মহিলা')
          ? 'Female'
          : rawG === 'other'
            ? 'Other'
            : 'Male';
      if (isMobileMode) {
        const res = await runSchoolActionApi<{
          ok: boolean;
          record: CertificateRecord;
          alreadyExists?: boolean;
        }>('issueCertificate', {
          certType: input.certType,
          studentId: input.student.id,
          studentName: input.student.fullName.trim().slice(0, 120),
          ...(input.student.fullNameBn
            ? { studentNameBn: input.student.fullNameBn.slice(0, 140) }
            : {}),
          ...(input.student.fatherName
            ? { fatherName: input.student.fatherName.trim().slice(0, 120) }
            : {}),
          ...(input.student.motherName
            ? { motherName: input.student.motherName.trim().slice(0, 120) }
            : {}),
          guardianName: input.student.guardianName.trim().slice(0, 120),
          ...(studentGender ? { studentGender } : {}),
          className: input.student.className.slice(0, 40),
          rollNumber: input.student.rollNumber.slice(0, 30),
          session: eduYear,
          issueDate: fixedIssueDate,
          includeResult,
          ...(cleanGpa ? { gpa: cleanGpa } : {}),
          ...(cleanExamName ? { examName: cleanExamName } : {}),
          remarks: cleanRemarks,
        });
        await refreshServerState();
        if (res.alreadyExists) {
          pushToast(
            'info',
            `Existing certificate retrieved (Ref: ${res.record.certificateNo}) — original reference number preserved`
          );
        } else {
          pushToast('success', `Certificate Ref: ${res.record.certificateNo} issued`);
        }
        return res.record;
      }

      // Firestore / Local mode: enforce strict duplicate prevention by
      // Student English Name + Father's Name + Mother's Name + Educational Year
      const existing = findExistingCertificateForStudent(certificates, {
        studentName: input.student.fullName,
        fatherName: input.student.fatherName,
        guardianName: input.student.guardianName,
        motherName: input.student.motherName,
        educationalYear: eduYear,
      });
      if (existing) {
        pushToast(
          'info',
          `Existing certificate retrieved (Ref: ${existing.certificateNo}) — original reference number preserved`
        );
        return existing;
      }

      const id = generateSafeId('cert');
      const certificateNo = computeNextCertificateRefNumber(certificates, eduYear);
      const payload = {
        certificateNo,
        certType: input.certType,
        studentId: input.student.id,
        studentName: input.student.fullName.trim().slice(0, 120),
        ...(input.student.fullNameBn
          ? { studentNameBn: input.student.fullNameBn.slice(0, 140) }
          : {}),
        ...(input.student.fatherName
          ? { fatherName: input.student.fatherName.trim().slice(0, 120) }
          : {}),
        ...(input.student.motherName
          ? { motherName: input.student.motherName.trim().slice(0, 120) }
          : {}),
        guardianName: input.student.guardianName.trim().slice(0, 120),
        ...(studentGender ? { studentGender } : {}),
        className: input.student.className.slice(0, 40),
        rollNumber: input.student.rollNumber.slice(0, 30),
        session: eduYear,
        issueDate: fixedIssueDate,
        includeResult,
        ...(cleanGpa ? { gpa: cleanGpa } : {}),
        ...(cleanExamName ? { examName: cleanExamName } : {}),
        remarks: cleanRemarks,
        issuedBy: authUser.uid,
        schoolId: SCHOOL_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'certificates', id), payload);
        pushToast('success', `Certificate Ref: ${certificateNo} issued`);
        return {
          id,
          ...payload,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as CertificateRecord;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `certificates/${id}`);
      }
    },
    [authUser, certificates, isMobileMode, pushToast, refreshServerState, settings.academicSession]
  );

  const markNotificationRead = useCallback(
    async (id: string) => {
      const cleanId = String(id || '').trim();
      const uid = authUserUidRef.current;
      if (!cleanId || !uid) return;

      // Immediately update per-user seenByUserIds + quota-proof seen-ID registry & React state
      const storedUpdated = markNotificationSeenInStore(cleanId, uid);
      setNotifications((prev) => {
        const patchedPrev = prev.map((n) => {
          if (n.id !== cleanId) return n;
          const prevSeen = Array.isArray(n.seenByUserIds) ? n.seenByUserIds : [];
          return {
            ...n,
            seenByUserIds: prevSeen.includes(uid) ? prevSeen : [...prevSeen, uid].slice(-500),
            ...(n.targetUid === uid ? { isRead: true } : {}),
          };
        });
        const merged = mergeNotificationLists(patchedPrev, storedUpdated);
        return areNotificationListsEquivalent(prev, merged) ? prev : merged;
      });

      if (isMobileMode) {
        setGdrivePendingSync(true);
        try {
          await runSchoolActionApi('markNotificationRead', { id: cleanId });
        } catch {
          // Local ccs_notifications + seen registry already persisted seenByUserIds
        }
        return;
      }
      try {
        await updateDoc(doc(db, 'notifications', cleanId), {
          seenByUserIds: arrayUnion(uid),
        });
      } catch {
        // Fallback: local per-user seenByUserIds + seen registry persists safely
      }
    },
    [areNotificationListsEquivalent, isMobileMode]
  );

  const markAllNotificationsRead = useCallback(
    async (targetIds?: string[]) => {
      const uid = authUserUidRef.current;
      if (!uid) return;
      const idsToMark =
        Array.isArray(targetIds) && targetIds.length > 0
          ? targetIds
          : notifications
              .filter((n) => !isNotificationSeenByUser(n, uid))
              .map((n) => n.id);

      if (idsToMark.length > 0) {
        const idSet = new Set(idsToMark);
        const storedUpdated = markAllNotificationsSeenInStore(idsToMark, uid);
        setNotifications((prev) => {
          const patchedPrev = prev.map((n) => {
            if (!idSet.has(n.id)) return n;
            const prevSeen = Array.isArray(n.seenByUserIds) ? n.seenByUserIds : [];
            return {
              ...n,
              seenByUserIds: prevSeen.includes(uid) ? prevSeen : [...prevSeen, uid].slice(-500),
              ...(n.targetUid === uid ? { isRead: true } : {}),
            };
          });
          const merged = mergeNotificationLists(patchedPrev, storedUpdated);
          return areNotificationListsEquivalent(prev, merged) ? prev : merged;
        });
      }
      pushToast('info', 'All notifications marked as read');

      if (isMobileMode) {
        if (idsToMark.length > 0) {
          setGdrivePendingSync(true);
        }
        try {
          await runSchoolActionApi('markAllNotificationsRead', { ids: idsToMark });
        } catch {
          // Local ccs_notifications + seen registry already persisted seenByUserIds
        }
        return;
      }
      for (const id of idsToMark) {
        try {
          await updateDoc(doc(db, 'notifications', id), {
            seenByUserIds: arrayUnion(uid),
          });
        } catch {
          // Fallback: local per-user seenByUserIds + seen registry persists safely
        }
      }
    },
    [areNotificationListsEquivalent, isMobileMode, notifications, pushToast]
  );

  // Keep adminApprovalRequests synchronized across tabs/events
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleApprovalEvent = (event: Event) => {
      const custom = event as CustomEvent<AdminApprovalRequest[]>;
      if (Array.isArray(custom.detail)) {
        setAdminApprovalRequests(custom.detail);
      } else {
        setAdminApprovalRequests(loadAdminApprovalRequests());
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === ADMIN_APPROVAL_STORAGE_KEY) {
        setAdminApprovalRequests(loadAdminApprovalRequests());
      }
    };
    window.addEventListener(ADMIN_APPROVAL_EVENT_NAME, handleApprovalEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(ADMIN_APPROVAL_EVENT_NAME, handleApprovalEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const submitAdminApprovalRequest: SchoolContextValue['submitAdminApprovalRequest'] = useCallback(
    async ({ actionType, targetId, details, payload }) => {
      if (!authUser) throw new Error('Not signed in');
      const isDeleteAction = isDeleteApprovalAction(actionType);
      const isHeadteacherOnlyAction = isHeadteacherOnlyApprovalAction(actionType);
      const isMarkEditAction = actionType === 'EDIT_EXAM_MARK';
      if (isDeleteAction && actualRole !== 'headteacher') {
        throw new Error(
          uiLanguage === 'bn'
            ? 'শুধুমাত্র প্রধান শিক্ষক ডিলিট অনুরোধ পাঠাতে পারবেন। অ্যাডমিন শুধুমাত্র অনুমোদন বা বাতিল করতে পারবেন।'
            : 'Only Headteacher can submit deletion requests. Admin can only approve or reject pending deletion requests.'
        );
      }
      if (isMarkEditAction && payload && payload.kind === 'EDIT_EXAM_MARK') {
        if (!payload.reason || payload.reason.trim().length < 3) {
          throw new Error(
            uiLanguage === 'bn'
              ? 'নম্বর পরিবর্তনের সুস্পষ্ট কারণ (কমপক্ষে ৩ অক্ষর) লিখতে হবে।'
              : 'A clear reason for editing marks (at least 3 characters) is required.'
          );
        }
        if (effectiveRole === 'teacher') {
          const allowedClasses = getAllowedMarkEntryClasses(
            effectiveRole,
            currentProfile,
            staff,
            settings
          );
          if (!allowedClasses.includes(payload.className)) {
            throw new Error(
              uiLanguage === 'bn'
                ? 'আপনি শুধুমাত্র আপনার নির্ধারিত শ্রেণির নম্বর পরিবর্তনের অনুরোধ পাঠাতে পারবেন।'
                : 'You can only request mark edits for your assigned class(es).'
            );
          }
        }
      }
      const requesterName =
        currentProfile?.fullName || authUser.displayName || authUser.email || 'Staff Member';
      const res = await requestAdminApproval(actionType, targetId, details, requesterName, {
        lang: uiLanguage,
        requestedByUid: authUser.uid,
        requestedByRole: actualRole,
        payload,
      });
      const created = res.request;
      if (!created) {
        throw new Error('Approval request was cancelled.');
      }

      if (isMobileMode) {
        await runSchoolActionApi('submitAdminApprovalRequest', { request: created });
        await refreshServerState();
      } else {
        try {
          await setDoc(doc(db, 'adminApprovalRequests', created.id), {
            type: created.type,
            targetId: String(created.targetId || '').slice(0, 128),
            details: String(created.details || '').slice(0, 600),
            requestedBy: String(created.requestedBy || requesterName).slice(0, 120),
            requestedByUid: authUser.uid,
            requestedByRole: actualRole,
            status: 'PENDING',
            isRead: false,
            ...(created.payload ? { payload: created.payload } : {}),
            schoolId: SCHOOL_ID,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Local storage + Google Drive sync fallback remains active
        }
      }

      setAdminApprovalRequests((prev) => {
        const next = [created, ...prev.filter((r) => r.id !== created.id)];
        saveAdminApprovalRequests(next);
        return next;
      });
      setGdrivePendingSync(true);

      const actionLabelEn = getAdminApprovalActionLabel(actionType, 'en');
      const actionLabelBn = getAdminApprovalActionLabel(actionType, 'bn');
      const isFeeOrExpenseAction =
        actionType === 'FEE_COLLECTION' ||
        actionType === 'EDIT_FEE_RECEIPT' ||
        actionType === 'DELETE_FEE_RECEIPT' ||
        actionType === 'DELETE_SCHOOL_EXPENSE';
      const isStrictAdminAction = isDeleteAction || actionType === 'EDIT_FEE_RECEIPT';
      const notifType: 'fee' | 'result' | 'account' = isMarkEditAction
        ? 'result'
        : isFeeOrExpenseAction
          ? 'fee'
          : 'account';
      const notifRelatedEntity: 'fee' | 'result' | 'user' = isMarkEditAction
        ? 'result'
        : isFeeOrExpenseAction
          ? 'fee'
          : 'user';
      const notifActionTab = isHeadteacherOnlyAction
        ? 'notifications'
        : isFeeOrExpenseAction
          ? 'economic_account'
          : actionType === 'DELETE_STUDENT'
            ? 'students'
            : 'staff';

      if (!isHeadteacherOnlyAction || !isMobileMode) {
        triggerNotification({
          title: isMarkEditAction
            ? uiLanguage === 'bn'
              ? 'নম্বর পরিবর্তনের অনুমোদন অনুরোধ'
              : 'Mark Edit Approval Request'
            : isHeadteacherOnlyAction
              ? uiLanguage === 'bn'
                ? `প্রধান শিক্ষকের অনুমোদন প্রয়োজন: ${actionLabelBn}`
                : `Headteacher Approval Required: ${actionLabelEn}`
              : uiLanguage === 'bn'
                ? `অ্যাডমিন অনুমোদন প্রয়োজন: ${actionLabelBn}`
                : `Admin Approval Required: ${actionLabelEn}`,
          message:
            uiLanguage === 'bn'
              ? `${requesterName} অনুমোদনের অনুরোধ পাঠিয়েছেন — ${details}`
              : `${requesterName} requested approval — ${details}`,
          type: notifType,
          targetUid: isHeadteacherOnlyAction ? 'headteacher' : undefined,
          targetRoles: isHeadteacherOnlyAction
            ? ['headteacher']
            : isStrictAdminAction
              ? ['admin']
              : ['admin', 'headteacher'],
          actionTab: notifActionTab,
          referenceId: created.id,
          relatedEntityType: notifRelatedEntity,
          relatedEntityId: created.id,
        });
      }

      pushToast(
        'success',
        isMarkEditAction
          ? uiLanguage === 'bn'
            ? 'নম্বর পরিবর্তনের অনুরোধটি প্রধান শিক্ষক Md. Sohel Rana-এর কাছে পাঠানো হয়েছে। অনুমোদন না হওয়া পর্যন্ত পূর্বের নম্বর অপরিবর্তিত থাকবে।'
            : 'Mark edit request sent to Headteacher Md. Sohel Rana for approval. The original mark remains unchanged until approved.'
          : isHeadteacherOnlyAction
            ? uiLanguage === 'bn'
              ? 'পরিবর্তনের অনুরোধটি প্রধান শিক্ষকের অনুমোদনের জন্য পাঠানো হয়েছে। অনুমোদন না হওয়া পর্যন্ত শিক্ষার্থীর বর্তমান তথ্য অপরিবর্তিত থাকবে।'
              : 'Edit request sent to Headteacher for approval. The student profile remains unchanged until approved.'
            : uiLanguage === 'bn'
              ? 'অনুরোধটি সফলভাবে Admin-এর কাছে অনুমোদনের জন্য পাঠানো হয়েছে।'
              : 'Request successfully sent to Admin for approval.'
      );
      return created;
    },
    [
      actualRole,
      authUser,
      currentProfile,
      effectiveRole,
      isMobileMode,
      pushToast,
      refreshServerState,
      settings,
      staff,
      triggerNotification,
      uiLanguage,
    ]
  );

  const approveAdminApprovalRequest: SchoolContextValue['approveAdminApprovalRequest'] =
    useCallback(
      async (requestId: string) => {
        if (!authUser) throw new Error('Not signed in');
        const targetReq = adminApprovalRequests.find((r) => r.id === requestId);
        if (!targetReq) {
          throw new Error('Approval request not found.');
        }
        const isHeadteacherOnlyAction = isHeadteacherOnlyApprovalAction(targetReq.type);
        const isMarkEditAction = targetReq.type === 'EDIT_EXAM_MARK';
        const isStrictAdminAction =
          targetReq.type === 'EDIT_FEE_RECEIPT' || isDeleteApprovalAction(targetReq.type);
        if (isHeadteacherOnlyAction && actualRole !== 'headteacher') {
          throw new Error(
            isMarkEditAction
              ? 'Only Headteacher Md. Sohel Rana can approve mark edit requests.'
              : 'Only the Headteacher can approve student profile edit requests.'
          );
        }
        if (isStrictAdminAction && actualRole !== 'admin') {
          throw new Error('Only Admin is authorized to approve deletion or Money Receipt edit requests.');
        }
        if (
          !isHeadteacherOnlyAction &&
          !isStrictAdminAction &&
          actualRole !== 'admin' &&
          actualRole !== 'headteacher'
        ) {
          throw new Error('Only Admin or Headteacher can approve this request.');
        }
        if (targetReq.status !== 'PENDING') {
          pushToast(
            'info',
            uiLanguage === 'bn'
              ? 'এই অনুরোধটি ইতিমধ্যেই প্রক্রিয়াকরণ করা হয়েছে।'
              : 'This request has already been processed.'
          );
          return;
        }

        let createdReceipt: FeeReceiptRecord | undefined;

        if (targetReq.type === 'EDIT_STUDENT_PROFILE') {
          if (!targetReq.payload || targetReq.payload.kind !== 'EDIT_STUDENT_PROFILE') {
            throw new Error('Student profile edit payload is missing.');
          }
          await updateStudent(targetReq.payload.studentId, targetReq.payload.proposedPatch);
        } else if (targetReq.type === 'EDIT_EXAM_MARK') {
          if (!targetReq.payload || targetReq.payload.kind !== 'EDIT_EXAM_MARK') {
            throw new Error('Mark edit payload is missing.');
          }
          const p = targetReq.payload;
          await saveSubjectMarksBatch({
            examName: p.examName,
            session: p.session,
            className: p.className,
            subjectCode: p.subjectCode,
            subject: p.subject,
            fullMarks: p.fullMarks,
            passMarks: p.passMarks,
            writtenFull: p.writtenFull,
            oralFull: p.oralFull,
            practicalFull: p.practicalFull,
            entries: [
              {
                studentId: p.studentId,
                studentName: p.studentName,
                rollNumber: p.rollNumber,
                writtenMarks: p.proposedWrittenMarks,
                oralMarks: p.proposedOralMarks,
                practicalMarks: p.proposedPracticalMarks,
                obtainedMarks: p.proposedObtainedMarks,
                grade: p.proposedGrade,
                gpa: p.proposedGpa,
              },
            ],
          });
        } else if (targetReq.type === 'FEE_COLLECTION') {
          if (!targetReq.payload || targetReq.payload.kind !== 'FEE_COLLECTION') {
            throw new Error('Fee collection payload is missing.');
          }
          createdReceipt = await collectFee({
            studentId: targetReq.payload.studentId,
            studentName: targetReq.payload.studentName,
            className: targetReq.payload.className,
            rollNumber: targetReq.payload.rollNumber,
            feeType: targetReq.payload.feeType,
            month: targetReq.payload.month,
            session: targetReq.payload.session,
            amount: targetReq.payload.amount,
            discountApplied: targetReq.payload.discountApplied,
            discountNote: targetReq.payload.discountNote,
            paymentMethod: targetReq.payload.paymentMethod,
            notes: targetReq.payload.notes,
          });
        } else if (targetReq.type === 'EDIT_FEE_RECEIPT') {
          if (!targetReq.payload || targetReq.payload.kind !== 'EDIT_FEE_RECEIPT') {
            throw new Error('Money Receipt edit payload is missing.');
          }
          await updateFee(targetReq.payload.feeId, targetReq.payload.patch);
        } else if (targetReq.type === 'DELETE_FEE_RECEIPT') {
          const targetFeeId =
            targetReq.payload && targetReq.payload.kind === 'DELETE_FEE_RECEIPT'
              ? targetReq.payload.feeId
              : targetReq.targetId;
          await deleteFee(targetFeeId);
        } else if (targetReq.type === 'DELETE_STUDENT_DUE') {
          if (!targetReq.payload || targetReq.payload.kind !== 'DELETE_STUDENT_DUE') {
            throw new Error('Student due fee deletion payload is missing.');
          }
          await removeStudentExtraDue(targetReq.payload.studentId, targetReq.payload.dueId);
        } else if (targetReq.type === 'DELETE_SCHOOL_EXPENSE') {
          const targetExpenseId =
            targetReq.payload && targetReq.payload.kind === 'DELETE_SCHOOL_EXPENSE'
              ? targetReq.payload.expenseId
              : targetReq.targetId;
          await deleteSchoolExpense(targetExpenseId);
        } else if (targetReq.type === 'DELETE_STUDENT') {
          const targetStu = students.find((s) => s.id === targetReq.targetId);
          if (targetStu) {
            await archiveStudentToStore(targetStu);
          }
        } else if (targetReq.type === 'DELETE_TEACHER') {
          const targetStaff = staff.find((m) => m.id === targetReq.targetId);
          if (targetStaff) {
            await archiveStaffToStore(targetStaff);
          }
        }

        const reviewerName =
          currentProfile?.fullName || authUser.displayName || authUser.email || 'Admin';
        const reviewedAt = new Date().toISOString();

        if (isMobileMode) {
          await runSchoolActionApi('resolveAdminApprovalRequest', {
            requestId,
            decision: 'APPROVED',
          }).catch(() => {});
          await refreshServerState();
        } else {
          await updateDoc(doc(db, 'adminApprovalRequests', requestId), {
            status: 'APPROVED',
            isRead: true,
            reviewedBy: reviewerName,
            reviewedAt,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }

        setAdminApprovalRequests((prev) => {
          const next = prev.map((r) =>
            r.id === requestId
              ? {
                  ...r,
                  status: 'APPROVED' as const,
                  isRead: true,
                  reviewedBy: reviewerName,
                  reviewedAt,
                }
              : r
          );
          saveAdminApprovalRequests(next);
          return next;
        });
        setGdrivePendingSync(true);

        const isFeeOrExpenseAction =
          targetReq.type === 'FEE_COLLECTION' ||
          targetReq.type === 'EDIT_FEE_RECEIPT' ||
          targetReq.type === 'DELETE_FEE_RECEIPT' ||
          targetReq.type === 'DELETE_STUDENT_DUE' ||
          targetReq.type === 'DELETE_SCHOOL_EXPENSE';

        if (!isHeadteacherOnlyAction || !isMobileMode) {
          triggerNotification({
            title: isMarkEditAction
              ? uiLanguage === 'bn'
                ? 'নম্বর পরিবর্তন অনুমোদিত হয়েছে'
                : 'Mark Edit Approved'
              : uiLanguage === 'bn'
                ? `অনুরোধ অনুমোদিত হয়েছে: ${getAdminApprovalActionLabel(targetReq.type, 'bn')}`
                : `Request Approved: ${getAdminApprovalActionLabel(targetReq.type, 'en')}`,
            message:
              uiLanguage === 'bn'
                ? `${reviewerName} অনুরোধটি অনুমোদন ও কার্যকর করেছেন — ${targetReq.details}`
                : `${reviewerName} approved & executed — ${targetReq.details}`,
            type: isMarkEditAction ? 'result' : isFeeOrExpenseAction ? 'fee' : 'account',
            targetUid: isHeadteacherOnlyAction ? 'headteacher' : undefined,
            targetRoles: isHeadteacherOnlyAction ? ['headteacher'] : ['admin', 'headteacher'],
            targetUserIds: targetReq.requestedByUid ? [targetReq.requestedByUid] : [],
            actionTab: isMarkEditAction
              ? 'results'
              : isFeeOrExpenseAction
                ? 'economic_account'
                : targetReq.type === 'DELETE_STUDENT' || targetReq.type === 'EDIT_STUDENT_PROFILE'
                  ? 'students'
                  : 'staff',
            referenceId: targetReq.id,
            relatedEntityType: isMarkEditAction ? 'result' : isFeeOrExpenseAction ? 'fee' : 'user',
            relatedEntityId: targetReq.id,
          });
        }

        pushToast(
          'success',
          isMarkEditAction
            ? uiLanguage === 'bn'
              ? 'নম্বর পরিবর্তন অনুমোদিত এবং সংরক্ষিত হয়েছে!'
              : 'Mark edit approved and saved successfully!'
            : isHeadteacherOnlyAction
              ? uiLanguage === 'bn'
                ? 'শিক্ষার্থীর প্রোফাইল পরিবর্তন অনুমোদিত এবং সংরক্ষিত হয়েছে!'
                : 'Student profile edit approved and committed!'
              : uiLanguage === 'bn'
                ? 'অনুরোধ অনুমোদিত এবং সফলভাবে কার্যকর করা হয়েছে!'
                : 'Approval granted and action executed successfully!'
        );

        return createdReceipt ? { receipt: createdReceipt } : undefined;
      },
      [
        actualRole,
        adminApprovalRequests,
        authUser,
        collectFee,
        currentProfile?.fullName,
        deleteFee,
        deleteSchoolExpense,
        deleteStaff,
        deleteStudent,
        isMobileMode,
        pushToast,
        refreshServerState,
        removeStudentExtraDue,
        saveSubjectMarksBatch,
        staff,
        students,
        triggerNotification,
        uiLanguage,
        updateFee,
        updateStudent,
      ]
    );

  const rejectAdminApprovalRequest: SchoolContextValue['rejectAdminApprovalRequest'] = useCallback(
    async (requestId: string) => {
      if (!authUser) throw new Error('Not signed in');
      const targetReq = adminApprovalRequests.find((r) => r.id === requestId);
      if (!targetReq) return;
      const isHeadteacherOnlyAction = isHeadteacherOnlyApprovalAction(targetReq.type);
      const isMarkEditAction = targetReq.type === 'EDIT_EXAM_MARK';
      const isStrictAdminAction =
        targetReq.type === 'EDIT_FEE_RECEIPT' || isDeleteApprovalAction(targetReq.type);
      if (isHeadteacherOnlyAction && actualRole !== 'headteacher') {
        throw new Error(
          isMarkEditAction
            ? 'Only Headteacher Md. Sohel Rana can reject mark edit requests.'
            : 'Only the Headteacher can reject student profile edit requests.'
        );
      }
      if (isStrictAdminAction && actualRole !== 'admin') {
        throw new Error('Only Admin is authorized to reject deletion or Money Receipt edit requests.');
      }
      if (
        !isHeadteacherOnlyAction &&
        !isStrictAdminAction &&
        actualRole !== 'admin' &&
        actualRole !== 'headteacher'
      ) {
        throw new Error('Only Admin or Headteacher can reject this request.');
      }

      const reviewerName =
        currentProfile?.fullName || authUser.displayName || authUser.email || 'Admin';
      const reviewedAt = new Date().toISOString();

      if (isMobileMode) {
        await runSchoolActionApi('resolveAdminApprovalRequest', {
          requestId,
          decision: 'REJECTED',
        }).catch(() => {});
        await refreshServerState();
      } else {
        await updateDoc(doc(db, 'adminApprovalRequests', requestId), {
          status: 'REJECTED',
          isRead: true,
          reviewedBy: reviewerName,
          reviewedAt,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      setAdminApprovalRequests((prev) => {
        const next = prev.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: 'REJECTED' as const,
                isRead: true,
                reviewedBy: reviewerName,
                reviewedAt,
              }
            : r
        );
        saveAdminApprovalRequests(next);
        return next;
      });
      setGdrivePendingSync(true);

      const isFeeOrExpenseAction =
        targetReq.type === 'FEE_COLLECTION' ||
        targetReq.type === 'EDIT_FEE_RECEIPT' ||
        targetReq.type === 'DELETE_FEE_RECEIPT' ||
        targetReq.type === 'DELETE_SCHOOL_EXPENSE';

      if (!isHeadteacherOnlyAction || !isMobileMode) {
        triggerNotification({
          title: isMarkEditAction
            ? uiLanguage === 'bn'
              ? 'নম্বর পরিবর্তন অনুরোধ বাতিল হয়েছে'
              : 'Mark Edit Request Rejected'
            : uiLanguage === 'bn'
              ? `অনুরোধ বাতিল হয়েছে: ${getAdminApprovalActionLabel(targetReq.type, 'bn')}`
              : `Request Rejected: ${getAdminApprovalActionLabel(targetReq.type, 'en')}`,
          message:
            uiLanguage === 'bn'
              ? `${reviewerName} অনুরোধটি বাতিল করেছেন — ${targetReq.details}`
              : `${reviewerName} rejected the request — ${targetReq.details}`,
          type: isMarkEditAction ? 'result' : isFeeOrExpenseAction ? 'fee' : 'account',
          targetUid: isHeadteacherOnlyAction ? 'headteacher' : undefined,
          targetRoles: isHeadteacherOnlyAction ? ['headteacher'] : ['admin', 'headteacher'],
          targetUserIds: targetReq.requestedByUid ? [targetReq.requestedByUid] : [],
          actionTab: isMarkEditAction
            ? 'results'
            : isFeeOrExpenseAction
              ? 'economic_account'
              : targetReq.type === 'DELETE_STUDENT' || targetReq.type === 'EDIT_STUDENT_PROFILE'
                ? 'students'
                : 'staff',
          referenceId: targetReq.id,
          relatedEntityType: isMarkEditAction ? 'result' : isFeeOrExpenseAction ? 'fee' : 'user',
          relatedEntityId: targetReq.id,
        });
      }

      pushToast(
        'info',
        isMarkEditAction
          ? uiLanguage === 'bn'
            ? 'নম্বর পরিবর্তনের অনুরোধ বাতিল করা হয়েছে। পূর্বের নম্বর অপরিবর্তিত রয়েছে।'
            : 'Mark edit request rejected. Previous mark remains unchanged.'
          : isHeadteacherOnlyAction
            ? uiLanguage === 'bn'
              ? 'শিক্ষার্থীর প্রোফাইল এডিট অনুরোধ বাতিল করা হয়েছে। পূর্বের তথ্য অপরিবর্তিত রয়েছে।'
              : 'Student profile edit request rejected. Existing student data remains unchanged.'
            : uiLanguage === 'bn'
              ? 'অনুরোধটি বাতিল করা হয়েছে।'
              : 'Approval request rejected.'
      );
    },
    [
      actualRole,
      adminApprovalRequests,
      authUser,
      currentProfile?.fullName,
      isMobileMode,
      pushToast,
      refreshServerState,
      triggerNotification,
      uiLanguage,
    ]
  );

  const submitLateAlarmReason = useCallback(
    async (notificationId: string, reason: string) => {
      const cleanReason = reason.trim().slice(0, 500);
      if (cleanReason.length < 3) {
        throw new Error('Please write a clear explanation (at least 3 characters).');
      }
      if (isMobileMode) {
        await runSchoolActionApi('submitLateAlarmReason', {
          notificationId,
          reason: cleanReason,
        });
        await refreshServerState();
        pushToast('success', 'Your explanation has been submitted to the Headteacher.');
        return;
      }
      const nowIso = new Date().toISOString();
      const replierName = (currentProfile?.fullName || authUser?.displayName || 'User').slice(0, 120);
      try {
        await updateDoc(doc(db, 'notifications', notificationId), {
          lateReasonReply: cleanReason,
          lateReasonRepliedAt: nowIso,
          lateReasonRepliedBy: replierName,
          isRead: true,
        });
        const linkedMgmt = notifications.filter((n) => n.linkedPersonNotifId === notificationId);
        for (const m of linkedMgmt) {
          try {
            await updateDoc(doc(db, 'notifications', m.id), {
              lateReasonReply: cleanReason,
              lateReasonRepliedAt: nowIso,
              lateReasonRepliedBy: replierName,
            });
          } catch {
            // Non-blocking mirror to management alert
          }
        }
        pushToast('success', 'Your explanation has been submitted to the Headteacher.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
      }
    },
    [authUser?.displayName, currentProfile?.fullName, isMobileMode, notifications, pushToast, refreshServerState]
  );

  const exportSchoolBackup = useCallback(() => {
    const cachedMedia = { ...getLocalProfileMediaSync(), ...profileMediaCacheRef.current };
    const enrichedUsers = users.map((u) => {
      const saved =
        getProfileMediaEntryForId(cachedMedia, u.uid) ||
        getProfileMediaEntryForId(cachedMedia, u.id);
      const bestPhoto = resolvePreferredPhotoUrl(
        u.photoDataUrl,
        u.avatarUrl,
        saved?.photoDataUrl,
        saved?.avatarUrl
      );
      return bestPhoto ? { ...u, avatarUrl: bestPhoto, photoDataUrl: bestPhoto } : u;
    });
    const enrichedStudents = students.map((s) => {
      const saved = getProfileMediaEntryForId(cachedMedia, s.id);
      const bestPhoto = resolvePreferredPhotoUrl(
        s.photoDataUrl,
        s.avatarUrl,
        saved?.photoDataUrl,
        saved?.avatarUrl
      );
      return bestPhoto ? { ...s, avatarUrl: bestPhoto, photoDataUrl: bestPhoto } : s;
    });
    const enrichedStaff = staff.map((m) => {
      const saved = getProfileMediaEntryForId(cachedMedia, m.id);
      const bestPhoto = resolvePreferredPhotoUrl(
        m.photoDataUrl,
        m.avatarUrl,
        saved?.photoDataUrl,
        saved?.avatarUrl
      );
      return bestPhoto ? { ...m, avatarUrl: bestPhoto, photoDataUrl: bestPhoto } : m;
    });
    return JSON.stringify(
      {
        version: 2,
        exportedAt: new Date().toISOString(),
        schoolId: SCHOOL_ID,
        marksWipeVersion: MARKS_WIPE_VERSION,
        settings,
        users: enrichedUsers,
        students: enrichedStudents,
        staff: enrichedStaff,
        attendance,
        notices,
        admissions,
        examRoutines,
        examRoutineSheets,
        examSchedules,
        results,
        fees,
        teacherSalaries,
        schoolExpenses,
        leaves,
        certificates,
        notifications,
        phoneRegistry,
        deletedIds: getExplicitDeletedIdsSync(),
        deletedAccountIds: getDeletedAccountIdsSync(),
      },
      null,
      2
    );
  }, [
    admissions,
    attendance,
    certificates,
    examRoutineSheets,
    examRoutines,
    examSchedules,
    fees,
    leaves,
    notices,
    notifications,
    phoneRegistry,
    results,
    schoolExpenses,
    settings,
    staff,
    students,
    teacherSalaries,
    users,
  ]);

  const restoreSchoolBackup = useCallback(
    async (jsonString: string, backupUrlOverride?: string) => {
      const parsed = parseBackupSnapshot(jsonString);
      suppressAutoSyncUntilRef.current = Date.now() + 5000;

      if (backupUrlOverride && isValidGoogleDriveWebhookUrl(backupUrlOverride)) {
        setStoredGdriveUrl(backupUrlOverride.trim());
      } else if (
        parsed.settings &&
        typeof parsed.settings.googleDriveBackupUrl === 'string' &&
        isValidGoogleDriveWebhookUrl(parsed.settings.googleDriveBackupUrl)
      ) {
        setStoredGdriveUrl(parsed.settings.googleDriveBackupUrl.trim());
      }

      saveLocalDbSnapshot(JSON.stringify(parsed));

      // Unauthenticated one-click restore on new phone / reinstall
      if (!authUser) {
        await restoreInitialBackupApi({
          backup: parsed as unknown as Record<string, unknown>,
          backupUrl: backupUrlOverride,
        });
        if (parsed.settings && typeof parsed.settings === 'object') {
          const restoredSettings: SchoolSettings = {
            ...DEFAULT_SCHOOL_SETTINGS,
            ...(parsed.settings as Partial<SchoolSettings>),
            ...(backupUrlOverride && isValidGoogleDriveWebhookUrl(backupUrlOverride)
              ? { googleDriveBackupUrl: backupUrlOverride.trim() }
              : {}),
          };
          setSettings(restoredSettings);
          void persistSchoolSettingsLocally(restoredSettings);
          if (restoredSettings.schoolLogoUrl) {
            setCachedSchoolLogo(resolveSchoolLogoUrl(restoredSettings.schoolLogoUrl));
          }
        }
        void persistSchoolSnapshotLocally({
          settings: (parsed.settings as Partial<SchoolSettings>) || settings,
          users: Array.isArray(parsed.users) ? (parsed.users as unknown as UserProfile[]) : undefined,
          students: Array.isArray(parsed.students) ? (parsed.students as unknown as StudentRecord[]) : undefined,
          staff: Array.isArray(parsed.staff) ? (parsed.staff as unknown as StaffMember[]) : undefined,
          attendance: Array.isArray(parsed.attendance) ? (parsed.attendance as unknown as AttendanceRecord[]) : undefined,
          notices: Array.isArray(parsed.notices) ? (parsed.notices as unknown as NoticeRecord[]) : undefined,
          admissions: Array.isArray(parsed.admissions) ? (parsed.admissions as unknown as AdmissionRecord[]) : undefined,
          examRoutines: Array.isArray(parsed.examRoutines) ? (parsed.examRoutines as unknown as ExamRoutineRecord[]) : undefined,
          examRoutineSheets: Array.isArray(parsed.examRoutineSheets)
            ? (parsed.examRoutineSheets as unknown as MasterExamRoutineRecord[])
            : undefined,
          examSchedules: Array.isArray(parsed.examSchedules)
            ? (parsed.examSchedules as unknown as ExamScheduleRecord[])
            : undefined,
          results: Array.isArray(parsed.results)
            ? (parsed.results as unknown as ExamResultRecord[])
            : undefined,
          fees: Array.isArray(parsed.fees) ? (parsed.fees as unknown as FeeReceiptRecord[]) : undefined,
          teacherSalaries: Array.isArray(parsed.teacherSalaries)
            ? (parsed.teacherSalaries as unknown as TeacherSalaryTransaction[])
            : undefined,
          schoolExpenses: Array.isArray(parsed.schoolExpenses)
            ? (parsed.schoolExpenses as unknown as SchoolExpenseRecord[])
            : undefined,
          leaves: Array.isArray(parsed.leaves) ? (parsed.leaves as unknown as LeaveRecord[]) : undefined,
          certificates: Array.isArray(parsed.certificates)
            ? (parsed.certificates as unknown as CertificateRecord[])
            : undefined,
          notifications: Array.isArray(parsed.notifications)
            ? (parsed.notifications as unknown as NotificationRecord[])
            : undefined,
        });
        try {
          const refreshed = await fetchSession();
          setNeedsInitialSetup(Boolean(refreshed.needsInitialSetup));
          setCanInitialRestore(Boolean(refreshed.canInitialRestore));
        } catch {
          setNeedsInitialSetup(false);
          setCanInitialRestore(false);
        }
        pushToast(
          'success',
          'All school data restored from Google Drive! You can now log in with your account.'
        );
        return;
      }

      if (isMobileMode) {
        await runSchoolActionApi('restoreSchoolBackup', {
          backup: parsed,
          backupUrl: backupUrlOverride,
        });
        await refreshServerState();
        pushToast('success', 'Full school database restored and synced successfully');
        return;
      }

      // Firestore mode: restore settings & every collection
      if (parsed.settings && typeof parsed.settings === 'object') {
        const nextSettings = {
          ...(parsed.settings as Partial<SchoolSettings>),
          ...(backupUrlOverride && isValidGoogleDriveWebhookUrl(backupUrlOverride)
            ? { googleDriveBackupUrl: backupUrlOverride.trim() }
            : {}),
        };
        await saveSettings(nextSettings);
      }

      const writeCollection = async (colName: string, items: unknown, prefix: string) => {
        if (!Array.isArray(items)) return;
        for (const raw of items.slice(0, 1500)) {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
          const rec = { ...(raw as Record<string, unknown>) };
          const id = String(rec.id || '').trim() || generateSafeId(prefix);
          delete rec.id;
          await setDoc(
            doc(db, colName, id),
            {
              ...rec,
              schoolId: SCHOOL_ID,
              ownerId: typeof rec.ownerId === 'string' && rec.ownerId ? rec.ownerId : authUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      };

      await writeCollection('students', parsed.students, 'stu');
      await writeCollection('staff', parsed.staff, 'stf');
      await writeCollection('attendance', parsed.attendance, 'att');
      await writeCollection('notices', parsed.notices, 'notice');
      await writeCollection('admissions', parsed.admissions, 'adm');
      await writeCollection('examRoutines', parsed.examRoutines, 'routine');
      await writeCollection('examRoutineSheets', parsed.examRoutineSheets, 'sheet');
      await writeCollection('examSchedules', parsed.examSchedules, 'sched');
      await writeCollection('results', parsed.results, 'res');
      await writeCollection('fees', parsed.fees, 'fee');
      await writeCollection('teacherSalaries', parsed.teacherSalaries, 'sal');
      await writeCollection('schoolExpenses', parsed.schoolExpenses, 'exp');
      await writeCollection('leaves', parsed.leaves, 'leave');
      await writeCollection('certificates', parsed.certificates, 'cert');
      await writeCollection('notifications', parsed.notifications, 'notif');
      await writeCollection('phoneRegistry', parsed.phoneRegistry, 'phone');

      pushToast('success', 'Full school database restored and synced to cloud database');
    },
    [authUser, isMobileMode, pushToast, refreshServerState, saveSettings, settings]
  );

  const saveAndTestGoogleDriveSync = useCallback(
    async (rawUrl: string) => {
      const cleanUrl = rawUrl.trim();
      if (!cleanUrl) {
        setStoredGdriveUrl('');
        setGdrivePendingSync(false);
        setCloudSyncStatus('idle');
        setCloudSyncError('');
        await saveSettings({ googleDriveBackupUrl: '' });
        pushToast('info', 'Google Drive Auto-Sync URL cleared');
        return;
      }
      if (!isValidGoogleDriveWebhookUrl(cleanUrl)) {
        const msg =
          'Please enter a valid Google Apps Script Web App URL starting with https://script.google.com/';
        setCloudSyncError(msg);
        pushToast('error', msg);
        throw new Error(msg);
      }

      const nextSettings: SchoolSettings = {
        ...settings,
        googleDriveBackupUrl: cleanUrl,
      };
      const snapshotJson = JSON.stringify({
        version: 2,
        exportedAt: new Date().toISOString(),
        schoolId: SCHOOL_ID,
        settings: nextSettings,
        users,
        students,
        staff,
        attendance,
        notices,
        admissions,
        examRoutines,
        examRoutineSheets,
        examSchedules,
        results,
        fees,
        teacherSalaries,
        schoolExpenses,
        leaves,
        certificates,
        notifications,
        phoneRegistry,
        deletedIds: getExplicitDeletedIdsSync(),
        deletedAccountIds: getDeletedAccountIdsSync(),
      });

      const fingerprint = JSON.stringify({
        version: 2,
        schoolId: SCHOOL_ID,
        settings: { ...nextSettings, googleDriveLastSyncAt: undefined, updatedAt: undefined },
        users,
        students,
        staff,
        attendance,
        notices,
        admissions,
        examRoutines,
        examRoutineSheets,
        examSchedules,
        results,
        fees,
        teacherSalaries,
        schoolExpenses,
        leaves,
        certificates,
        notifications,
        phoneRegistry,
        deletedIds: getExplicitDeletedIdsSync(),
        deletedAccountIds: getDeletedAccountIdsSync(),
      });

      saveLocalDbSnapshot(snapshotJson);
      const syncedAt = await executeGoogleDrivePush(cleanUrl, snapshotJson, fingerprint, {
        silent: false,
        isTest: true,
      });

      suppressAutoSyncUntilRef.current = Date.now() + 4000;
      setStoredGdriveUrl(cleanUrl);
      setStoredGdriveLastSyncAt(syncedAt);
      await saveSettings({
        googleDriveBackupUrl: cleanUrl,
        googleDriveLastSyncAt: syncedAt,
      });
      pushToast('success', 'Google Drive Auto-Sync saved & tested successfully!');
    },
    [
      admissions,
      attendance,
      certificates,
      examRoutineSheets,
      examRoutines,
      examSchedules,
      executeGoogleDrivePush,
      fees,
      leaves,
      notices,
      notifications,
      phoneRegistry,
      pushToast,
      results,
      saveSettings,
      schoolExpenses,
      settings,
      staff,
      students,
      teacherSalaries,
      users,
    ]
  );

  const syncNowToGoogleDrive = useCallback(async () => {
    const activeUrl = resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);
    if (!activeUrl) {
      pushToast('error', 'Configure a Google Drive Backup Web App URL in Settings > Cloud Backup & Restore first.');
      return;
    }
    const snapshotJson = exportSchoolBackup();
    saveLocalDbSnapshot(snapshotJson);
    const localParsed = JSON.parse(snapshotJson) as CloudSnapshotCollections;
    const explicitDeleted = getExplicitDeletedIdsSync();

    let remoteSnap: CloudSnapshotCollections | null = null;
    try {
      const remoteRes = await Promise.race([
        fetchBackupFromGoogleDrive(activeUrl),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 6500)),
      ]);
      if (remoteRes && backupHasMeaningfulRecords(remoteRes.parsed)) {
        remoteSnap = remoteRes.parsed as unknown as CloudSnapshotCollections;
      }
    } catch {
      // Proceed to initialize single master JSON file if remote is empty/unavailable
    }

    const diff = diffAndMergeDriveSnapshots(
      localParsed,
      remoteSnap,
      explicitDeleted,
      settings.markSystem?.gradeScale
    );

    const isBn = uiLanguageRef.current === 'bn';
    if (remoteSnap && !diff.hasLocalChanges) {
      setCloudSyncStatus('synced');
      setGdrivePendingSync(false);
      pushToast('info', isBn ? 'ইতিমধ্যেই আপ-টু-ডেট আছে' : 'Already up to date');
      return;
    }

    const dedupedPayload = JSON.stringify({
      version: 2,
      fileName: MASTER_DRIVE_BACKUP_FILE_NAME,
      folderName: MASTER_DRIVE_SYNC_FOLDER_NAME,
      syncMode: 'patch_in_place',
      schoolId: SCHOOL_ID,
      exportedAt: new Date().toISOString(),
      marksWipeVersion: MARKS_WIPE_VERSION,
      ...diff.merged,
    });
    const syncedAt = await executeGoogleDrivePush(
      activeUrl,
      dedupedPayload,
      latestFingerprintRef.current || dedupedPayload,
      { silent: false }
    );
    if (syncedAt) {
      const count = Math.max(1, diff.localChangesCount);
      pushToast(
        'success',
        isBn
          ? `ড্রাইভে ${fmtDigits(count, 'bn')}টি নতুন পরিবর্তন সংরক্ষিত হয়েছে`
          : `Saved ${count} new ${count === 1 ? 'change' : 'changes'} to Drive`
      );
    }
  }, [executeGoogleDrivePush, exportSchoolBackup, pushToast, settings.googleDriveBackupUrl, settings.markSystem?.gradeScale]);

  const restoreFromGoogleDrive = useCallback(
    async (urlOverride?: string) => {
      const targetUrl = (urlOverride || '').trim() || resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);
      if (!isValidGoogleDriveWebhookUrl(targetUrl)) {
        const msg =
          'Please enter a valid Google Apps Script Web App URL starting with https://script.google.com/';
        pushToast('error', msg);
        throw new Error(msg);
      }
      const { rawJson } = await fetchBackupFromGoogleDrive(targetUrl);
      await restoreSchoolBackup(rawJson, targetUrl);
      const nowIso = new Date().toISOString();
      setCloudLastSyncAt(nowIso);
      setStoredGdriveLastSyncAt(nowIso);
      setCloudSyncStatus('synced');
      setCloudSyncError('');
      setGdrivePendingSync(false);
    },
    [pushToast, restoreSchoolBackup, settings.googleDriveBackupUrl]
  );

  // Fast Incremental Live Sync for Home button tap, pull-to-refresh, and Update button:
  // Fetches and merges ONLY newly added or modified records across notices, attendance, marks,
  // mark-edit approvals, admissions, fee receipts, and profile updates without full page reloads
  // or losing active login sessions / unsaved form drafts.
  const syncLatestChanges = useCallback(
    async (opts?: { silentToast?: boolean; source?: 'home' | 'update' | 'pull' | 'auto' }) => {
      if (refreshInFlightRef.current) return;
      refreshInFlightRef.current = true;
      const source = opts?.source || 'auto';
      const showHomeBadge = source === 'home' || source === 'pull';

      setIsRefreshingAppData(true);
      if (showHomeBadge) {
        if (homeSyncResetTimerRef.current !== null) {
          window.clearTimeout(homeSyncResetTimerRef.current);
          homeSyncResetTimerRef.current = null;
        }
        setHomeSyncStatus('syncing');
      }

      const minDisplayDelay = new Promise<void>((resolve) => {
        window.setTimeout(resolve, source === 'home' ? 280 : 360);
      });

      let driveSyncOutcome:
        | 'none'
        | 'already_up_to_date'
        | 'pulled_from_drive'
        | 'pushed_to_drive' = 'none';
      let savedLocalChangesToDrive = 0;

      try {
        const onlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;

        // 1A. Express / Mobile Mode: fetch latest backend state with cache-busting (?v=Date.now())
        //     and reconcile incrementally so unchanged slices never disturb UI or unsaved drafts.
        if (isMobileMode) {
          try {
            await refreshServerState();
          } catch {
            // Fall through gracefully to Google Drive / local cache if offline
          }
        } else if (firebaseUser && onlineNow) {
          // 1B. Firebase Mode: parallel incremental pull of school collections
          const deletedSet = new Set<string>(getExplicitDeletedIdsSync());
          const canReadFinance =
            actualRole === 'headteacher' ||
            actualRole === 'admin' ||
            actualRole === 'accountant';

          const fetchCol = async <T,>(colName: string): Promise<T[] | null> => {
            try {
              const snap = await getDocs(
                query(collection(db, colName), where('schoolId', '==', SCHOOL_ID))
              );
              return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }) as T);
            } catch {
              return null;
            }
          };

          const [
            settingsSnapRes,
            noticesRes,
            attendanceRes,
            marksRes,
            resultsRes,
            approvalsRes,
            admissionsRes,
            usersRes,
            studentsRes,
            staffRes,
            leavesRes,
            certsRes,
            notificationsRes,
            feesRes,
            salariesRes,
            expensesRes,
          ] = await Promise.all([
            getDoc(doc(db, 'settings', SCHOOL_ID)).catch(() => null),
            fetchCol<NoticeRecord>('notices'),
            fetchCol<AttendanceRecord>('attendance'),
            fetchCol<SubjectMarkCloudDoc>('marks'),
            fetchCol<ExamResultRecord>('results'),
            fetchCol<AdminApprovalRequest>('adminApprovalRequests'),
            fetchCol<AdmissionRecord>('admissions'),
            fetchCol<UserProfile>('users'),
            fetchCol<StudentRecord>('students'),
            fetchCol<StaffMember>('staff'),
            fetchCol<LeaveRecord>('leaves'),
            fetchCol<CertificateRecord>('certificates'),
            fetchCol<NotificationRecord>('notifications'),
            canReadFinance ? fetchCol<FeeReceiptRecord>('fees') : Promise.resolve(null),
            canReadFinance ? fetchCol<TeacherSalaryTransaction>('teacherSalaries') : Promise.resolve(null),
            canReadFinance ? fetchCol<SchoolExpenseRecord>('schoolExpenses') : Promise.resolve(null),
          ]);

          if (settingsSnapRes && settingsSnapRes.exists()) {
            const rawSettings = settingsSnapRes.data() as Partial<SchoolSettings>;
            setSettings((prev) => {
              const mergedSettings: SchoolSettings = {
                ...DEFAULT_SCHOOL_SETTINGS,
                ...prev,
                ...rawSettings,
                schoolLogoUrl: resolveSchoolLogoUrl(
                  rawSettings.schoolLogoUrl || prev.schoolLogoUrl || SCHOOL_LOGO_URL
                ),
                language: uiLanguageRef.current,
              };
              void persistSchoolSettingsLocally(mergedSettings);
              return mergedSettings;
            });
          }

          if (noticesRes) {
            setNotices((prev) => reconcileListIncremental(prev, noticesRes, { deletedIds: deletedSet }));
          }
          if (attendanceRes) {
            setAttendance((prev) => reconcileListIncremental(prev, attendanceRes, { deletedIds: deletedSet }));
          }
          if (marksRes) {
            setAtomicMarks((prev) => reconcileListIncremental(prev, marksRes, { deletedIds: deletedSet }));
          }
          if (resultsRes) {
            setResults((prev) => {
              const merged = mergeExamResultLists(resultsRes, prev, markSystem.gradeScale, deletedSet);
              const next = reconcileListIncremental(prev, merged, { deletedIds: deletedSet });
              if (next !== prev) {
                void persistResultsLocally(next);
              }
              return next;
            });
          }
          if (approvalsRes) {
            setAdminApprovalRequests((prev) => {
              const merged = mergeAdminApprovalRequests(prev, approvalsRes);
              const next = reconcileListIncremental(prev, merged);
              if (next !== prev) {
                saveAdminApprovalRequests(next);
              }
              return next;
            });
          }
          if (admissionsRes) {
            setAdmissions((prev) => reconcileListIncremental(prev, admissionsRes, { deletedIds: deletedSet }));
          }
          if (usersRes) {
            const cachedMedia = await getMergedProfileMediaAsync();
            profileMediaCacheRef.current = cachedMedia;
            const cleanUsers = usersRes
              .filter((u) => !isBlockedTabassumName(u.fullName) && !isBlockedTabassumName(u.fullNameBn))
              .map((u) => {
                const saved =
                  getProfileMediaEntryForId(cachedMedia, u.uid) ||
                  getProfileMediaEntryForId(cachedMedia, u.id);
                const bestPhoto = resolvePreferredPhotoUrl(
                  u.photoDataUrl,
                  u.avatarUrl,
                  saved?.photoDataUrl,
                  saved?.avatarUrl
                );
                return bestPhoto ? { ...u, avatarUrl: bestPhoto, photoDataUrl: bestPhoto } : u;
              });
            setUsers((prev) =>
              reconcileListIncremental(prev, cleanUsers, {
                deletedIds: deletedSet,
                explicitlyClearedPhotoIds: explicitlyClearedPhotoIdsRef.current,
              })
            );
            if (currentProfile) {
              const matched = cleanUsers.find(
                (u) =>
                  (currentProfile.uid && u.uid === currentProfile.uid) ||
                  (currentProfile.id && u.id === currentProfile.id)
              );
              if (matched) {
                setCurrentProfile((prev) =>
                  mergeUserProfilePreservingSession(prev, matched, cachedMedia)
                );
              }
            }
          }
          if (studentsRes) {
            const cachedMedia = profileMediaCacheRef.current;
            const hydratedSyncStudents = studentsRes.map((s) => {
              // Strictly key student photo cache by unique student.id ONLY (never ownerId or phone)
              const saved = getProfileMediaEntryForId(cachedMedia, s.id);
              const bestPhoto = resolvePreferredPhotoUrl(
                s.photoDataUrl,
                s.avatarUrl,
                saved?.photoDataUrl,
                saved?.avatarUrl
              );
              return bestPhoto ? { ...s, avatarUrl: bestPhoto, photoDataUrl: bestPhoto } : s;
            });
            setStudents((prev) =>
              reconcileListIncremental(prev, hydratedSyncStudents, {
                deletedIds: deletedSet,
                explicitlyClearedPhotoIds: explicitlyClearedPhotoIdsRef.current,
              })
            );
          }
          if (staffRes) {
            const cachedMedia = profileMediaCacheRef.current;
            const cleanStaff = staffRes
              .filter((m) => !isBlockedTabassumName(m.fullName) && !isBlockedTabassumName(m.fullNameBn))
              .map((m) => {
                const saved = getProfileMediaEntryForId(cachedMedia, m.id);
                const bestPhoto = resolvePreferredPhotoUrl(
                  m.photoDataUrl,
                  m.avatarUrl,
                  saved?.photoDataUrl,
                  saved?.avatarUrl
                );
                return bestPhoto ? { ...m, avatarUrl: bestPhoto, photoDataUrl: bestPhoto } : m;
              });
            setStaff((prev) => reconcileListIncremental(prev, cleanStaff, { deletedIds: deletedSet }));
          }
          if (leavesRes) {
            setLeaves((prev) => reconcileListIncremental(prev, leavesRes, { deletedIds: deletedSet }));
          }
          if (certsRes) {
            setCertificates((prev) => reconcileListIncremental(prev, certsRes, { deletedIds: deletedSet }));
          }
          if (notificationsRes) {
            const mergedNotifs = mergeIncomingNotifications(notificationsRes);
            setNotificationsIfChanged(mergedNotifs);
          }
          if (feesRes) {
            setFees((prev) => reconcileListIncremental(prev, feesRes, { deletedIds: deletedSet }));
          }
          if (salariesRes) {
            setTeacherSalaries((prev) =>
              reconcileListIncremental(prev, salariesRes, { deletedIds: deletedSet })
            );
          }
          if (expensesRes) {
            setSchoolExpenses((prev) =>
              reconcileListIncremental(prev, expensesRes, { deletedIds: deletedSet })
            );
          }
        }

        // 2. Smart Single-File Two-Way Incremental Google Drive Sync (ccsc_school_master_data.json):
        //    Pull -> Strictly Deduplicate & Diff -> Apply newer remote records locally ->
        //    Patch single Drive JSON file IN PLACE ONLY when local records actually changed.
        const activeUrl = resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);

        if (onlineNow && isValidGoogleDriveWebhookUrl(activeUrl)) {
          setCloudSyncStatus('syncing');
          setCloudSyncError('');

          const driveTimeoutMs = source === 'update' ? 8000 : 5500;
          try {
            const driveResult = await Promise.race([
              fetchBackupFromGoogleDrive(activeUrl).catch(() => null),
              new Promise<null>((resolve) => window.setTimeout(() => resolve(null), driveTimeoutMs)),
            ]);

            const explicitDeleted = getExplicitDeletedIdsSync();
            const explicitDeletedAccounts = getDeletedAccountIdsSync();
            const localCollections: CloudSnapshotCollections = {
              settings,
              users: users as unknown as Array<Record<string, unknown>>,
              students: students as unknown as Array<Record<string, unknown>>,
              staff: staff as unknown as Array<Record<string, unknown>>,
              attendance: attendance as unknown as Array<Record<string, unknown>>,
              notices: notices as unknown as Array<Record<string, unknown>>,
              admissions: admissions as unknown as Array<Record<string, unknown>>,
              examRoutines: examRoutines as unknown as Array<Record<string, unknown>>,
              examRoutineSheets: examRoutineSheets as unknown as Array<Record<string, unknown>>,
              examSchedules: examSchedules as unknown as Array<Record<string, unknown>>,
              results,
              fees: fees as unknown as Array<Record<string, unknown>>,
              teacherSalaries: teacherSalaries as unknown as Array<Record<string, unknown>>,
              schoolExpenses: schoolExpenses as unknown as Array<Record<string, unknown>>,
              leaves: leaves as unknown as Array<Record<string, unknown>>,
              certificates: certificates as unknown as Array<Record<string, unknown>>,
              notifications: notifications as unknown as Array<Record<string, unknown>>,
              phoneRegistry: phoneRegistry as unknown as Array<Record<string, unknown>>,
              adminApprovalRequests: adminApprovalRequests as unknown as Array<Record<string, unknown>>,
              deletedIds: explicitDeleted,
              deletedAccountIds: explicitDeletedAccounts,
            };

            const remoteCollections: CloudSnapshotCollections | null =
              driveResult && backupHasMeaningfulRecords(driveResult.parsed)
                ? {
                    settings: (driveResult.parsed.settings as Partial<SchoolSettings>) || undefined,
                    users: Array.isArray(driveResult.parsed.users) ? driveResult.parsed.users : undefined,
                    students: Array.isArray(driveResult.parsed.students) ? driveResult.parsed.students : undefined,
                    staff: Array.isArray(driveResult.parsed.staff) ? driveResult.parsed.staff : undefined,
                    attendance: Array.isArray(driveResult.parsed.attendance) ? driveResult.parsed.attendance : undefined,
                    notices: Array.isArray(driveResult.parsed.notices) ? driveResult.parsed.notices : undefined,
                    admissions: Array.isArray(driveResult.parsed.admissions) ? driveResult.parsed.admissions : undefined,
                    examRoutines: Array.isArray(driveResult.parsed.examRoutines) ? driveResult.parsed.examRoutines : undefined,
                    examRoutineSheets: Array.isArray(driveResult.parsed.examRoutineSheets)
                      ? driveResult.parsed.examRoutineSheets
                      : undefined,
                    examSchedules: Array.isArray(driveResult.parsed.examSchedules) ? driveResult.parsed.examSchedules : undefined,
                    results: Array.isArray(driveResult.parsed.results)
                      ? (driveResult.parsed.results as unknown as ExamResultRecord[])
                      : undefined,
                    fees: Array.isArray(driveResult.parsed.fees) ? driveResult.parsed.fees : undefined,
                    teacherSalaries: Array.isArray(driveResult.parsed.teacherSalaries)
                      ? driveResult.parsed.teacherSalaries
                      : undefined,
                    schoolExpenses: Array.isArray(driveResult.parsed.schoolExpenses)
                      ? driveResult.parsed.schoolExpenses
                      : undefined,
                    leaves: Array.isArray(driveResult.parsed.leaves) ? driveResult.parsed.leaves : undefined,
                    certificates: Array.isArray(driveResult.parsed.certificates) ? driveResult.parsed.certificates : undefined,
                    notifications: Array.isArray(driveResult.parsed.notifications) ? driveResult.parsed.notifications : undefined,
                    phoneRegistry: Array.isArray(driveResult.parsed.phoneRegistry) ? driveResult.parsed.phoneRegistry : undefined,
                    adminApprovalRequests: Array.isArray(driveResult.parsed.adminApprovalRequests)
                      ? driveResult.parsed.adminApprovalRequests
                      : undefined,
                    deletedIds: Array.isArray(driveResult.parsed.deletedIds) ? driveResult.parsed.deletedIds : undefined,
                    deletedAccountIds: Array.isArray(driveResult.parsed.deletedAccountIds)
                      ? driveResult.parsed.deletedAccountIds
                      : undefined,
                  }
                : null;

            const diff = diffAndMergeDriveSnapshots(
              localCollections,
              remoteCollections,
              Array.from(new Set([...explicitDeleted, ...explicitDeletedAccounts])),
              markSystem.gradeScale
            );
            const { merged, hasRemoteChanges, hasLocalChanges, localChangesCount } = diff;

            const nextSettings: SchoolSettings = {
              ...DEFAULT_SCHOOL_SETTINGS,
              ...settings,
              ...(merged.settings || {}),
              googleDriveBackupUrl: activeUrl,
              language: uiLanguageRef.current,
            };
            const nextUsers = (merged.users || users) as unknown as UserProfile[];
            const nextStudents = (merged.students || students) as unknown as StudentRecord[];
            const nextStaff = (merged.staff || staff) as unknown as StaffMember[];
            const nextAttendance = (merged.attendance || attendance) as unknown as AttendanceRecord[];
            const nextNotices = (merged.notices || notices) as unknown as NoticeRecord[];
            const nextAdmissions = (merged.admissions || admissions) as unknown as AdmissionRecord[];
            const nextExamRoutines = (merged.examRoutines || examRoutines) as unknown as ExamRoutineRecord[];
            const nextExamRoutineSheets = (merged.examRoutineSheets || examRoutineSheets) as unknown as MasterExamRoutineRecord[];
            const nextExamSchedules = (merged.examSchedules || examSchedules) as unknown as ExamScheduleRecord[];
            const nextResults = (merged.results || results) as ExamResultRecord[];
            const nextFees = (merged.fees || fees) as unknown as FeeReceiptRecord[];
            const nextTeacherSalaries = (merged.teacherSalaries || teacherSalaries) as unknown as TeacherSalaryTransaction[];
            const nextSchoolExpenses = (merged.schoolExpenses || schoolExpenses) as unknown as SchoolExpenseRecord[];
            const nextLeaves = (merged.leaves || leaves) as unknown as LeaveRecord[];
            const nextCertificates = (merged.certificates || certificates) as unknown as CertificateRecord[];
            const nextNotifications = (merged.notifications || notifications) as unknown as NotificationRecord[];
            const nextPhoneRegistry = (merged.phoneRegistry || phoneRegistry) as unknown as PhoneRegistryRecord[];
            const nextApprovals = mergeAdminApprovalRequests(
              loadAdminApprovalRequests(),
              (merged.adminApprovalRequests || []) as unknown as AdminApprovalRequest[]
            );
            const mergedNotifications = mergeIncomingNotifications(nextNotifications);

            // Step A: Apply newer remote records into local React state & offline caches ONLY if Drive had changes
            if (hasRemoteChanges) {
              suppressAutoSyncUntilRef.current = Date.now() + 4500;

              const mergedDeletedAccountIds = Array.from(
                new Set([...explicitDeletedAccounts, ...(merged.deletedAccountIds || [])])
              );
              const mergedDeletedIds = Array.from(
                new Set([...explicitDeleted, ...(merged.deletedIds || []), ...mergedDeletedAccountIds])
              );
              const mergedDeletedSet = new Set<string>(mergedDeletedIds);
              if (mergedDeletedAccountIds.length > 0) {
                void recordDeletedAccountIdsLocally(mergedDeletedAccountIds);
              }
              if (mergedDeletedIds.length > 0) {
                void recordExplicitDeletionLocally(mergedDeletedIds);
              }

              // Refresh current user profile strictly by exact uid/id while preserving active photo & role
              if (currentProfile && nextUsers.length > 0) {
                const matchedProfile = nextUsers.find(
                  (u) =>
                    (currentProfile.uid && u.uid === currentProfile.uid) ||
                    (currentProfile.id && u.id === currentProfile.id)
                );
                if (matchedProfile) {
                  const cachedMedia = getLocalProfileMediaSync();
                  setCurrentProfile((prev) =>
                    mergeUserProfilePreservingSession(prev, matchedProfile, cachedMedia)
                  );
                  if (isMobileMode) {
                    setMobileUser((prev) =>
                      mergeUserProfilePreservingSession(prev, matchedProfile, cachedMedia)
                    );
                  }
                }
              }

              setSettings(nextSettings);
              if (nextSettings.schoolLogoUrl) {
                setCachedSchoolLogo(resolveSchoolLogoUrl(nextSettings.schoolLogoUrl));
              }
              setUsers((prev) => reconcileListIncremental(prev, nextUsers, { deletedIds: mergedDeletedSet }));
              setStudents((prev) => reconcileListIncremental(prev, nextStudents, { deletedIds: mergedDeletedSet }));
              setStaff((prev) => reconcileListIncremental(prev, nextStaff, { deletedIds: mergedDeletedSet }));
              setAttendance((prev) => reconcileListIncremental(prev, nextAttendance, { deletedIds: mergedDeletedSet }));
              setNotices((prev) => reconcileListIncremental(prev, nextNotices, { deletedIds: mergedDeletedSet }));
              setAdmissions((prev) => reconcileListIncremental(prev, nextAdmissions, { deletedIds: mergedDeletedSet }));
              setExamRoutines((prev) => reconcileListIncremental(prev, nextExamRoutines, { deletedIds: mergedDeletedSet }));
              setExamRoutineSheets((prev) => reconcileListIncremental(prev, nextExamRoutineSheets, { deletedIds: mergedDeletedSet }));
              setExamSchedules((prev) => reconcileListIncremental(prev, nextExamSchedules, { deletedIds: mergedDeletedSet }));
              setResults((prev) => reconcileListIncremental(prev, nextResults, { deletedIds: mergedDeletedSet }));
              setFees((prev) => reconcileListIncremental(prev, nextFees, { deletedIds: mergedDeletedSet }));
              setTeacherSalaries((prev) => reconcileListIncremental(prev, nextTeacherSalaries, { deletedIds: mergedDeletedSet }));
              setSchoolExpenses((prev) => reconcileListIncremental(prev, nextSchoolExpenses, { deletedIds: mergedDeletedSet }));
              setLeaves((prev) => reconcileListIncremental(prev, nextLeaves, { deletedIds: mergedDeletedSet }));
              setCertificates((prev) => reconcileListIncremental(prev, nextCertificates, { deletedIds: mergedDeletedSet }));
              setNotificationsIfChanged(mergedNotifications);
              setAdminApprovalRequests((prev) => {
                const next = reconcileListIncremental(prev, nextApprovals);
                if (next !== prev) saveAdminApprovalRequests(next);
                return next;
              });
              setPhoneRegistry((prev) => reconcileListIncremental(prev, nextPhoneRegistry));

              mirrorMergedSnapshotToLocalAuthStore({
                settings: nextSettings,
                users: nextUsers,
                students: nextStudents,
                staff: nextStaff,
                attendance: nextAttendance,
                notices: nextNotices,
                admissions: nextAdmissions,
                examRoutines: nextExamRoutines,
                examRoutineSheets: nextExamRoutineSheets,
                examSchedules: nextExamSchedules,
                results: nextResults,
                fees: nextFees,
                teacherSalaries: nextTeacherSalaries,
                schoolExpenses: nextSchoolExpenses,
                leaves: nextLeaves,
                certificates: nextCertificates,
                notifications: mergedNotifications,
                phoneRegistry: nextPhoneRegistry,
                deletedIds: mergedDeletedIds,
                deletedAccountIds: mergedDeletedAccountIds,
              });

              void persistSchoolSettingsLocally(nextSettings);
              void persistResultsLocally(nextResults);
              void persistSchoolSnapshotLocally({
                settings: nextSettings,
                users: nextUsers,
                students: nextStudents,
                staff: nextStaff,
                attendance: nextAttendance,
                notices: nextNotices,
                admissions: nextAdmissions,
                examRoutines: nextExamRoutines,
                examRoutineSheets: nextExamRoutineSheets,
                examSchedules: nextExamSchedules,
                results: nextResults,
                fees: nextFees,
                teacherSalaries: nextTeacherSalaries,
                schoolExpenses: nextSchoolExpenses,
                leaves: nextLeaves,
                certificates: nextCertificates,
                notifications: mergedNotifications,
              });
            }

            const masterSnapshotPayload = {
              version: 2,
              fileName: MASTER_DRIVE_BACKUP_FILE_NAME,
              folderName: MASTER_DRIVE_SYNC_FOLDER_NAME,
              syncMode: 'patch_in_place',
              marksWipeVersion: MARKS_WIPE_VERSION,
              exportedAt: new Date().toISOString(),
              schoolId: SCHOOL_ID,
              settings: nextSettings,
              users: nextUsers,
              students: nextStudents,
              staff: nextStaff,
              attendance: nextAttendance,
              notices: nextNotices,
              admissions: nextAdmissions,
              examRoutines: nextExamRoutines,
              examRoutineSheets: nextExamRoutineSheets,
              examSchedules: nextExamSchedules,
              results: nextResults,
              fees: nextFees,
              teacherSalaries: nextTeacherSalaries,
              schoolExpenses: nextSchoolExpenses,
              leaves: nextLeaves,
              certificates: nextCertificates,
              notifications: mergedNotifications,
              phoneRegistry: nextPhoneRegistry,
              adminApprovalRequests: nextApprovals,
              deletedIds: merged.deletedIds || explicitDeleted,
              deletedAccountIds: merged.deletedAccountIds || explicitDeletedAccounts,
            };
            const serializedMasterJson = JSON.stringify(masterSnapshotPayload);
            saveLocalDbSnapshot(serializedMasterJson);

            // Step B: Push/Patch single ccsc_school_master_data.json file IN PLACE ONLY if local changes exist
            const pendingOfflineFlag = getGdrivePendingSync();
            const shouldPushToDrive =
              hasLocalChanges || (remoteCollections === null && pendingOfflineFlag);

            if (shouldPushToDrive) {
              try {
                const { syncedAt } = await pushBackupToGoogleDrive(activeUrl, serializedMasterJson);
                lastSyncedFingerprintRef.current = latestFingerprintRef.current;
                setCloudLastSyncAt(syncedAt);
                setStoredGdriveLastSyncAt(syncedAt);
                setCloudSyncStatus('synced');
                setCloudSyncError('');
                setGdrivePendingSync(false);
                savedLocalChangesToDrive = Math.max(1, localChangesCount);
                driveSyncOutcome = 'pushed_to_drive';
              } catch {
                setGdrivePendingSync(true);
                setCloudSyncStatus(
                  typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error'
                );
                driveSyncOutcome = hasRemoteChanges ? 'pulled_from_drive' : 'none';
              }
            } else {
              // Nothing changed locally — skip Drive upload completely to avoid redundant writes
              const nowIso = cloudLastSyncAt || new Date().toISOString();
              lastSyncedFingerprintRef.current = latestFingerprintRef.current;
              setCloudLastSyncAt(nowIso);
              setStoredGdriveLastSyncAt(nowIso);
              setCloudSyncStatus('synced');
              setCloudSyncError('');
              setGdrivePendingSync(false);
              driveSyncOutcome = hasRemoteChanges ? 'pulled_from_drive' : 'already_up_to_date';
            }
          } catch {
            // Graceful offline/network fallback — local data remains intact
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
              setCloudSyncStatus('offline');
            }
          }
        } else if (latestSnapshotRef.current) {
          saveLocalDbSnapshot(latestSnapshotRef.current);
        }

        setLastSyncedAt(new Date().toISOString());
      } finally {
        await minDisplayDelay;
        setIsRefreshingAppData(false);
        refreshInFlightRef.current = false;
        if (showHomeBadge) {
          setHomeSyncStatus('synced');
          homeSyncResetTimerRef.current = window.setTimeout(() => {
            setHomeSyncStatus('idle');
            homeSyncResetTimerRef.current = null;
          }, 2200);
        }
      }

      if (!opts?.silentToast) {
        const isBn = uiLanguageRef.current === 'bn';
        if (driveSyncOutcome === 'pushed_to_drive') {
          const count = Math.max(1, savedLocalChangesToDrive);
          pushToast(
            'success',
            isBn
              ? `ড্রাইভে ${fmtDigits(count, 'bn')}টি নতুন পরিবর্তন সংরক্ষিত হয়েছে`
              : `Saved ${count} new ${count === 1 ? 'change' : 'changes'} to Drive`
          );
        } else if (driveSyncOutcome === 'pulled_from_drive') {
          pushToast(
            'success',
            isBn ? 'গুগল ড্রাইভের সাথে সিঙ্ক হয়েছে' : 'Synced with Drive'
          );
        } else if (driveSyncOutcome === 'already_up_to_date') {
          pushToast(
            'info',
            isBn ? 'ইতিমধ্যেই আপ-টু-ডেট আছে' : 'Already up to date'
          );
        } else {
          pushToast(
            'success',
            isBn ? 'সিঙ্ক সম্পন্ন' : 'Synced'
          );
        }
      }
    },
    [
      actualRole,
      adminApprovalRequests,
      admissions,
      attendance,
      certificates,
      cloudLastSyncAt,
      currentProfile,
      examRoutineSheets,
      examRoutines,
      examSchedules,
      fees,
      firebaseUser,
      isMobileMode,
      leaves,
      markSystem.gradeScale,
      mergeIncomingNotifications,
      mergeUserProfilePreservingSession,
      notices,
      notifications,
      phoneRegistry,
      pushToast,
      refreshServerState,
      results,
      schoolExpenses,
      setNotificationsIfChanged,
      settings,
      staff,
      students,
      teacherSalaries,
      users,
    ]
  );

  // Preserve backward-compatible refreshAppData alias pointing to fast incremental syncLatestChanges
  const refreshAppData = syncLatestChanges;

  // Non-destructive Update Button handler:
  // 1. Unregisters outdated Service Workers & deletes HTTP Cache Storage buckets
  //    WITHOUT touching localStorage or IndexedDB school records / login credentials.
  // 2. Re-fetches fresh manifest.json & version.json with ?v=<timestamp> & cache: 'no-store'.
  // 3. Merges all latest school records immediately into running React state without page reload.
  // 4. Displays clear feedback: "Checking for updates..." -> "Updated to latest version".
  const checkAndApplyAppUpdate = useCallback(async () => {
    if (appUpdateInFlightRef.current) return;
    appUpdateInFlightRef.current = true;
    if (appUpdateResetTimerRef.current !== null) {
      window.clearTimeout(appUpdateResetTimerRef.current);
      appUpdateResetTimerRef.current = null;
    }

    setAppUpdateStatus('checking');
    pushToast(
      'info',
      uiLanguageRef.current === 'bn' ? 'আপডেট খোঁজা হচ্ছে...' : 'Checking for updates...'
    );

    const minUpdateDelay = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 480);
    });

    try {
      await performInPlaceAppUpdate();
      await syncLatestChanges({ silentToast: true, source: 'update' });
      await minUpdateDelay;
      setAppUpdateStatus('updated');
      pushToast(
        'success',
        uiLanguageRef.current === 'bn'
          ? 'সর্বশেষ সংস্করণে আপডেট হয়েছে'
          : 'Updated to latest version'
      );
      appUpdateResetTimerRef.current = window.setTimeout(() => {
        setAppUpdateStatus('idle');
        appUpdateResetTimerRef.current = null;
      }, 3500);
    } catch {
      await minUpdateDelay;
      setAppUpdateStatus('idle');
      pushToast(
        'info',
        uiLanguageRef.current === 'bn'
          ? 'অফলাইন অবস্থায় সংরক্ষিত তথ্য অক্ষত রাখা হয়েছে'
          : 'Saved local data preserved while offline'
      );
    } finally {
      appUpdateInFlightRef.current = false;
    }
  }, [pushToast, syncLatestChanges]);

  // Instant live marks sync for Tabulation Sheet (Tabulation-1 & Tabulation-2) & MarkSheet views.
  // In Firestore mode, fetches fresh `/marks` and `/results` from the cloud; in Mobile mode,
  // triggers a non-destructive multi-device merge pull so cross-device marks appear immediately.
  const syncLiveMarksNow = useCallback(
    async (opts?: { force?: boolean }) => {
      if (!authUser) return;
      const now = Date.now();
      if (!opts?.force && now - lastLiveSyncAtRef.current < 4000) return;
      lastLiveSyncAtRef.current = now;
      setMarksSyncing(true);
      try {
        if (!isMobileMode && firebaseUser) {
          const [marksSnap, resultsSnap] = await Promise.all([
            getDocs(query(collection(db, 'marks'), where('schoolId', '==', SCHOOL_ID))),
            getDocs(query(collection(db, 'results'), where('schoolId', '==', SCHOOL_ID))),
          ]);
          const fetchedAtomic = marksSnap.docs.map(
            (d) => ({ ...(d.data() as Omit<SubjectMarkCloudDoc, 'id'>), id: d.id }) as SubjectMarkCloudDoc
          );
          const fetchedResults = resultsSnap.docs.map(
            (d) => ({ ...(d.data() as Omit<ExamResultRecord, 'id'>), id: d.id }) as ExamResultRecord
          );
          const deletedSet = new Set(getExplicitDeletedIdsSync());
          const filteredResults = fetchedResults.filter((r) => !deletedSet.has(r.id));
          setAtomicMarks(fetchedAtomic);
          setResults((prev) => {
            const merged = mergeExamResultLists(filteredResults, prev, markSystem.gradeScale, deletedSet);
            void persistResultsLocally(merged);
            return merged;
          });
        } else if (isMobileMode) {
          await refreshAppData({ silentToast: true });
        }
      } catch {
        // Offline cache remains visible seamlessly
      } finally {
        setMarksSyncing(false);
      }
    },
    [authUser, firebaseUser, isMobileMode, markSystem.gradeScale, refreshAppData]
  );

  // One-time initial cloud merge on login (NO periodic setInterval polling and NO focus/visibilitychange resets
  // that would interrupt active Mark Entry inputs, Profile editing, or open forms).
  const refreshAppDataRef = useRef(refreshAppData);
  refreshAppDataRef.current = refreshAppData;
  const bootMergedSessionUidRef = useRef<string>('');
  const activeSessionUid = authUser?.uid || '';
  useEffect(() => {
    if (!isMobileMode || !activeSessionUid) {
      bootMergedSessionUidRef.current = '';
      return;
    }

    let bootTimer: number | null = null;
    if (bootMergedSessionUidRef.current !== activeSessionUid) {
      bootMergedSessionUidRef.current = activeSessionUid;
      bootTimer = window.setTimeout(() => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        void refreshAppDataRef.current({ silentToast: true });
      }, 1200);
    }

    // Only sync when coming back online if there are unsynced offline changes queued
    const handleReconnectOnline = () => {
      if (getGdrivePendingSync()) {
        void refreshAppDataRef.current({ silentToast: true });
      }
    };

    window.addEventListener('online', handleReconnectOnline);
    return () => {
      if (bootTimer !== null) window.clearTimeout(bootTimer);
      window.removeEventListener('online', handleReconnectOnline);
    };
  }, [activeSessionUid, isMobileMode]);

  const effectiveSettings = useMemo<SchoolSettings>(
    () => ({
      ...settings,
      googleDriveBackupUrl: resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl),
      language: uiLanguage,
    }),
    [settings, uiLanguage]
  );

  const schoolLogoUrl = resolveSchoolLogoUrl(effectiveSettings.schoolLogoUrl);

  const value: SchoolContextValue = {
    authUser,
    authLoading,
    authSigningIn,
    needsInitialSetup,
    canInitialRestore,
    currentProfile,
    effectiveRole,
    rolePreview,
    setRolePreview,
    language: uiLanguage,
    setLanguage,
    settings: effectiveSettings,
    schoolLogoUrl,
    users,
    students: canonicalStudents,
    linkedStudents,
    linkedStudent,
    siblingAccounts,
    familySiblings,
    staff,
    attendance,
    notices,
    admissions,
    examRoutines,
    examRoutineSheets,
    examSchedules,
    results: effectiveResults,
    fees,
    teacherSalaries,
    schoolExpenses,
    leaves,
    certificates,
    notifications,
    adminApprovalRequests,
    phoneRegistry,
    toasts,
    pushToast,
    dismissToast,
    loginWithMobile,
    switchSiblingAccount,
    registerWithMobile,
    loginWithGoogle,
    logout,
    changePassword,
    saveSettings,
    markSystem,
    saveMarkSystem,
    saveSubjectMarkRule,
    saveExamSubjectMarkRule,
    updateOwnProfile,
    updateUserAccount,
    markHeadteacherResigned,
    transferHeadteacherRole,
    rejectAndDeleteUser,
    addStudent,
    updateStudent,
    archiveStudentToStore,
    restoreStudentFromStore,
    deleteStudent,
    restoreHiddenClassStudents,
    promoteStudents,
    applyPromotionDemotion,
    addStaff,
    updateStaff,
    archiveStaffToStore,
    restoreStaffFromStore,
    deleteStaff,
    markStudentAttendance,
    markStaffCheckIn,
    markStaffCheckOut,
    markBypassPresent,
    createNotice,
    toggleArchiveNotice,
    updateNotice,
    togglePinNotice,
    deleteNotice,
    togglePostLike,
    submitAdmission,
    updateAdmission,
    approveAdmission,
    rejectAndDeleteAdmission,
    syncMarksheetSnapshot,
    addExamRoutine,
    deleteExamRoutine,
    saveExamRoutineSheet,
    approveExamRoutineSheet,
    rejectExamRoutineSheet,
    deleteExamRoutineSheet,
    saveExamSchedule,
    approveExamScheduleInitial,
    approveExamScheduleChange,
    rejectExamSchedule,
    saveExamResult,
    saveSubjectMarksBatch,
    collectFee,
    updateFee,
    deleteFee,
    addStudentExtraDue,
    removeStudentExtraDue,
    updateStaffMonthlySalary,
    markStaffResigned,
    reactivateResignedStaff,
    recordTeacherSalary,
    deleteTeacherSalary,
    addSchoolExpense,
    updateSchoolExpense,
    deleteSchoolExpense,
    submitLeave,
    approveLeave,
    rejectAndDeleteLeave,
    issueCertificate,
    triggerNotification,
    markNotificationRead,
    markAllNotificationsRead,
    submitLateAlarmReason,
    submitAdminApprovalRequest,
    approveAdminApprovalRequest,
    rejectAdminApprovalRequest,
    exportSchoolBackup,
    restoreSchoolBackup,
    cloudSyncStatus,
    cloudLastSyncAt,
    cloudSyncError,
    autoRestoringFromDrive,
    isOnline,
    saveAndTestGoogleDriveSync,
    syncNowToGoogleDrive,
    restoreFromGoogleDrive,
    isRefreshingAppData,
    homeSyncStatus,
    appUpdateStatus,
    lastSyncedAt,
    marksSyncing,
    syncLiveMarksNow,
    syncLatestChanges,
    refreshAppData,
    checkAndApplyAppUpdate,
    activeEntityProfile,
    openEntityProfile,
    closeEntityProfile,
    accountMatchPairs,
    activeAccountMatchPairKey,
    openAccountMatchReview,
    closeAccountMatchReview,
    keepBothMatchedAccounts,
    manualMergeOrRemoveDuplicateAccount,
  };

  return <SchoolContext.Provider value={value}>{children}</SchoolContext.Provider>;
};

export function useSchool() {
  const ctx = useContext(SchoolContext);
  if (!ctx) {
    throw new Error('useSchool must be used inside SchoolProvider');
  }
  return ctx;
}
