import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Banknote,
  Bell,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  DatabaseBackup,
  Download,
  ExternalLink,
  GraduationCap,
  KeyRound,
  Languages,
  Lock,
  MapPin,
  MessageSquareCode,
  Navigation,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  CAMPUS_RADIUS_PRESET_METERS,
  captureLiveHighAccuracyPosition,
  DEFAULT_CAMPUS_GEOFENCE_RADIUS_METERS,
  DEFAULT_CAMPUS_MAP_URL,
  isValidGpsCoordinate,
  MAX_CAMPUS_GEOFENCE_RADIUS_METERS,
  MIN_CAMPUS_GEOFENCE_RADIUS_METERS,
  normalizeCampusRadiusMeters,
  parsePastedCoordinates,
  sanitizeCampusMapUrl,
} from '../../lib/geofence';
import { playNotificationChime } from '../../lib/notificationSound';
import {
  formatSyncTimestampDMYHM,
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  isValidGoogleDriveWebhookUrl,
  resolveEffectiveGdriveUrl,
} from '../../lib/googleDriveSync';
import { findLinkedUserForStaff } from '../../lib/performance';
import {
  fmtDigits,
  localizeClassName,
  localizeRole,
  localizeStatus,
  tx,
} from '../../lib/i18n';
import { downloadUniversalBlob } from '../../lib/universalDownload';
import {
  canAccessShortcut,
  evaluateAttendanceCutoffState,
  formatDateDMY,
  formatTime12h,
  getCurrentHHMM,
  getRoleLabel,
  getTodayISO,
  isSamePhoneNumber,
  isStaffArchivedToStore,
  isStudentArchivedToStore,
  isStudentGraduated,
  normalizeBdPhone,
  normalizeLocalDateISO,
  normalizeTimeTo24h,
  SCHOOL_LOGO_URL,
  validateAttendanceScheduleTimes,
} from '../../lib/utils';
import {
  CLASS_LIST,
  type ClassTeacherAssignment,
  type SubPageId,
  type UserProfile,
  type UserRole,
} from '../../types';
import { AdminEditUserModal } from '../AdminEditUserModal';
import { ChangePasswordSection } from '../ChangePasswordSection';
import { ConfirmModal } from '../ConfirmModal';
import { FeeStructureEditor } from '../FeeStructureEditor';
import { GovernmentLeaveListSection } from '../GovernmentLeaveListSection';
import { MarkSystemEditor } from '../MarkSystemEditor';
import { PersonalInfoSettingsSection } from '../PersonalInfoSettingsSection';
import { SignaturePad } from '../SignaturePad';
import { TeacherSalarySettingsSection } from '../TeacherSalarySettingsSection';
import { GraduatedFiveSection } from './GraduatedFiveSection';
import { StoreAccountSection } from './StoreAccountSection';

export type SettingsPageKey =
  | 'personal_info'
  | 'password_security'
  | 'school_identity'
  | 'classes_subjects_routines'
  | 'attendance_qr_rules'
  | 'govt_holidays'
  | 'teacher_salary'
  | 'student_fee_structure'
  | 'language'
  | 'notifications_alerts'
  | 'store_account'
  | 'graduated_five'
  | 'roles_accounts'
  | 'backup_sync';

interface SettingsItemMeta {
  key: SettingsPageKey;
  categoryId: string;
  titleEn: string;
  titleBn: string;
  subtitleEn: string;
  subtitleBn: string;
  keywords: string;
  iconBg: string;
  iconColor: string;
  icon: React.ReactNode;
  visible: boolean;
  metaNote?: string;
  metaNoteTone?: 'amber' | 'blue' | 'emerald' | 'rose';
}

interface SettingsCategoryMeta {
  id: string;
  titleEn: string;
  titleBn: string;
  visible: boolean;
}

interface LocalNotificationPrefs {
  soundEnabled: boolean;
  approvalAlerts: boolean;
  noticeAlerts: boolean;
  attendanceAlerts: boolean;
  resultAlerts: boolean;
}

const LOCAL_NOTIF_PREFS_KEY = 'ccs_user_notification_prefs_v1';

function loadLocalNotificationPrefs(): LocalNotificationPrefs {
  try {
    const raw = window.localStorage.getItem(LOCAL_NOTIF_PREFS_KEY);
    if (!raw) {
      return {
        soundEnabled: true,
        approvalAlerts: true,
        noticeAlerts: true,
        attendanceAlerts: true,
        resultAlerts: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<LocalNotificationPrefs>;
    return {
      soundEnabled: parsed.soundEnabled !== false,
      approvalAlerts: parsed.approvalAlerts !== false,
      noticeAlerts: parsed.noticeAlerts !== false,
      attendanceAlerts: parsed.attendanceAlerts !== false,
      resultAlerts: parsed.resultAlerts !== false,
    };
  } catch {
    return {
      soundEnabled: true,
      approvalAlerts: true,
      noticeAlerts: true,
      attendanceAlerts: true,
      resultAlerts: true,
    };
  }
}

interface SettingsDrilldownViewProps {
  activePage: SettingsPageKey | null;
  onSelectPage: (page: SettingsPageKey) => void;
  onBackFromPage: () => void;
  onBackToMenu: () => void;
  onOpenSubPage: (page: SubPageId) => void;
}

export const SettingsDrilldownView: React.FC<SettingsDrilldownViewProps> = ({
  activePage,
  onSelectPage,
  onBackFromPage,
  onBackToMenu,
  onOpenSubPage,
}) => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    rolePreview,
    setRolePreview,
    language,
    setLanguage,
    settings,
    users,
    students,
    staff,
    saveSettings,
    updateUserAccount,
    transferHeadteacherRole,
    rejectAndDeleteUser,
    exportSchoolBackup,
    restoreSchoolBackup,
    cloudSyncStatus,
    cloudLastSyncAt,
    cloudSyncError,
    saveAndTestGoogleDriveSync,
    syncNowToGoogleDrive,
    restoreFromGoogleDrive,
    appUpdateStatus,
    checkAndApplyAppUpdate,
    pushToast,
  } = useSchool();

  const [searchQuery, setSearchQuery] = useState('');
  const [classesSubTab, setClassesSubTab] = useState<'subjects' | 'class_teachers' | 'routines'>(
    'subjects'
  );
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [capturingGps, setCapturingGps] = useState(false);

  // Google Drive backup state
  const [gdriveUrlInput, setGdriveUrlInput] = useState<string>(() =>
    resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl)
  );
  useEffect(() => {
    const active = resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl);
    if (active) {
      setGdriveUrlInput((prev) => (prev.trim() ? prev : active));
    }
  }, [settings.googleDriveBackupUrl]);
  const [testingGdrive, setTestingGdrive] = useState(false);
  const [restoringGdrive, setRestoringGdrive] = useState(false);
  const [confirmGdriveRestoreOpen, setConfirmGdriveRestoreOpen] = useState(false);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [pendingRestoreJson, setPendingRestoreJson] = useState<string | null>(null);

  // Role & Account Control modals/state
  const [editUserTarget, setEditUserTarget] = useState<UserProfile | null>(null);
  const [rejectUserTarget, setRejectUserTarget] = useState<UserProfile | null>(null);
  const [selectedTransferTargetId, setSelectedTransferTargetId] = useState<string>('');
  const [transferConfirmUser, setTransferConfirmUser] = useState<UserProfile | null>(null);
  const [transferringHeadteacher, setTransferringHeadteacher] = useState(false);

  // Local notification preferences (all roles)
  const [localNotifPrefs, setLocalNotifPrefs] = useState<LocalNotificationPrefs>(() =>
    loadLocalNotificationPrefs()
  );

  const toggleLocalNotifPref = (field: keyof LocalNotificationPrefs) => {
    setLocalNotifPrefs((prev) => {
      const nextValue = !prev[field];
      const next = { ...prev, [field]: nextValue };
      try {
        window.localStorage.setItem(LOCAL_NOTIF_PREFS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota failures
      }
      if (field === 'soundEnabled' && nextValue) {
        playNotificationChime({ force: true });
      }
      return next;
    });
  };

  // School Identity & Codes form
  const buildAcademicFormState = () => ({
    language,
    academicSession: settings.academicSession,
    schoolName: settings.schoolName,
    schoolNameBn: settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
    eiin: settings.eiin,
    schoolCode: settings.schoolCode || '491957',
    emisCode:
      !settings.emisCode || settings.emisCode === '00702040143'
        ? '0070240143'
        : settings.emisCode,
    isActiveStatus: settings.isActiveStatus !== false,
    teachingApproved: settings.teachingApproved !== false,
    division: settings.division && !/rangpur/i.test(settings.division) ? settings.division : '',
    divisionBn:
      settings.divisionBn && !/রংপুর/.test(settings.divisionBn) ? settings.divisionBn : '',
    district: settings.district || 'Thakurgaon',
    districtBn: settings.districtBn || 'ঠাকুরগাঁও',
    upazila: settings.upazila || 'Ranishankail',
    upazilaBn: settings.upazilaBn || 'রানীসংকৈল',
    cluster: settings.cluster || 'Kadihat',
    clusterBn: settings.clusterBn || 'কাদিহাট',
    unionWard:
      settings.unionWard && !/dharmagarh/i.test(settings.unionWard)
        ? settings.unionWard
        : 'Council Bazar',
    unionWardBn:
      settings.unionWardBn && !/ধর্মগ/i.test(settings.unionWardBn)
        ? settings.unionWardBn
        : 'কাউন্সিল বাজার',
    schoolType: settings.schoolType || 'Kindergarten',
    schoolTypeBn: settings.schoolTypeBn || 'কিন্ডারগার্টেন',
    schoolGrade: settings.schoolGrade || 'Not Applicable',
    schoolGradeBn: settings.schoolGradeBn || 'প্রযোজ্য নয়',
    approvedPosts: settings.approvedPosts ?? 8,
    vacantPosts: settings.vacantPosts ?? 0,
    reservedPosts: settings.reservedPosts ?? 0,
    isModelSchool: Boolean(settings.isModelSchool),
    headteacherName: settings.headteacherName || 'Md. Sohel Rana',
    headteacherNameBn: settings.headteacherNameBn || 'মোঃ সোহেল রানা',
    headteacherSignature: settings.headteacherSignature || '',
    establishedYear: settings.establishedYear || '2024',
    address:
      settings.address && !/dharmagarh|ধর্মগ|ranisonkail/i.test(settings.address)
        ? settings.address
        : 'Council Bazar, Ranishankail, Thakurgaon',
  });

  const [academicForm, setAcademicForm] = useState(buildAcademicFormState);

  // Attendance & QR Geofence form
  const buildGpsFormState = () => ({
    schoolLat: Number.isFinite(Number(settings.schoolLat)) ? String(settings.schoolLat) : '25.8856',
    schoolLng: Number.isFinite(Number(settings.schoolLng)) ? String(settings.schoolLng) : '88.2672',
    geofenceRadiusMeters: String(normalizeCampusRadiusMeters(settings.geofenceRadiusMeters)),
    campusMapUrl: sanitizeCampusMapUrl(settings.campusMapUrl),
    attendanceStartTime: normalizeTimeTo24h(settings.attendanceStartTime) || '08:00',
    lateThresholdTime: normalizeTimeTo24h(settings.lateThresholdTime) || '08:30',
    standardOutTime: normalizeTimeTo24h(settings.standardOutTime) || '14:00',
    attendanceCutoffTime: normalizeTimeTo24h(settings.attendanceCutoffTime) || '10:30',
    attendanceCutoffEnabled: settings.attendanceCutoffEnabled !== false,
    schoolHolidays: Array.isArray(settings.schoolHolidays) ? settings.schoolHolidays : [],
  });

  const [gpsForm, setGpsForm] = useState(buildGpsFormState);
  const [pasteCoordsInput, setPasteCoordsInput] = useState('');
  const [pasteCoordsFeedback, setPasteCoordsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [newHolidayDate, setNewHolidayDate] = useState<string>('');
  const [gpsSaveError, setGpsSaveError] = useState<string | null>(null);
  const [gpsSaveSuccess, setGpsSaveSuccess] = useState(false);
  const [settingsLiveHHMM, setSettingsLiveHHMM] = useState<string>(() => getCurrentHHMM());

  // SMS & Notification Gateway form
  const [smsForm, setSmsForm] = useState({
    smsProvider: settings.smsProvider,
    smsSenderId: settings.smsSenderId,
    smsApiUrl: settings.smsApiUrl,
    smsAutoAttendance: settings.smsAutoAttendance,
    smsAutoFees: settings.smsAutoFees,
    smsAutoNotice: settings.smsAutoNotice,
  });

  // Class Teachers draft
  const [classTeachersDraft, setClassTeachersDraft] = useState<
    Record<string, ClassTeacherAssignment>
  >(() => ({ ...(settings.classTeachers || {}) }));

  // Sync forms when entering their respective dedicated Level 2 screen
  useEffect(() => {
    if (activePage === 'school_identity') {
      setAcademicForm(buildAcademicFormState());
    } else if (activePage === 'attendance_qr_rules') {
      setGpsSaveError(null);
      setGpsSaveSuccess(false);
      setPasteCoordsInput('');
      setPasteCoordsFeedback(null);
      setGpsForm(buildGpsFormState());
    } else if (activePage === 'classes_subjects_routines') {
      setClassTeachersDraft({ ...(settings.classTeachers || {}) });
    } else if (activePage === 'notifications_alerts') {
      setSmsForm({
        smsProvider: settings.smsProvider,
        smsSenderId: settings.smsSenderId,
        smsApiUrl: settings.smsApiUrl,
        smsAutoAttendance: settings.smsAutoAttendance,
        smsAutoFees: settings.smsAutoFees,
        smsAutoNotice: settings.smsAutoNotice,
      });
    } else if (activePage === 'backup_sync') {
      setGdriveUrlInput(resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePage]);

  useEffect(() => {
    if (activePage !== 'attendance_qr_rules') return;
    setSettingsLiveHHMM(getCurrentHHMM());
    const timer = window.setInterval(() => {
      setSettingsLiveHHMM(getCurrentHHMM());
    }, 15000);
    return () => window.clearInterval(timer);
  }, [activePage]);

  const isActualHeadteacher =
    currentProfile?.role === 'headteacher' && currentProfile?.status === 'approved';
  const canEditSettings = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const canAccessFinanceSetup =
    canEditSettings && canAccessShortcut(effectiveRole, 'economic_account');

  const pendingUsersCount = users.filter((u) => u.status === 'pending').length;
  const approvedHeadteachers = users.filter(
    (u) => u.role === 'headteacher' && u.status === 'approved'
  );
  const approvedHeadteacherCount = approvedHeadteachers.length;
  const transferCandidates = users.filter(
    (u) =>
      u.status === 'approved' &&
      u.role !== 'headteacher' &&
      u.role !== 'student' &&
      u.uid !== 'core_admin_main'
  );

  // Deduplicated list of teachers/leadership available for Class Teacher assignment
  const classTeacherCandidates = useMemo(() => {
    const list: Array<{
      key: string;
      staffId: string;
      userId: string;
      name: string;
      nameBn: string;
      phone: string;
      roleType: string;
      hasSignature: boolean;
    }> = [];
    const seenPhones = new Set<string>();
    const seenIds = new Set<string>();

    for (const m of staff) {
      if (m.status === 'inactive') continue;
      if (!['headteacher', 'assistant_headteacher', 'teacher'].includes(m.roleType)) continue;
      const linkedUsr = findLinkedUserForStaff(m, users);
      const phone = m.normalizedPhone || linkedUsr?.normalizedPhone || '';
      const phoneKey = normalizeBdPhone(phone);
      if (phoneKey) seenPhones.add(phoneKey);
      seenIds.add(m.id);
      list.push({
        key: m.id,
        staffId: m.id,
        userId: linkedUsr?.uid || '',
        name: m.fullName,
        nameBn: m.fullNameBn || linkedUsr?.fullNameBn || '',
        phone,
        roleType: m.roleType,
        hasSignature: Boolean(m.signatureDataUrl || linkedUsr?.signatureDataUrl),
      });
    }

    for (const u of users) {
      if (u.status !== 'approved') continue;
      if (!['headteacher', 'assistant_headteacher', 'teacher'].includes(u.role)) continue;
      const uPhoneKey = normalizeBdPhone(u.normalizedPhone || u.phoneNumber);
      if (uPhoneKey && seenPhones.has(uPhoneKey)) continue;
      if (seenIds.has(u.uid)) continue;
      list.push({
        key: u.uid,
        staffId: '',
        userId: u.uid,
        name: u.fullName,
        nameBn: u.fullNameBn || '',
        phone: u.normalizedPhone || '',
        roleType: u.role,
        hasSignature: Boolean(u.signatureDataUrl),
      });
    }
    return list;
  }, [staff, users]);

  // Handlers
  const handleCaptureLiveCampusGps = async () => {
    if (!canEditSettings) {
      pushToast(
        'error',
        tx(
          language,
          'Only Headteacher (Md. Sohel Rana) or Admin can update School Campus GPS coordinates.',
          'শুধুমাত্র প্রধান শিক্ষক (মোঃ সোহেল রানা) বা অ্যাডমিন স্কুল ক্যাম্পাসের জিপিএস অবস্থান পরিবর্তন করতে পারবেন।'
        )
      );
      return;
    }
    setGpsSaveError(null);
    setGpsSaveSuccess(false);
    setCapturingGps(true);
    try {
      const result = await captureLiveHighAccuracyPosition();
      if (!result.ok) {
        const msg = language === 'bn' ? result.detailBn : result.detailEn;
        setGpsSaveError(msg);
        pushToast('error', msg);
        return;
      }
      const { lat, lng, accuracyMeters } = result.position;
      const lockedRadius = normalizeCampusRadiusMeters(gpsForm.geofenceRadiusMeters);
      const lockedMapUrl = sanitizeCampusMapUrl(gpsForm.campusMapUrl);
      await saveSettings({
        schoolLat: lat,
        schoolLng: lng,
        geofenceRadiusMeters: lockedRadius,
        campusMapUrl: lockedMapUrl,
      });
      setGpsForm((prev) => ({
        ...prev,
        schoolLat: lat.toFixed(6),
        schoolLng: lng.toFixed(6),
        geofenceRadiusMeters: String(lockedRadius),
        campusMapUrl: lockedMapUrl,
      }));
      setGpsSaveSuccess(true);
      pushToast(
        'success',
        tx(
          language,
          `School Campus GPS locked at ${lat.toFixed(6)}, ${lng.toFixed(6)} (Radius: ${lockedRadius}m${accuracyMeters ? `, GPS ±${accuracyMeters}m` : ''}).`,
          `স্কুল ক্যাম্পাস জিপিএস লক করা হয়েছে: ${fmtDigits(lat.toFixed(6), 'bn')}, ${fmtDigits(lng.toFixed(6), 'bn')} (সীমা: ${fmtDigits(lockedRadius, 'bn')} মি.)।`
        )
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(
              language,
              'Unable to lock School Campus GPS coordinates.',
              'স্কুল ক্যাম্পাসের জিপিএস অবস্থান লক করা যায়নি।'
            );
      setGpsSaveError(msg);
      pushToast('error', msg);
    } finally {
      setCapturingGps(false);
    }
  };

  const handleDownloadBackup = async () => {
    const data = exportSchoolBackup();
    const blob = new Blob([data], { type: 'application/json' });
    const outcome = await downloadUniversalBlob(
      blob,
      `ccs-school-backup-${getTodayISO()}.json`,
      'application/json'
    );
    if (outcome !== 'cancelled') {
      pushToast(
        'success',
        tx(
          language,
          'Full school database backup downloaded',
          'বিদ্যালয়ের সম্পূর্ণ ডাটাবেজ ব্যাকআপ ডাউনলোড হয়েছে'
        )
      );
    }
  };

  const handleSelectRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPendingRestoreJson(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Facebook-style Role-Aware Categories & Items
  const categories: SettingsCategoryMeta[] = [
    {
      id: 'account_profile',
      titleEn: 'Account & Profile',
      titleBn: 'অ্যাকাউন্ট ও প্রোফাইল',
      visible: true,
    },
    {
      id: 'school_academic',
      titleEn: 'School & Academic Control',
      titleBn: 'বিদ্যালয় ও একাডেমিক নিয়ন্ত্রণ',
      visible: canEditSettings,
    },
    {
      id: 'finance_payroll',
      titleEn: 'Finance & Payroll Setup',
      titleBn: 'আর্থিক ও বেতন সেটআপ',
      visible: canAccessFinanceSetup,
    },
    {
      id: 'preferences_notifications',
      titleEn: 'Preferences & Notifications',
      titleBn: 'পছন্দসমূহ ও বিজ্ঞপ্তি',
      visible: true,
    },
    {
      id: 'archives_graduated',
      titleEn: 'Archives & Graduated Records',
      titleBn: 'আর্কাইভ ও উত্তীর্ণ শিক্ষার্থী',
      visible: canEditSettings || effectiveRole === 'assistant_headteacher' || effectiveRole === 'teacher',
    },
    {
      id: 'admin_system',
      titleEn: 'Administration & Backup',
      titleBn: 'প্রশাসন ও ব্যাকআপ',
      visible: canEditSettings,
    },
  ];

  const storeAccountCount = useMemo(
    () =>
      students.filter((s) => isStudentArchivedToStore(s)).length +
      staff.filter((m) => isStaffArchivedToStore(m)).length,
    [staff, students]
  );

  const graduatedFiveCount = useMemo(
    () => students.filter((s) => isStudentGraduated(s)).length,
    [students]
  );

  const backupSubtitleEn =
    cloudSyncStatus === 'synced'
      ? `Drive synced${cloudLastSyncAt ? ` · ${formatSyncTimestampDMYHM(cloudLastSyncAt, 'en')}` : ''}`
      : cloudSyncStatus === 'syncing'
        ? 'Syncing to Google Drive...'
        : cloudSyncStatus === 'offline'
          ? 'Offline · Will sync automatically'
          : cloudSyncStatus === 'error'
            ? 'Sync error · Tap to review'
            : 'Auto-backup, cloud restore & JSON export';

  const backupSubtitleBn =
    cloudSyncStatus === 'synced'
      ? `ড্রাইভ সিঙ্ক সম্পন্ন${cloudLastSyncAt ? ` · ${formatSyncTimestampDMYHM(cloudLastSyncAt, 'bn')}` : ''}`
      : cloudSyncStatus === 'syncing'
        ? 'গুগল ড্রাইভে সিঙ্ক হচ্ছে...'
        : cloudSyncStatus === 'offline'
          ? 'অফলাইন · ইন্টারনেট এলে স্বয়ংক্রিয় সিঙ্ক হবে'
          : cloudSyncStatus === 'error'
            ? 'সিঙ্ক ত্রুটি · যাচাই করুন'
            : 'অটো-ব্যাকআপ, ক্লাউড পুনরুদ্ধার ও ডাটা সিঙ্ক';

  const allItems: SettingsItemMeta[] = [
    // 1. Account & Profile (All Roles)
    {
      key: 'personal_info',
      categoryId: 'account_profile',
      titleEn: 'Personal Information',
      titleBn: 'ব্যক্তিগত তথ্য',
      subtitleEn: 'Profile photo, Bangla & English names, assigned classes/subjects, address',
      subtitleBn: 'প্রোফাইল ছবি, বাংলা ও ইংরেজি নাম, নির্ধারিত শ্রেণি ও বিষয়, ঠিকানা',
      keywords:
        'personal details profile photo name bangla english father mother guardian address classes subjects signature',
      iconBg: 'bg-[#E7F3FF]',
      iconColor: 'text-[#1877F2]',
      icon: <UserCog className="w-5 h-5" />,
      visible: true,
    },
    {
      key: 'password_security',
      categoryId: 'account_profile',
      titleEn: 'Password & Security',
      titleBn: 'পাসওয়ার্ড ও নিরাপত্তা',
      subtitleEn: 'Change login password and account security',
      subtitleBn: 'লগইন পাসওয়ার্ড পরিবর্তন ও অ্যাকাউন্ট নিরাপত্তা',
      keywords: 'password security login reset otp change password',
      iconBg: 'bg-amber-50',
      iconColor: 'text-amber-600',
      icon: <KeyRound className="w-5 h-5" />,
      visible: true,
      metaNote: currentProfile?.usingDefaultPassword
        ? tx(language, 'Update recommended', 'আপডেট প্রয়োজন')
        : undefined,
      metaNoteTone: 'amber',
    },

    // 2. School & Academic Control (Admin & Headteacher)
    {
      key: 'school_identity',
      categoryId: 'school_academic',
      titleEn: 'School Identity & Codes',
      titleBn: 'বিদ্যালয়ের পরিচয় ও কোড',
      subtitleEn: `Logo, Headteacher signature, School Code ${settings.schoolCode || '491957'}, EMIS ${settings.emisCode || '0070240143'}`,
      subtitleBn: `লোগো, প্রধান শিক্ষকের স্বাক্ষর, স্কুল কোড ${fmtDigits(settings.schoolCode || '491957', 'bn')}, EMIS ${fmtDigits(settings.emisCode || '0070240143', 'bn')}`,
      keywords:
        'school identity logo headteacher signature code 491957 emis 0070240143 eiin session campus address crest',
      iconBg: 'bg-sky-50',
      iconColor: 'text-sky-600',
      icon: <Building2 className="w-5 h-5" />,
      visible: canEditSettings,
    },
    {
      key: 'classes_subjects_routines',
      categoryId: 'school_academic',
      titleEn: 'Classes, Subjects & Routines',
      titleBn: 'শ্রেণি, বিষয় ও রুটিন',
      subtitleEn: 'Manage classes Play–Five, subjects, and class routines',
      subtitleBn: 'প্লে–পঞ্চম শ্রেণি, বিষয়, নম্বর পদ্ধতি, শ্রেণি শিক্ষক ও রুটিন পরিচালনা',
      keywords:
        'classes play nursery one two three four five subjects marks grading scale class teacher routines schedule',
      iconBg: 'bg-teal-50',
      iconColor: 'text-teal-600',
      icon: <GraduationCap className="w-5 h-5" />,
      visible: canEditSettings,
    },
    {
      key: 'attendance_qr_rules',
      categoryId: 'school_academic',
      titleEn: 'School Campus Geofence & Distance',
      titleBn: 'স্কুল ক্যাম্পাস জিওফেন্স ও দূরত্ব',
      subtitleEn: `Allowed radius: ${fmtDigits(normalizeCampusRadiusMeters(settings.geofenceRadiusMeters), 'en')}m · GPS coordinates, Google Maps link & attendance rules`,
      subtitleBn: `অনুমোদিত দূরত্ব: ${fmtDigits(normalizeCampusRadiusMeters(settings.geofenceRadiusMeters), 'bn')} মিটার · জিপিএস অবস্থান, গুগল ম্যাপস ও হাজিরা সময়সূচি`,
      keywords:
        'school campus geofence distance attendance qr 50m 100m 150m 200m 500m 1000m gps latitude longitude google maps link paste coordinates boundary radius cutoff time late threshold auto absence lock',
      iconBg: 'bg-indigo-50',
      iconColor: 'text-indigo-600',
      icon: <MapPin className="w-5 h-5" />,
      visible: canEditSettings,
    },
    {
      key: 'govt_holidays',
      categoryId: 'school_academic',
      titleEn: 'Government Leave / Holiday List',
      titleBn: 'সরকারি ছুটির তালিকা',
      subtitleEn: 'View, add, edit, or delete official holidays',
      subtitleBn: 'সরকারি ও বিদ্যালয়ের ছুটি দেখুন, যোগ, সম্পাদনা বা মুছুন',
      keywords: 'government leave holiday list calendar eid puja victory day independence friday',
      iconBg: 'bg-emerald-50',
      iconColor: 'text-emerald-600',
      icon: <CalendarDays className="w-5 h-5" />,
      visible: canEditSettings,
    },

    // 3. Finance & Payroll Setup (Headteacher & Admin as permitted)
    {
      key: 'teacher_salary',
      categoryId: 'finance_payroll',
      titleEn: 'Teacher Salary Setup',
      titleBn: 'শিক্ষক বেতন সেটআপ',
      subtitleEn: 'Set individual teacher monthly salary rates & start months',
      subtitleBn: 'শিক্ষকদের মাসিক বেতনের হার ও বেতন শুরুর মাস নির্ধারণ করুন',
      keywords: 'teacher salary payroll monthly rate start month settlement resignation',
      iconBg: 'bg-emerald-50',
      iconColor: 'text-emerald-700',
      icon: <Banknote className="w-5 h-5" />,
      visible: canAccessFinanceSetup,
    },
    {
      key: 'student_fee_structure',
      categoryId: 'finance_payroll',
      titleEn: 'Student Fee Structure',
      titleBn: 'শিক্ষার্থী ফি কাঠামো',
      subtitleEn: 'Configure default monthly, exam, session, and admission fees',
      subtitleBn: 'ডিফল্ট মাসিক, পরীক্ষা, সেশন ও ভর্তি ফি নির্ধারণ করুন',
      keywords: 'student fee structure monthly exam session admission fees tuition taka',
      iconBg: 'bg-orange-50',
      iconColor: 'text-orange-600',
      icon: <Wallet className="w-5 h-5" />,
      visible: canAccessFinanceSetup,
    },

    // 4. Preferences & Notifications (All Roles)
    {
      key: 'language',
      categoryId: 'preferences_notifications',
      titleEn: 'Language / ভাষা',
      titleBn: 'ভাষা / Language',
      subtitleEn:
        language === 'bn'
          ? 'Current: বাংলা · Switch between English and বাংলা'
          : 'Switch app language between English and বাংলা',
      subtitleBn:
        language === 'bn'
          ? 'বর্তমান: বাংলা · ইংরেজি ও বাংলার মধ্যে পরিবর্তন করুন'
          : 'অ্যাপের ভাষা ইংরেজি ও বাংলার মধ্যে পরিবর্তন করুন',
      keywords: 'language bangla english bhasha বাংলা translation locale',
      iconBg: 'bg-violet-50',
      iconColor: 'text-violet-600',
      icon: <Languages className="w-5 h-5" />,
      visible: true,
    },
    {
      key: 'notifications_alerts',
      categoryId: 'preferences_notifications',
      titleEn: 'Notifications & Alerts',
      titleBn: 'বিজ্ঞপ্তি ও সতর্কতা',
      subtitleEn: 'Manage approval alerts and SMS/notification preferences',
      subtitleBn: 'অনুমোদন সতর্কতা ও এসএমএস/বিজ্ঞপ্তি পছন্দ পরিচালনা',
      keywords: 'notifications alerts sms gateway sender id approvals notices absence fee alerts',
      iconBg: 'bg-rose-50',
      iconColor: 'text-rose-600',
      icon: <Bell className="w-5 h-5" />,
      visible: true,
    },

    // 4.5 Archives & Graduated Records
    {
      key: 'store_account',
      categoryId: 'archives_graduated',
      titleEn: 'Store Account',
      titleBn: 'স্টোর অ্যাকাউন্ট',
      subtitleEn: 'Deleted & Left School student and teacher accounts — Restore or Permanently Delete',
      subtitleBn: 'ডিলিটেড ও স্কুল ত্যাগকারী শিক্ষার্থী ও শিক্ষকদের অ্যাকাউন্ট — পুনরুদ্ধার বা স্থায়ীভাবে মুছুন',
      keywords: 'store account deleted left school transferred archive restore permanent delete trash bin',
      iconBg: 'bg-rose-50',
      iconColor: 'text-rose-600',
      icon: <Archive className="w-5 h-5" />,
      visible: canEditSettings,
      metaNote:
        storeAccountCount > 0
          ? `${fmtDigits(storeAccountCount, language)} ${tx(language, 'stored', 'সংরক্ষিত')}`
          : undefined,
      metaNoteTone: 'rose',
    },
    {
      key: 'graduated_five',
      categoryId: 'archives_graduated',
      titleEn: 'Graduated - 5',
      titleBn: 'উত্তীর্ণ - পঞ্চম শ্রেণি (Graduated - 5)',
      subtitleEn: 'Passed Class Five (5) graduates with passing year, roll, GPA, marksheets & certificates',
      subtitleBn: 'পঞ্চম শ্রেণি উত্তীর্ণ শিক্ষার্থীদের পাসের বছর, রোল, জিপিএ, মার্কশিট ও সনদপত্র',
      keywords: 'graduated 5 five class five alumni passed out marksheet certificate gpa passing year',
      iconBg: 'bg-amber-50',
      iconColor: 'text-amber-600',
      icon: <GraduationCap className="w-5 h-5" />,
      visible: canEditSettings || effectiveRole === 'assistant_headteacher' || effectiveRole === 'teacher',
      metaNote:
        graduatedFiveCount > 0
          ? `${fmtDigits(graduatedFiveCount, language)} ${tx(language, 'alumni', 'উত্তীর্ণ')}`
          : undefined,
      metaNoteTone: 'emerald',
    },

    // 5. Administration & Backup (Admin & Headteacher)
    {
      key: 'roles_accounts',
      categoryId: 'admin_system',
      titleEn: 'Roles & Account Approvals',
      titleBn: 'পদ ও অ্যাকাউন্ট অনুমোদন',
      subtitleEn: 'Approve accounts, manage roles & transfer Headteacher leadership',
      subtitleBn: 'অ্যাকাউন্ট অনুমোদন, পদ পরিচালনা ও প্রধান শিক্ষকের দায়িত্ব হস্তান্তর',
      keywords:
        'roles accounts approval pending users headteacher transfer preview role admin teacher student',
      iconBg: 'bg-indigo-50',
      iconColor: 'text-indigo-600',
      icon: <ShieldCheck className="w-5 h-5" />,
      visible: canEditSettings,
      metaNote:
        pendingUsersCount > 0
          ? `${fmtDigits(pendingUsersCount, language)} ${tx(language, 'pending', 'অপেক্ষমাণ')}`
          : undefined,
      metaNoteTone: 'amber',
    },
    {
      key: 'backup_sync',
      categoryId: 'admin_system',
      titleEn: 'Google Drive Backup & Sync',
      titleBn: 'গুগল ড্রাইভ ব্যাকআপ ও সিঙ্ক',
      subtitleEn: backupSubtitleEn,
      subtitleBn: backupSubtitleBn,
      keywords: 'google drive backup sync restore json export cloud database apps script',
      iconBg: 'bg-emerald-50',
      iconColor: 'text-emerald-600',
      icon: <DatabaseBackup className="w-5 h-5" />,
      visible: canEditSettings,
    },
  ];

  const activeItemMeta = activePage
    ? allItems.find((item) => item.key === activePage) || null
    : null;

  // Guard: if role changes (e.g., via Role Preview) and activePage is no longer visible, return to Settings Home
  useEffect(() => {
    if (activePage && (!activeItemMeta || !activeItemMeta.visible)) {
      onBackFromPage();
    }
  }, [activePage, activeItemMeta, onBackFromPage]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredCategories = useMemo(() => {
    return categories
      .filter((cat) => cat.visible)
      .map((cat) => {
        const items = allItems.filter((item) => {
          if (!item.visible || item.categoryId !== cat.id) return false;
          if (!normalizedQuery) return true;
          const haystack = [
            cat.titleEn,
            cat.titleBn,
            item.titleEn,
            item.titleBn,
            item.subtitleEn,
            item.subtitleBn,
            item.keywords,
          ]
            .join(' ')
            .toLowerCase();
          return haystack.includes(normalizedQuery);
        });
        return { ...cat, items };
      })
      .filter((cat) => cat.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canEditSettings,
    canAccessFinanceSetup,
    normalizedQuery,
    language,
    pendingUsersCount,
    storeAccountCount,
    graduatedFiveCount,
    cloudSyncStatus,
    cloudLastSyncAt,
    currentProfile?.usingDefaultPassword,
    settings.schoolCode,
    settings.emisCode,
    settings.geofenceRadiusMeters,
  ]);

  const headerTitle = activeItemMeta
    ? language === 'bn'
      ? activeItemMeta.titleBn
      : activeItemMeta.titleEn
    : tx(language, 'Settings & Privacy', 'সেটিংস ও প্রাইভেসি');

  const handleHeaderBack = () => {
    if (activePage) {
      onBackFromPage();
    } else {
      onBackToMenu();
    }
  };

  // Render Level 2 Specific Setting Screen
  const renderActiveSettingScreen = () => {
    if (!activePage) return null;

    switch (activePage) {
      case 'personal_info':
        return (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
            <PersonalInfoSettingsSection mode="profile" />
          </div>
        );

      case 'password_security':
        return (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
            <ChangePasswordSection />
          </div>
        );

      case 'school_identity':
        return (
          <div className="space-y-4">
            {/* Official School Logo Card (Fixed Built-in Logo — No Upload/Change Option) */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-20 h-20 rounded-full bg-white p-0.5 border-2 border-[#D4A017] overflow-hidden shrink-0 mx-auto sm:mx-0">
                <img
                  src={SCHOOL_LOGO_URL}
                  alt={tx(language, 'Official School Logo', 'বিদ্যালয়ের অফিসিয়াল লোগো')}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-contain"
                />
              </div>
              <div className="flex-1 min-w-0 space-y-1.5 text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#050505]">
                    {tx(language, 'Official School Logo', 'বিদ্যালয়ের অফিসিয়াল লোগো')}
                  </h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#E7F3FF] text-[#1877F2] text-[11px] font-bold">
                    {tx(language, 'Fixed Built-in', 'স্থায়ী নির্ধারিত')}
                  </span>
                </div>
                <p className="text-xs text-[#65676B] leading-relaxed">
                  {tx(
                    language,
                    'Permanently locked to the official Council Collegiate School and College emblem across the app header, login screen, MarkSheets, Tabulation Sheets, Admission Forms, Certificates, and Money Receipts.',
                    'অ্যাপ হেডার, লগইন স্ক্রিন, মার্কশিট, ট্যাবুলেশন শিট, ভর্তি ফরম, সনদপত্র ও মানি রশিদে কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজের অফিসিয়াল লোগো স্থায়ীভাবে নির্ধারিত রয়েছে।'
                  )}
                </p>
              </div>
            </div>

            {/* Headteacher Official Signature Card */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Headteacher Official Signature', 'প্রধান শিক্ষকের অফিসিয়াল স্বাক্ষর')}
                </h3>
                <p className="text-xs text-[#65676B] mt-0.5">
                  {tx(
                    language,
                    'Printed automatically on MarkSheets, Tabulation Sheets, Admit Cards, Certificates, and Admission Forms.',
                    'নম্বরপত্র, ট্যাবুলেশন শিট, প্রবেশপত্র, সনদপত্র ও ভর্তি ফরমে স্বয়ংক্রিয়ভাবে মুদ্রিত হয়।'
                  )}
                </p>
              </div>
              <SignaturePad
                value={academicForm.headteacherSignature}
                onChange={(sig) =>
                  setAcademicForm((prev) => ({ ...prev, headteacherSignature: sig }))
                }
              />
            </div>

            {/* Institution Identity, Codes & Address Card */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Institution Details & Official Codes', 'প্রতিষ্ঠানের তথ্য ও সরকারি কোড')}
                </h3>
                <p className="text-xs text-[#65676B] mt-0.5">
                  {tx(
                    language,
                    'School Code, EMIS Code, academic session, and official print header details.',
                    'স্কুল কোড, EMIS কোড, শিক্ষাবর্ষ ও অফিসিয়াল ডকুমেন্টের তথ্য।'
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Institution Name in Bangla', 'প্রতিষ্ঠানের নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.schoolNameBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, schoolNameBn: e.target.value }))
                    }
                    maxLength={180}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Institution Name in English', 'প্রতিষ্ঠানের নাম (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.schoolName}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, schoolName: e.target.value }))
                    }
                    maxLength={140}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'School Code', 'স্কুল কোড')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.schoolCode}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, schoolCode: e.target.value }))
                    }
                    placeholder=""
                    maxLength={32}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums font-semibold"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'EMIS Code', 'ইএমআইএস কোড')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.emisCode}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, emisCode: e.target.value }))
                    }
                    placeholder=""
                    maxLength={32}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums font-semibold"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Academic Session', 'শিক্ষাবর্ষ')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.academicSession}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, academicSession: e.target.value }))
                    }
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Established Year', 'স্থাপিত সাল')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.establishedYear}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, establishedYear: e.target.value }))
                    }
                    placeholder=""
                    maxLength={16}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Headteacher Name in Bangla', 'প্রধান শিক্ষকের নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.headteacherNameBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, headteacherNameBn: e.target.value }))
                    }
                    maxLength={120}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Headteacher Name in English', 'প্রধান শিক্ষকের নাম (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.headteacherName}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, headteacherName: e.target.value }))
                    }
                    maxLength={120}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Campus Address', 'ক্যাম্পাসের ঠিকানা')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.address}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, address: e.target.value }))
                    }
                    placeholder=""
                    maxLength={240}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Division in Bangla', 'বিভাগ (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.divisionBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, divisionBn: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Division in English', 'বিভাগ (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.division}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, division: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'District in Bangla', 'জেলা (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.districtBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, districtBn: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'District in English', 'জেলা (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.district}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, district: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Upazila/Thana in Bangla', 'উপজেলা/থানা (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.upazilaBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, upazilaBn: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Upazila/Thana in English', 'উপজেলা/থানা (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.upazila}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, upazila: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Cluster in Bangla', 'ক্লাস্টার (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.clusterBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, clusterBn: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Cluster in English', 'ক্লাস্টার (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.cluster}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, cluster: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Union/Ward in Bangla', 'ইউনিয়ন/ওয়ার্ড (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.unionWardBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, unionWardBn: e.target.value }))
                    }
                    maxLength={100}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Union/Ward in English', 'ইউনিয়ন/ওয়ার্ড (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.unionWard}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, unionWard: e.target.value }))
                    }
                    maxLength={100}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'School Type in Bangla', 'বিদ্যালয়ের ধরন (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.schoolTypeBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, schoolTypeBn: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'School Type in English', 'বিদ্যালয়ের ধরন (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.schoolType}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, schoolType: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'School Grade in Bangla', 'বিদ্যালয়ের গ্রেড (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.schoolGradeBn}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, schoolGradeBn: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'School Grade in English', 'বিদ্যালয়ের গ্রেড (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={academicForm.schoolGrade}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, schoolGrade: e.target.value }))
                    }
                    maxLength={80}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>
              </div>

              {/* Sanctioned Posts & Status Flags */}
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Approved Posts', 'অনুমোদিত পদ')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={academicForm.approvedPosts}
                    onChange={(e) =>
                      setAcademicForm((p) => ({
                        ...p,
                        approvedPosts: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="mt-1 w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Vacant Posts', 'শূন্য পদ')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={academicForm.vacantPosts}
                    onChange={(e) =>
                      setAcademicForm((p) => ({
                        ...p,
                        vacantPosts: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="mt-1 w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Reserved Posts', 'সংরক্ষিত পদ')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={academicForm.reservedPosts}
                    onChange={(e) =>
                      setAcademicForm((p) => ({
                        ...p,
                        reservedPosts: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="mt-1 w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="flex items-center gap-2.5 min-h-[44px] rounded-xl bg-[#F0F2F5] px-3.5 text-xs font-semibold text-[#050505] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={academicForm.isActiveStatus}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, isActiveStatus: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1877F2]"
                  />
                  <span>{tx(language, 'Active Institution', 'সক্রিয় প্রতিষ্ঠান')}</span>
                </label>
                <label className="flex items-center gap-2.5 min-h-[44px] rounded-xl bg-[#F0F2F5] px-3.5 text-xs font-semibold text-[#050505] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={academicForm.teachingApproved}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, teachingApproved: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1877F2]"
                  />
                  <span>{tx(language, 'Teaching Approved', 'পাঠদান অনুমোদিত')}</span>
                </label>
                <label className="flex items-center gap-2.5 min-h-[44px] rounded-xl bg-[#F0F2F5] px-3.5 text-xs font-semibold text-[#050505] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={academicForm.isModelSchool}
                    onChange={(e) =>
                      setAcademicForm((p) => ({ ...p, isModelSchool: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1877F2]"
                  />
                  <span>{tx(language, 'Model School', 'মডেল বিদ্যালয়')}</span>
                </label>
              </div>

              <button
                type="button"
                disabled={savingSection === 'academic'}
                onClick={async () => {
                  setSavingSection('academic');
                  try {
                    await saveSettings(academicForm);
                  } finally {
                    setSavingSection(null);
                  }
                }}
                className="w-full min-h-[46px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Save className="w-4 h-4" />
                {savingSection === 'academic'
                  ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                  : tx(language, 'Save School Identity & Codes', 'বিদ্যালয়ের তথ্য ও কোড সংরক্ষণ করুন')}
              </button>
            </div>
          </div>
        );

      case 'classes_subjects_routines':
        return (
          <div className="space-y-4">
            {/* Clean 3-tab segmented control */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-1.5 grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => setClassesSubTab('subjects')}
                className={`min-h-[42px] px-2 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap truncate ${
                  classesSubTab === 'subjects'
                    ? 'bg-[#1877F2] text-white'
                    : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#050505]'
                }`}
              >
                {tx(language, 'Subjects & Marks', 'বিষয় ও নম্বর')}
              </button>
              <button
                type="button"
                onClick={() => setClassesSubTab('class_teachers')}
                className={`min-h-[42px] px-2 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap truncate ${
                  classesSubTab === 'class_teachers'
                    ? 'bg-[#1877F2] text-white'
                    : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#050505]'
                }`}
              >
                {tx(language, 'Class Teachers', 'শ্রেণি শিক্ষক')}
              </button>
              <button
                type="button"
                onClick={() => setClassesSubTab('routines')}
                className={`min-h-[42px] px-2 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap truncate ${
                  classesSubTab === 'routines'
                    ? 'bg-[#1877F2] text-white'
                    : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#050505]'
                }`}
              >
                {tx(language, 'Routines', 'রুটিন')}
              </button>
            </div>

            {classesSubTab === 'subjects' && (
              <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5">
                <MarkSystemEditor compact />
              </div>
            )}

            {classesSubTab === 'class_teachers' && (
              <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-[#050505]">
                    {tx(language, 'Class Teacher Assignment (Play – Five)', 'শ্রেণি শিক্ষক নির্ধারণ (প্লে – পঞ্চম)')}
                  </h3>
                  <p className="text-xs text-[#65676B] mt-0.5">
                    {tx(
                      language,
                      'Assigned Class Teachers appear on MarkSheets and receive attendance alerts.',
                      'নির্ধারিত শ্রেণি শিক্ষকের নাম ও স্বাক্ষর নম্বরপত্রে যুক্ত হয় এবং উপস্থিতি সতর্কতা পান।'
                    )}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {CLASS_LIST.map((clsName) => {
                    const currentAssign = classTeachersDraft[clsName];
                    const selectedKey = currentAssign
                      ? classTeacherCandidates.find(
                          (c) =>
                            (currentAssign.staffId && c.staffId === currentAssign.staffId) ||
                            (currentAssign.userId && c.userId === currentAssign.userId) ||
                            (currentAssign.phone && isSamePhoneNumber(c.phone, currentAssign.phone))
                        )?.key || ''
                      : '';
                    const selectedCand = classTeacherCandidates.find((c) => c.key === selectedKey);

                    return (
                      <div
                        key={clsName}
                        className="rounded-xl p-3.5 border border-[#E4E6EB] bg-[#F7F8FA] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#050505]">
                            {tx(language, 'Class', 'শ্রেণি')} {localizeClassName(clsName, language)}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              selectedCand
                                ? selectedCand.hasSignature
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                                : 'text-[#65676B]'
                            }`}
                          >
                            {selectedCand
                              ? selectedCand.hasSignature
                                ? tx(language, 'Signature ready', 'স্বাক্ষর যুক্ত আছে')
                                : tx(language, 'No signature yet', 'স্বাক্ষর নেই')
                              : tx(language, 'Unassigned', 'নির্ধারিত নয়')}
                          </span>
                        </div>

                        <select
                          value={selectedKey}
                          onChange={(e) => {
                            const key = e.target.value;
                            setClassTeachersDraft((prev) => {
                              const next = { ...prev };
                              if (!key) {
                                delete next[clsName];
                                return next;
                              }
                              const cand = classTeacherCandidates.find((c) => c.key === key);
                              if (cand) {
                                next[clsName] = {
                                  staffId: cand.staffId,
                                  userId: cand.userId,
                                  name: cand.name,
                                  nameBn: cand.nameBn,
                                  phone: cand.phone,
                                  ...(prev[clsName]?.section ? { section: prev[clsName].section } : {}),
                                };
                              }
                              return next;
                            });
                          }}
                          className="w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-xs font-semibold text-[#050505]"
                        >
                          <option value="">
                            {tx(
                              language,
                              '-- Select Class Teacher --',
                              '-- শ্রেণি শিক্ষক নির্বাচন করুন --'
                            )}
                          </option>
                          {classTeacherCandidates.map((cand) => (
                            <option key={cand.key} value={cand.key}>
                              {language === 'bn' ? cand.nameBn || cand.name : cand.name} (
                              {localizeRole(cand.roleType, language)})
                            </option>
                          ))}
                        </select>

                        {currentAssign && (
                          <p className="text-[11px] text-[#65676B] truncate">
                            {language === 'bn'
                              ? currentAssign.nameBn || currentAssign.name
                              : currentAssign.name}
                            {currentAssign.phone
                              ? ` · ${fmtDigits(currentAssign.phone, language)}`
                              : ''}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={savingSection === 'class_teachers'}
                  onClick={async () => {
                    setSavingSection('class_teachers');
                    try {
                      await saveSettings({ classTeachers: classTeachersDraft });
                    } finally {
                      setSavingSection(null);
                    }
                  }}
                  className="w-full min-h-[46px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingSection === 'class_teachers'
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(
                        language,
                        'Save Class Teacher Assignments',
                        'শ্রেণি শিক্ষক নির্ধারণ সংরক্ষণ করুন'
                      )}
                </button>
              </div>
            )}

            {classesSubTab === 'routines' && (
              <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-[#050505]">
                    {tx(language, 'Exam & Class Routines (Play – Five)', 'পরীক্ষা ও শ্রেণি রুটিন (প্লে – পঞ্চম)')}
                  </h3>
                  <p className="text-xs text-[#65676B] mt-1 leading-relaxed">
                    {tx(
                      language,
                      'Create, update, publish, and download A4 exam routines and class schedules for all active classes.',
                      'সকল শ্রেণির পরীক্ষার রুটিন ও সময়সূচি তৈরি, হালনাগাদ, প্রকাশ এবং A4 পিডিএফ ডাউনলোড করুন।'
                    )}
                  </p>
                </div>

                <div className="border-t border-[#E4E6EB] pt-3">
                  <p className="text-xs font-semibold text-[#65676B] mb-1.5">
                    {tx(language, 'Active Classes', 'সক্রিয় শ্রেণিসমূহ')}
                  </p>
                  <p className="text-sm font-semibold text-[#050505]">
                    {CLASS_LIST.map((c) => localizeClassName(c, language)).join(' · ')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenSubPage('exam_routine')}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <CalendarDays className="w-4 h-4" />
                  {tx(language, 'Open Exam & Class Routine Manager', 'রুটিন ম্যানেজার খুলুন')}
                </button>
              </div>
            )}
          </div>
        );

      case 'attendance_qr_rules': {
        if (!canEditSettings) {
          return (
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-6 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#050505]">
                {tx(language, 'Headteacher & Admin Access Only', 'শুধুমাত্র প্রধান শিক্ষক ও অ্যাডমিনের জন্য')}
              </h3>
              <p className="text-xs text-[#65676B] max-w-md mx-auto leading-relaxed">
                {tx(
                  language,
                  'School Campus Geofence & Distance settings can only be viewed and modified by Headteacher Md. Sohel Rana or Admin.',
                  'স্কুল ক্যাম্পাস জিওফেন্স ও দূরত্বের সেটিংস শুধুমাত্র প্রধান শিক্ষক মোঃ সোহেল রানা অথবা অ্যাডমিন পরিবর্তন করতে পারবেন।'
                )}
              </p>
            </div>
          );
        }

        const scheduleValidation = validateAttendanceScheduleTimes(gpsForm);
        const liveCutoffState = evaluateAttendanceCutoffState(gpsForm, settingsLiveHHMM);
        const isScannerAutoLocked = liveCutoffState.isPastCutoff;
        const effectiveMapUrl = sanitizeCampusMapUrl(gpsForm.campusMapUrl);
        const parsedPreviewLat = Number(gpsForm.schoolLat);
        const parsedPreviewLng = Number(gpsForm.schoolLng);
        const hasValidPreviewCoords = isValidGpsCoordinate(parsedPreviewLat, parsedPreviewLng);
        const activeRadiusPreview = normalizeCampusRadiusMeters(gpsForm.geofenceRadiusMeters);

        const applyPastedCoordinates = (rawText: string) => {
          const parsed = parsePastedCoordinates(rawText);
          if (!parsed) {
            setPasteCoordsFeedback({
              type: 'error',
              text: tx(
                language,
                'Could not read coordinates. Paste as "25.9234, 88.2512" or a Google Maps link containing @lat,lng.',
                'সঠিক স্থানাঙ্ক পাওয়া যায়নি। "25.9234, 88.2512" ফরম্যাটে অথবা @lat,lng যুক্ত গুগল ম্যাপস লিংক পেস্ট করুন।'
              ),
            });
            return;
          }
          setGpsSaveError(null);
          setGpsSaveSuccess(false);
          setGpsForm((p) => ({
            ...p,
            schoolLat: parsed.lat.toFixed(6),
            schoolLng: parsed.lng.toFixed(6),
          }));
          setPasteCoordsInput(`${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)}`);
          setPasteCoordsFeedback({
            type: 'success',
            text: tx(
              language,
              `Applied coordinates: ${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)} — tap Save to lock permanently.`,
              `স্থানাঙ্ক বসানো হয়েছে: ${fmtDigits(parsed.lat.toFixed(6), 'bn')}, ${fmtDigits(parsed.lng.toFixed(6), 'bn')} — স্থায়ীভাবে সংরক্ষণ করতে Save বাটনে ট্যাপ করুন।`
            ),
          });
        };

        const validateGeofenceDraft = (): {
          ok: true;
          lat: number;
          lng: number;
          radius: number;
          mapUrl: string;
        } | { ok: false; error: string } => {
          const latNum = Number(gpsForm.schoolLat);
          const lngNum = Number(gpsForm.schoolLng);
          const radiusNum = Math.round(Number(gpsForm.geofenceRadiusMeters));
          const rawMapUrl = String(gpsForm.campusMapUrl || '').trim();

          if (!isValidGpsCoordinate(latNum, lngNum)) {
            return {
              ok: false,
              error: tx(
                language,
                'Please enter valid Campus Latitude (-90 to 90) and Longitude (-180 to 180).',
                'অনুগ্রহ করে সঠিক ক্যাম্পাস অক্ষাংশ (-৯০ থেকে ৯০) ও দ্রাঘিমাংশ (-১৮০ থেকে ১৮০) লিখুন।'
              ),
            };
          }
          if (
            !Number.isFinite(radiusNum) ||
            radiusNum < MIN_CAMPUS_GEOFENCE_RADIUS_METERS ||
            radiusNum > MAX_CAMPUS_GEOFENCE_RADIUS_METERS
          ) {
            return {
              ok: false,
              error: tx(
                language,
                `Allowed Attendance Radius must be between ${MIN_CAMPUS_GEOFENCE_RADIUS_METERS}m and ${MAX_CAMPUS_GEOFENCE_RADIUS_METERS}m.`,
                `অনুমোদিত হাজিরা দূরত্ব ${fmtDigits(MIN_CAMPUS_GEOFENCE_RADIUS_METERS, 'bn')} মিটার থেকে ${fmtDigits(MAX_CAMPUS_GEOFENCE_RADIUS_METERS, 'bn')} মিটারের মধ্যে হতে হবে।`
              ),
            };
          }
          if (rawMapUrl && !/^https?:\/\//i.test(rawMapUrl)) {
            return {
              ok: false,
              error: tx(
                language,
                'Campus Google Maps link must start with https:// or http://.',
                'গুগল ম্যাপস লিংক অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।'
              ),
            };
          }
          return {
            ok: true,
            lat: Number(latNum.toFixed(6)),
            lng: Number(lngNum.toFixed(6)),
            radius: radiusNum,
            mapUrl: sanitizeCampusMapUrl(rawMapUrl),
          };
        };

        const handleSaveGeofenceOnly = async () => {
          setGpsSaveError(null);
          setGpsSaveSuccess(false);
          const geoDraft = validateGeofenceDraft();
          if (!geoDraft.ok) {
            setGpsSaveError(geoDraft.error);
            pushToast('error', geoDraft.error);
            return;
          }

          setSavingSection('geofence');
          try {
            await saveSettings({
              schoolLat: geoDraft.lat,
              schoolLng: geoDraft.lng,
              geofenceRadiusMeters: geoDraft.radius,
              campusMapUrl: geoDraft.mapUrl,
            });
            setGpsForm((prev) => ({
              ...prev,
              schoolLat: geoDraft.lat.toFixed(6),
              schoolLng: geoDraft.lng.toFixed(6),
              geofenceRadiusMeters: String(geoDraft.radius),
              campusMapUrl: geoDraft.mapUrl,
            }));
            setPasteCoordsFeedback(null);
            setGpsSaveSuccess(true);
            pushToast(
              'success',
              tx(
                language,
                `Campus Geofence saved: ${geoDraft.lat.toFixed(6)}, ${geoDraft.lng.toFixed(6)} · Allowed Radius: ${geoDraft.radius}m`,
                `ক্যাম্পাস জিওফেন্স সংরক্ষিত হয়েছে: ${fmtDigits(geoDraft.lat.toFixed(6), 'bn')}, ${fmtDigits(geoDraft.lng.toFixed(6), 'bn')} · অনুমোদিত সীমা: ${fmtDigits(geoDraft.radius, 'bn')} মি.`
              )
            );
          } catch (err) {
            const msg =
              err instanceof Error
                ? err.message
                : tx(
                    language,
                    'Unable to save Campus Geofence & Distance settings.',
                    'ক্যাম্পাস জিওফেন্স ও দূরত্ব সেটিংস সংরক্ষণ করা যায়নি।'
                  );
            setGpsSaveError(msg);
            pushToast('error', msg);
          } finally {
            setSavingSection(null);
          }
        };

        const handleSaveLocationAndTime = async () => {
          setGpsSaveError(null);
          setGpsSaveSuccess(false);

          const geoDraft = validateGeofenceDraft();
          if (!geoDraft.ok) {
            setGpsSaveError(geoDraft.error);
            pushToast('error', geoDraft.error);
            return;
          }

          const validation = validateAttendanceScheduleTimes(gpsForm);
          if (!validation.valid || !validation.normalized) {
            const msg =
              language === 'bn'
                ? validation.errorBn || 'অনুগ্রহ করে সঠিক সময়সূচি নির্ধারণ করুন।'
                : validation.errorEn || 'Please enter a valid school timing schedule.';
            setGpsSaveError(msg);
            pushToast('error', msg);
            return;
          }

          const cleanHolidays = Array.from(
            new Set(
              (gpsForm.schoolHolidays || [])
                .map((d) => normalizeLocalDateISO(d))
                .filter(Boolean)
            )
          )
            .sort()
            .slice(0, 120);

          setSavingSection('gps');
          try {
            await saveSettings({
              schoolLat: geoDraft.lat,
              schoolLng: geoDraft.lng,
              geofenceRadiusMeters: geoDraft.radius,
              campusMapUrl: geoDraft.mapUrl,
              attendanceStartTime: validation.normalized.attendanceStartTime,
              lateThresholdTime: validation.normalized.lateThresholdTime,
              attendanceCutoffTime: validation.normalized.attendanceCutoffTime,
              standardOutTime: validation.normalized.standardOutTime,
              attendanceCutoffEnabled: gpsForm.attendanceCutoffEnabled,
              schoolHolidays: cleanHolidays,
            });
            setGpsForm((prev) => ({
              ...prev,
              schoolLat: geoDraft.lat.toFixed(6),
              schoolLng: geoDraft.lng.toFixed(6),
              geofenceRadiusMeters: String(geoDraft.radius),
              campusMapUrl: geoDraft.mapUrl,
              ...validation.normalized!,
              schoolHolidays: cleanHolidays,
            }));
            setPasteCoordsFeedback(null);
            setGpsSaveSuccess(true);
            pushToast(
              'success',
              tx(language, 'Settings Saved Successfully!', 'সেটিংস সফলভাবে সংরক্ষিত হয়েছে!')
            );
          } catch (err) {
            const msg =
              err instanceof Error
                ? err.message
                : tx(
                    language,
                    'Unable to save Location & Time settings',
                    'লোকেশন ও সময় সেটিংস সংরক্ষণ করা যায়নি'
                  );
            setGpsSaveError(msg);
            pushToast('error', msg);
          } finally {
            setSavingSection(null);
          }
        };

        return (
          <div className="space-y-4">
            {/* School Campus Geofence & Distance Card */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-bold text-[#050505]">
                      {tx(
                        language,
                        'School Campus Geofence & Distance',
                        'স্কুল ক্যাম্পাস জিওফেন্স ও দূরত্ব'
                      )}
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-extrabold uppercase tracking-wide">
                      {tx(language, 'Strict GPS Enforced', 'কঠোর জিপিএস চালু')}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#E7F3FF] border border-[#CFE4FF] text-[#1877F2] text-[10px] font-extrabold uppercase tracking-wide">
                      {tx(language, 'Headteacher / Admin Only', 'প্রধান শিক্ষক / অ্যাডমিন')}
                    </span>
                  </div>
                  <p className="text-xs text-[#65676B] mt-1 leading-relaxed">
                    {tx(
                      language,
                      `Attendance via QR Scanner and Self Check-In is strictly allowed ONLY when the user is within the configured campus radius (default ${DEFAULT_CAMPUS_GEOFENCE_RADIUS_METERS}m). Synced automatically across devices via Google Drive.`,
                      `QR স্ক্যানার ও সেলফ চেক-ইন হাজিরা শুধুমাত্র নির্ধারিত ক্যাম্পাস দূরত্বের ভেতর থেকেই গ্রহণ করা হবে (ডিফল্ট ${fmtDigits(DEFAULT_CAMPUS_GEOFENCE_RADIUS_METERS, 'bn')} মিটার)। পরিবর্তনগুলো স্বয়ংক্রিয়ভাবে গুগল ড্রাইভে সিঙ্ক হয়।`
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={capturingGps || !canEditSettings}
                  onClick={() => {
                    void handleCaptureLiveCampusGps();
                  }}
                  className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-xs transition-colors"
                >
                  <Navigation className="w-4 h-4 shrink-0" />
                  {capturingGps
                    ? tx(language, 'Locking Campus GPS...', 'ক্যাম্পাস জিপিএস লক হচ্ছে...')
                    : tx(
                        language,
                        'Set Current GPS as School Campus',
                        'বর্তমান GPS-কে স্কুল ক্যাম্পাস সেট করুন'
                      )}
                </button>
              </div>

              {/* Official Google Maps Reference Link + Open in Google Maps Button */}
              <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <label className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                      {tx(
                        language,
                        'Official School Google Maps Link',
                        'বিদ্যালয়ের অফিসিয়াল গুগল ম্যাপস লিংক'
                      )}
                    </label>
                    <p className="text-[11px] text-[#65676B] mt-0.5">
                      {tx(
                        language,
                        'Open the official Council Collegiate School and College campus pin in Google Maps to verify or copy exact coordinates.',
                        'সঠিক অবস্থান যাচাই বা স্থানাঙ্ক কপি করতে গুগল ম্যাপসে বিদ্যালয়ের অফিসিয়াল লোকেশন খুলুন।'
                      )}
                    </p>
                  </div>
                  <a
                    href={effectiveMapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    {tx(language, 'Open in Google Maps', 'গুগল ম্যাপসে খুলুন')}
                  </a>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="url"
                    disabled={!canEditSettings}
                    value={gpsForm.campusMapUrl}
                    placeholder={DEFAULT_CAMPUS_MAP_URL}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsSaveError(null);
                      setGpsForm((p) => ({ ...p, campusMapUrl: e.target.value }));
                    }}
                    className="flex-1 h-10 px-3 rounded-xl bg-white border border-[#D8DADF] focus:border-[#1877F2] focus:outline-none text-xs font-mono text-[#050505] disabled:opacity-60"
                  />
                  {gpsForm.campusMapUrl.trim() !== DEFAULT_CAMPUS_MAP_URL && (
                    <button
                      type="button"
                      onClick={() => {
                        setGpsSaveSuccess(false);
                        setGpsForm((p) => ({ ...p, campusMapUrl: DEFAULT_CAMPUS_MAP_URL }));
                      }}
                      className="h-10 px-3 rounded-xl bg-white border border-[#D8DADF] hover:bg-[#F0F2F5] text-xs font-bold text-[#050505] whitespace-nowrap shrink-0 transition-colors"
                    >
                      {tx(language, 'Reset Default', 'ডিফল্ট লিংক')}
                    </button>
                  )}
                </div>
              </div>

              {/* Paste Coordinates Box ("lat, lng" or Google Maps URL) */}
              <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 space-y-2">
                <label className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                  <ClipboardPaste className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                  {tx(language, 'Paste Coordinates ("lat, lng")', 'স্থানাঙ্ক পেস্ট করুন ("lat, lng")')}
                </label>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    disabled={!canEditSettings}
                    value={pasteCoordsInput}
                    placeholder={tx(
                      language,
                      'e.g. 25.9234, 88.2512 or paste a Google Maps URL with @lat,lng',
                      'যেমন: 25.9234, 88.2512 অথবা @lat,lng যুক্ত গুগল ম্যাপস লিংক পেস্ট করুন'
                    )}
                    onChange={(e) => {
                      setPasteCoordsInput(e.target.value);
                      if (pasteCoordsFeedback) setPasteCoordsFeedback(null);
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text');
                      if (pasted && parsePastedCoordinates(pasted)) {
                        e.preventDefault();
                        applyPastedCoordinates(pasted);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && pasteCoordsInput.trim()) {
                        e.preventDefault();
                        applyPastedCoordinates(pasteCoordsInput);
                      }
                    }}
                    className="flex-1 h-10 px-3 rounded-xl bg-white border border-[#D8DADF] focus:border-[#1877F2] focus:outline-none text-xs font-mono text-[#050505] disabled:opacity-60"
                  />
                  <button
                    type="button"
                    disabled={!canEditSettings || !pasteCoordsInput.trim()}
                    onClick={() => applyPastedCoordinates(pasteCoordsInput)}
                    className="h-10 px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-45 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
                  >
                    {tx(language, 'Apply Coordinates', 'স্থানাঙ্ক বসান')}
                  </button>
                </div>
                {pasteCoordsFeedback && (
                  <p
                    className={`text-[11px] font-semibold ${
                      pasteCoordsFeedback.type === 'success'
                        ? 'text-emerald-700'
                        : 'text-rose-600'
                    }`}
                  >
                    {pasteCoordsFeedback.text}
                  </p>
                )}
              </div>

              {/* Editable Latitude, Longitude, and Allowed Radius */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#65676B] block">
                    {tx(language, 'Campus Latitude', 'ক্যাম্পাস অক্ষাংশ (Latitude)')}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.000001"
                    disabled={!canEditSettings}
                    value={gpsForm.schoolLat}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsSaveError(null);
                      setGpsForm((p) => ({ ...p, schoolLat: e.target.value }));
                    }}
                    className="mt-1.5 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums text-[#050505] disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B] block">
                    {tx(language, 'Campus Longitude', 'ক্যাম্পাস দ্রাঘিমাংশ (Longitude)')}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.000001"
                    disabled={!canEditSettings}
                    value={gpsForm.schoolLng}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsSaveError(null);
                      setGpsForm((p) => ({ ...p, schoolLng: e.target.value }));
                    }}
                    className="mt-1.5 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums text-[#050505] disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B] block">
                    {tx(
                      language,
                      'Allowed Attendance Radius (meters)',
                      'অনুমোদিত হাজিরা দূরত্ব (মিটার)'
                    )}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={MIN_CAMPUS_GEOFENCE_RADIUS_METERS}
                    max={MAX_CAMPUS_GEOFENCE_RADIUS_METERS}
                    step={10}
                    disabled={!canEditSettings}
                    value={gpsForm.geofenceRadiusMeters}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsSaveError(null);
                      setGpsForm((p) => ({
                        ...p,
                        geofenceRadiusMeters: e.target.value,
                      }));
                    }}
                    className="mt-1.5 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums text-[#050505] disabled:opacity-60"
                  />
                </div>
              </div>

              {/* Quick-Select Radius Chips: 50m, 100m, 150m, 200m, 500m, 1000m */}
              <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-[#F0F2F5]">
                <span className="text-[11px] font-semibold text-[#65676B]">
                  {tx(language, 'Quick Allowed Distance:', 'দ্রুত দূরত্ব নির্বাচন:')}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {CAMPUS_RADIUS_PRESET_METERS.map((preset) => {
                    const active = Number(gpsForm.geofenceRadiusMeters) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setGpsSaveSuccess(false);
                          setGpsSaveError(null);
                          setGpsForm((p) => ({ ...p, geofenceRadiusMeters: String(preset) }));
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold font-mono tabular-nums border transition-colors ${
                          active
                            ? 'bg-[#1877F2] border-[#1877F2] text-white shadow-xs'
                            : 'bg-[#F0F2F5] border-transparent text-[#050505] hover:bg-[#E4E6EB]'
                        }`}
                      >
                        {fmtDigits(preset, language)}
                        {tx(language, 'm', ' মি.')}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Active Boundary Summary + Direct Save Campus Geofence Button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#F0F2F5]">
                <div className="text-[11px] text-[#65676B] font-mono tabular-nums space-y-0.5">
                  <p className="font-bold text-[#050505]">
                    {tx(
                      language,
                      `Active Geofence Preview: ${activeRadiusPreview}m around ${hasValidPreviewCoords ? `${parsedPreviewLat.toFixed(6)}, ${parsedPreviewLng.toFixed(6)}` : 'Invalid coordinates'}`,
                      `সক্রিয় জিওফেন্স: ${fmtDigits(activeRadiusPreview, 'bn')} মিটার · ${hasValidPreviewCoords ? `${fmtDigits(parsedPreviewLat.toFixed(6), 'bn')}, ${fmtDigits(parsedPreviewLng.toFixed(6), 'bn')}` : 'অবৈধ স্থানাঙ্ক'}`
                    )}
                  </p>
                  {hasValidPreviewCoords && (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${parsedPreviewLat.toFixed(6)},${parsedPreviewLng.toFixed(6)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#1877F2] hover:underline font-sans font-semibold"
                    >
                      <ExternalLink className="w-3 h-3" />
                      {tx(
                        language,
                        'Verify saved pin on Google Maps',
                        'সংরক্ষিত পিন গুগল ম্যাপসে যাচাই করুন'
                      )}
                    </a>
                  )}
                </div>

                <button
                  type="button"
                  disabled={savingSection === 'geofence' || savingSection === 'gps' || !canEditSettings}
                  onClick={() => void handleSaveGeofenceOnly()}
                  className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-xs transition-colors"
                >
                  <Save className="w-4 h-4 shrink-0" />
                  {savingSection === 'geofence'
                    ? tx(language, 'Saving Geofence...', 'সংরক্ষণ হচ্ছে...')
                    : tx(
                        language,
                        'Save Campus Geofence & Distance',
                        'ক্যাম্পাস জিওফেন্স ও দূরত্ব সংরক্ষণ করুন'
                      )}
                </button>
              </div>
            </div>

            {/* School Timing & Auto-Absence Card */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#050505]">
                    {tx(
                      language,
                      'School Timing & Auto-Absence Schedule',
                      'বিদ্যালয়ের সময়সূচি ও অটো-অনুপস্থিতি সময়'
                    )}
                  </h3>
                  <p className="text-xs text-[#65676B] mt-0.5">
                    {tx(
                      language,
                      `Bangladesh Time (Asia/Dhaka) · Now: ${formatTime12h(settingsLiveHHMM, 'en')}`,
                      `বাংলাদেশ সময় (Asia/Dhaka) · বর্তমান সময়: ${formatTime12h(settingsLiveHHMM, 'bn')}`
                    )}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap shrink-0 ${
                    isScannerAutoLocked ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {isScannerAutoLocked ? (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  {isScannerAutoLocked
                    ? tx(language, 'Auto-Locked', 'স্বয়ংক্রিয় লক')
                    : tx(language, 'Scanner Active', 'স্ক্যানার চালু')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Start Time', 'বিদ্যালয় শুরুর সময়')}
                    </label>
                    <span className="text-xs font-mono tabular-nums font-bold text-[#050505]">
                      {formatTime12h(gpsForm.attendanceStartTime, language)}
                    </span>
                  </div>
                  <input
                    type="time"
                    disabled={!canEditSettings}
                    value={gpsForm.attendanceStartTime}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsSaveError(null);
                      setGpsForm((p) => ({ ...p, attendanceStartTime: e.target.value }));
                    }}
                    className="mt-1.5 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums text-[#050505] disabled:opacity-60"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Late Threshold', 'বিলম্বের সীমা')}
                    </label>
                    <span className="text-xs font-mono tabular-nums font-bold text-[#050505]">
                      {formatTime12h(gpsForm.lateThresholdTime, language)}
                    </span>
                  </div>
                  <input
                    type="time"
                    disabled={!canEditSettings}
                    value={gpsForm.lateThresholdTime}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsSaveError(null);
                      setGpsForm((p) => ({ ...p, lateThresholdTime: e.target.value }));
                    }}
                    className="mt-1.5 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums text-[#050505] disabled:opacity-60"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Attendance Cutoff Time', 'হাজিরার শেষ সময় (কাট-অফ)')}
                    </label>
                    <span
                      className={`text-xs font-mono tabular-nums font-bold ${
                        !scheduleValidation.valid ? 'text-rose-700' : 'text-[#050505]'
                      }`}
                    >
                      {formatTime12h(gpsForm.attendanceCutoffTime, language)}
                    </span>
                  </div>
                  <input
                    type="time"
                    disabled={!canEditSettings}
                    value={gpsForm.attendanceCutoffTime}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsSaveError(null);
                      setGpsForm((p) => ({ ...p, attendanceCutoffTime: e.target.value }));
                    }}
                    className={`mt-1.5 w-full h-11 px-3.5 rounded-xl border focus:outline-none text-sm font-mono tabular-nums text-[#050505] disabled:opacity-60 ${
                      !scheduleValidation.valid
                        ? 'border-rose-400 bg-rose-50/40 focus:border-rose-600'
                        : 'border-transparent bg-[#F0F2F5] focus:bg-white focus:border-[#1877F2]'
                    }`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Standard Out-Time', 'নির্ধারিত প্রস্থান সময়')}
                    </label>
                    <span className="text-xs font-mono tabular-nums font-bold text-[#050505]">
                      {formatTime12h(gpsForm.standardOutTime, language)}
                    </span>
                  </div>
                  <input
                    type="time"
                    disabled={!canEditSettings}
                    value={gpsForm.standardOutTime}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsSaveError(null);
                      setGpsForm((p) => ({ ...p, standardOutTime: e.target.value }));
                    }}
                    className="mt-1.5 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono tabular-nums text-[#050505] disabled:opacity-60"
                  />
                </div>
              </div>

              {!scheduleValidation.valid && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs font-semibold text-rose-800">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>
                    {language === 'bn' ? scheduleValidation.errorBn : scheduleValidation.errorEn}
                  </span>
                </div>
              )}

              <div className="rounded-xl bg-amber-50/90 border border-amber-200 p-3.5">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditSettings}
                    checked={gpsForm.attendanceCutoffEnabled}
                    onChange={(e) => {
                      setGpsSaveSuccess(false);
                      setGpsForm((p) => ({
                        ...p,
                        attendanceCutoffEnabled: e.target.checked,
                      }));
                    }}
                    className="w-4 h-4 mt-0.5 accent-[#1877F2] shrink-0"
                  />
                  <span className="space-y-0.5">
                    <span className="text-xs sm:text-sm font-bold text-[#050505] block">
                      {tx(
                        language,
                        'Auto-lock QR Scanner & mark absent after cutoff',
                        'শেষ সময়ের পর QR স্ক্যানার লক ও অটো-অনুপস্থিতি চালু রাখুন'
                      )}
                    </span>
                    <span className="text-[11px] text-amber-900/80 block leading-relaxed">
                      {tx(
                        language,
                        'Locks regular QR check-ins and marks unchecked-in active students & teachers as Absent after cutoff (automatically skipped on Fridays & official holidays).',
                        'শেষ সময়ের পর সাধারণ QR স্ক্যান বন্ধ হবে এবং উপস্থিত না হওয়া শিক্ষার্থী ও শিক্ষকদের স্বয়ংক্রিয়ভাবে অনুপস্থিত চিহ্নিত করা হবে (শুক্রবার ও সরকারি ছুটির দিন বাদে)।'
                      )}
                    </span>
                  </span>
                </label>
              </div>

              {/* Extra One-Off Holiday Overrides + Direct Link to Government Holiday List */}
              <div className="pt-3 border-t border-[#E4E6EB] space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <p className="text-xs font-bold text-[#050505]">
                      {tx(
                        language,
                        'Holiday Auto-Absence Exemptions',
                        'ছুটির দিনে অটো-অনুপস্থিতি বন্ধ'
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => onSelectPage('govt_holidays')}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#1877F2] hover:underline"
                    >
                      <CalendarDays className="w-3.5 h-3.5" />
                      {tx(
                        language,
                        'Manage Government Leave / Holiday List →',
                        'সরকারি ছুটির তালিকা পরিচালনা করুন →'
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="date"
                      disabled={!canEditSettings}
                      value={newHolidayDate}
                      onChange={(e) => setNewHolidayDate(e.target.value)}
                      className="h-10 px-2.5 rounded-xl bg-[#F0F2F5] border border-transparent text-xs font-mono tabular-nums text-[#050505] disabled:opacity-60"
                    />
                    <button
                      type="button"
                      disabled={!canEditSettings || !newHolidayDate}
                      onClick={() => {
                        const clean = normalizeLocalDateISO(newHolidayDate);
                        if (!clean) return;
                        setGpsSaveSuccess(false);
                        setGpsForm((p) => ({
                          ...p,
                          schoolHolidays: Array.from(
                            new Set([...(p.schoolHolidays || []), clean])
                          ).sort(),
                        }));
                        setNewHolidayDate('');
                      }}
                      className="h-10 px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-50 text-xs font-bold text-[#050505] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {tx(language, 'Add Date', 'তারিখ যোগ')}
                    </button>
                  </div>
                </div>

                {(gpsForm.schoolHolidays || []).length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {(gpsForm.schoolHolidays || []).map((dateISO) => (
                      <span
                        key={dateISO}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F0F2F5] text-xs font-mono tabular-nums font-semibold text-[#050505]"
                      >
                        {formatDateDMY(dateISO, language)}
                        {canEditSettings && (
                          <button
                            type="button"
                            aria-label={`Remove holiday ${dateISO}`}
                            onClick={() => {
                              setGpsSaveSuccess(false);
                              setGpsForm((p) => ({
                                ...p,
                                schoolHolidays: (p.schoolHolidays || []).filter(
                                  (d) => d !== dateISO
                                ),
                              }));
                            }}
                            className="text-[#65676B] hover:text-rose-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {gpsSaveError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-rose-800">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{gpsSaveError}</span>
                </div>
              )}
              {gpsSaveSuccess && !gpsSaveError && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm font-bold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {tx(language, 'Settings Saved Successfully!', 'সেটিংস সফলভাবে সংরক্ষিত হয়েছে!')}
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={savingSection === 'gps' || !canEditSettings || !scheduleValidation.valid}
                onClick={() => void handleSaveLocationAndTime()}
                className="w-full min-h-[46px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Save className="w-4 h-4 shrink-0" />
                {savingSection === 'gps'
                  ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                  : tx(
                      language,
                      'Save Attendance & QR Rules',
                      'হাজিরা ও QR নিয়মাবলি সংরক্ষণ করুন'
                    )}
              </button>
            </div>
          </div>
        );
      }

      case 'govt_holidays':
        return (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 sm:p-5">
            <GovernmentLeaveListSection embedded />
          </div>
        );

      case 'teacher_salary':
        return (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 sm:p-5">
            <TeacherSalarySettingsSection />
          </div>
        );

      case 'student_fee_structure':
        return (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 sm:p-5">
            <FeeStructureEditor educationYear={settings.academicSession} />
          </div>
        );

      case 'language':
        return (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#050505]">
                {tx(language, 'App Display Language', 'অ্যাপের ভাষা নির্বাচন করুন')}
              </h3>
              <p className="text-xs text-[#65676B] mt-0.5">
                {tx(
                  language,
                  'Changes labels, navigation menus, and numbers across the entire application immediately.',
                  'অ্যাপের সকল মেনু, শিরোনাম ও সংখ্যা তাৎক্ষণিকভাবে নির্বাচিত ভাষায় পরিবর্তিত হবে।'
                )}
              </p>
            </div>

            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] overflow-hidden">
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                  language === 'en' ? 'bg-[#E7F3FF]/60' : 'bg-white hover:bg-[#F7F8FA]'
                }`}
              >
                <div>
                  <p className="text-sm font-bold text-[#050505]">English</p>
                  <p className="text-xs text-[#65676B]">
                    English interface & international numerals (0–9)
                  </p>
                </div>
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center border ${
                    language === 'en'
                      ? 'bg-[#1877F2] border-[#1877F2] text-white'
                      : 'border-[#CED0D4] bg-white'
                  }`}
                >
                  {language === 'en' && <Check className="w-3.5 h-3.5" />}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setLanguage('bn')}
                className={`w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                  language === 'bn' ? 'bg-[#E7F3FF]/60' : 'bg-white hover:bg-[#F7F8FA]'
                }`}
              >
                <div>
                  <p className="text-sm font-bold text-[#050505]">বাংলা (Bangla)</p>
                  <p className="text-xs text-[#65676B]">
                    সম্পূর্ণ বাংলা ইন্টারফেস ও বাংলা সংখ্যা (০–৯)
                  </p>
                </div>
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center border ${
                    language === 'bn'
                      ? 'bg-[#1877F2] border-[#1877F2] text-white'
                      : 'border-[#CED0D4] bg-white'
                  }`}
                >
                  {language === 'bn' && <Check className="w-3.5 h-3.5" />}
                </span>
              </button>
            </div>
          </div>
        );

      case 'notifications_alerts':
        return (
          <div className="space-y-4">
            {/* Personal Notification Preferences (All Roles) */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
              <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-[#E4E6EB]">
                <h3 className="text-sm sm:text-base font-bold text-[#050505]">
                  {tx(language, 'App Notification Preferences', 'অ্যাপ বিজ্ঞপ্তি পছন্দসমূহ')}
                </h3>
                <p className="text-xs text-[#65676B] mt-0.5">
                  {tx(
                    language,
                    'Choose which updates and approval alerts you want highlighted on this device.',
                    'এই ডিভাইসে কোন কোন আপডেট ও অনুমোদন সতর্কতা দেখতে চান তা নির্ধারণ করুন।'
                  )}
                </p>
              </div>
              <div className="divide-y divide-[#E4E6EB]">
                {/* Notification Sound Toggle (Built-in Web Audio Chime) */}
                <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 flex-wrap bg-[#F7FAFF]/70">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        localNotifPrefs.soundEnabled
                          ? 'bg-[#E7F3FF] text-[#1877F2]'
                          : 'bg-[#F0F2F5] text-[#65676B]'
                      }`}
                    >
                      {localNotifPrefs.soundEnabled ? (
                        <Volume2 className="w-5 h-5" />
                      ) : (
                        <VolumeX className="w-5 h-5" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#050505]">
                        {tx(
                          language,
                          `Notification Sound: ${localNotifPrefs.soundEnabled ? 'On' : 'Off'}`,
                          `নোটিফিকেশন সাউন্ড: ${localNotifPrefs.soundEnabled ? 'চালু' : 'বন্ধ'}`
                        )}
                      </p>
                      <p className="text-xs text-[#65676B] mt-0.5">
                        {tx(
                          language,
                          'Plays a gentle two-tone chime automatically whenever a new notification arrives (works offline).',
                          'নতুন নোটিফিকেশন এলেই স্বয়ংক্রিয়ভাবে মিষ্টি সুর বাজবে (অফলাইনেও কাজ করে)।'
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => playNotificationChime({ force: true })}
                      className="min-h-[36px] px-3 rounded-lg bg-white hover:bg-[#F0F2F5] border border-[#CED0D4] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      {tx(language, 'Test Chime', 'সুর শুনুন')}
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={localNotifPrefs.soundEnabled}
                      aria-label={tx(language, 'Notification Sound', 'নোটিফিকেশন সাউন্ড')}
                      onClick={() => toggleLocalNotifPref('soundEnabled')}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center cursor-pointer ${
                        localNotifPrefs.soundEnabled
                          ? 'bg-[#1877F2] justify-end'
                          : 'bg-[#CED0D4] justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                    </button>
                  </div>
                </div>
                {(
                  [
                    {
                      field: 'approvalAlerts' as const,
                      titleEn: 'Approval & Account Alerts',
                      titleBn: 'অনুমোদন ও অ্যাকাউন্ট সতর্কতা',
                      subEn: 'New admissions, leave requests, and account status updates',
                      subBn: 'নতুন ভর্তি, ছুটির আবেদন ও অ্যাকাউন্ট অনুমোদন সংক্রান্ত তথ্য',
                    },
                    {
                      field: 'noticeAlerts' as const,
                      titleEn: 'School Notice Board Updates',
                      titleBn: 'বিদ্যালয়ের নোটিশ বোর্ড আপডেট',
                      subEn: 'Official circulars, holiday announcements, and urgent notices',
                      subBn: 'অফিসিয়াল নোটিশ, ছুটির ঘোষণা ও জরুরি বিজ্ঞপ্তি',
                    },
                    {
                      field: 'attendanceAlerts' as const,
                      titleEn: 'Attendance & Absence Alerts',
                      titleBn: 'উপস্থিতি ও অনুপস্থিতি সতর্কতা',
                      subEn: 'Daily check-in summaries and attendance cutoff reminders',
                      subBn: 'দৈনিক হাজিরা ও সময়সীমা সংক্রান্ত সতর্কতা',
                    },
                    {
                      field: 'resultAlerts' as const,
                      titleEn: 'Exam & Result Publications',
                      titleBn: 'পরীক্ষা ও ফলাফল প্রকাশনা',
                      subEn: 'Exam routines, admit cards, and published result sheets',
                      subBn: 'পরীক্ষার রুটিন, প্রবেশপত্র ও প্রকাশিত ফলাফল',
                    },
                  ] as const
                ).map((pref) => {
                  const enabled = localNotifPrefs[pref.field];
                  return (
                    <button
                      key={pref.field}
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      onClick={() => toggleLocalNotifPref(pref.field)}
                      className="w-full min-h-[60px] px-4 sm:px-5 py-3 flex items-center justify-between gap-4 hover:bg-[#F7F8FA] text-left transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#050505]">
                          {language === 'bn' ? pref.titleBn : pref.titleEn}
                        </p>
                        <p className="text-xs text-[#65676B] mt-0.5">
                          {language === 'bn' ? pref.subBn : pref.subEn}
                        </p>
                      </div>
                      <span
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                          enabled ? 'bg-[#1877F2] justify-end' : 'bg-[#CED0D4] justify-start'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* School SMS Gateway & Auto-SMS Settings (Admin / Headteacher Only) */}
            {canEditSettings && (
              <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <span className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                    <MessageSquareCode className="w-5 h-5" />
                  </span>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-[#050505]">
                      {tx(language, 'School SMS Gateway & Auto-SMS', 'বিদ্যালয়ের এসএমএস গেটওয়ে ও অটো-এসএমএস')}
                    </h3>
                    <p className="text-xs text-[#65676B] mt-0.5">
                      {tx(
                        language,
                        'Configure SMS provider, Sender ID, and automatic guardian SMS notifications.',
                        'এসএমএস প্রোভাইডার, সেন্ডার আইডি এবং অভিভাবকদের স্বয়ংক্রিয় এসএমএস পরিচালনা করুন।'
                      )}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Gateway Provider', 'গেটওয়ে প্রোভাইডার')}
                    </label>
                    <input
                      type="text"
                      value={smsForm.smsProvider}
                      onChange={(e) => setSmsForm((p) => ({ ...p, smsProvider: e.target.value }))}
                      className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Sender ID', 'সেন্ডার আইডি')}
                    </label>
                    <input
                      type="text"
                      value={smsForm.smsSenderId}
                      onChange={(e) => setSmsForm((p) => ({ ...p, smsSenderId: e.target.value }))}
                      className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm font-mono font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'SMS Endpoint URL', 'এসএমএস এন্ডপয়েন্ট লিংক')}
                  </label>
                  <input
                    type="url"
                    value={smsForm.smsApiUrl}
                    onChange={(e) => setSmsForm((p) => ({ ...p, smsApiUrl: e.target.value }))}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-sm"
                  />
                </div>

                <div className="space-y-2 pt-1 text-xs sm:text-sm font-medium text-[#050505]">
                  <label className="flex items-center gap-2.5 min-h-[38px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smsForm.smsAutoAttendance}
                      onChange={(e) =>
                        setSmsForm((p) => ({ ...p, smsAutoAttendance: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#1877F2]"
                    />
                    <span>
                      {tx(
                        language,
                        'Auto-SMS Guardians on Student Absence',
                        'শিক্ষার্থী অনুপস্থিত থাকলে অভিভাবককে স্বয়ংক্রিয় এসএমএস পাঠান'
                      )}
                    </span>
                  </label>
                  <label className="flex items-center gap-2.5 min-h-[38px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smsForm.smsAutoFees}
                      onChange={(e) =>
                        setSmsForm((p) => ({ ...p, smsAutoFees: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#1877F2]"
                    />
                    <span>
                      {tx(
                        language,
                        'Auto-SMS Receipt Confirmation on Fee Payment',
                        'ফি পরিশোধে স্বয়ংক্রিয় রসিদ নিশ্চিতকরণ এসএমএস পাঠান'
                      )}
                    </span>
                  </label>
                  <label className="flex items-center gap-2.5 min-h-[38px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smsForm.smsAutoNotice}
                      onChange={(e) =>
                        setSmsForm((p) => ({ ...p, smsAutoNotice: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#1877F2]"
                    />
                    <span>
                      {tx(
                        language,
                        `Auto-SMS Urgent Notices from Sender ID "${smsForm.smsSenderId}"`,
                        `"${smsForm.smsSenderId}" সেন্ডার আইডি থেকে জরুরি নোটিশ স্বয়ংক্রিয় এসএমএস পাঠান`
                      )}
                    </span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={savingSection === 'sms'}
                  onClick={async () => {
                    setSavingSection('sms');
                    try {
                      await saveSettings(smsForm);
                    } finally {
                      setSavingSection(null);
                    }
                  }}
                  className="w-full min-h-[46px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingSection === 'sms'
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Save SMS Gateway Settings', 'এসএমএস গেটওয়ে সেটিংস সংরক্ষণ করুন')}
                </button>
              </div>
            )}
          </div>
        );

      case 'roles_accounts':
        return (
          <div className="space-y-4">
            {/* Headteacher Role Preview Switcher */}
            {isActualHeadteacher && (
              <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-2.5">
                <p className="text-xs font-bold text-[#050505]">
                  {tx(
                    language,
                    'Preview Portal As Role (Headteacher Verification Mode)',
                    'পদ অনুযায়ী পোর্টাল প্রিভিউ (প্রধান শিক্ষক যাচাইকরণ মোড)'
                  )}
                </p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      'headteacher',
                      'assistant_headteacher',
                      'admin',
                      'teacher',
                      'staff',
                      'accountant',
                      'student',
                    ] as UserRole[]
                  ).map((r) => {
                    const active = (rolePreview || 'headteacher') === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRolePreview(r === 'headteacher' ? null : r)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#1877F2] text-white'
                            : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                        }`}
                      >
                        {getRoleLabel(r, language)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Approved Headteacher Leadership Transfer */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(
                    language,
                    'Approved Headteacher Role (Changeable Leadership)',
                    'অনুমোদিত প্রধান শিক্ষক পদ (দায়িত্ব হস্তান্তরযোগ্য)'
                  )}
                </h3>
                <p className="text-xs text-[#65676B] mt-1">
                  {tx(language, 'Current Headteacher:', 'বর্তমান প্রধান শিক্ষক:')}{' '}
                  <span className="font-semibold text-[#050505]">
                    {approvedHeadteachers.length > 0
                      ? approvedHeadteachers
                          .map(
                            (ht) =>
                              `${
                                language === 'bn' ? ht.fullNameBn || ht.fullName : ht.fullName
                              } (${fmtDigits(ht.normalizedPhone || ht.phoneNumber || '', language)})`
                          )
                          .join(', ')
                      : language === 'bn'
                        ? settings.headteacherNameBn || settings.headteacherName
                        : settings.headteacherName}
                  </span>
                </p>
              </div>

              {transferCandidates.length > 0 && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <select
                    value={selectedTransferTargetId}
                    onChange={(e) => setSelectedTransferTargetId(e.target.value)}
                    className="flex-1 h-11 px-3 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505]"
                  >
                    <option value="">
                      {tx(
                        language,
                        'Select approved Teacher/Staff to assign Headteacher...',
                        'প্রধান শিক্ষক নির্ধারণ করতে অনুমোদিত শিক্ষক/কর্মচারী নির্বাচন করুন...'
                      )}
                    </option>
                    {transferCandidates.map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {language === 'bn' ? cand.fullNameBn || cand.fullName : cand.fullName} (
                        {getRoleLabel(cand.role, language)} ·{' '}
                        {fmtDigits(cand.normalizedPhone || cand.phoneNumber || '', language)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedTransferTargetId || transferringHeadteacher}
                    onClick={() => {
                      const found = transferCandidates.find(
                        (c) => c.id === selectedTransferTargetId
                      );
                      if (found) setTransferConfirmUser(found);
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs font-bold transition-colors shrink-0"
                  >
                    {tx(language, 'Transfer Headteacher Role', 'প্রধান শিক্ষক দায়িত্ব হস্তান্তর')}
                  </button>
                </div>
              )}
            </div>

            {/* Registered Accounts List */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Registered Accounts', 'নিবন্ধিত অ্যাকাউন্টসমূহ')} (
                  {fmtDigits(users.length, language)})
                </h3>
                {pendingUsersCount > 0 && (
                  <span className="text-xs font-bold text-amber-700">
                    {fmtDigits(pendingUsersCount, language)}{' '}
                    {tx(language, 'pending approval', 'অনুমোদনের অপেক্ষায়')}
                  </span>
                )}
              </div>

              <div className="divide-y divide-[#E4E6EB]">
                {[...users]
                  .sort((a, b) => {
                    if (a.status === 'pending' && b.status !== 'pending') return -1;
                    if (a.status !== 'pending' && b.status === 'pending') return 1;
                    return 0;
                  })
                  .map((u) => {
                    const isSelf = u.uid === authUser?.uid;
                    const isProtectedAdmin = Boolean(
                      u.uid === 'core_admin_main' || (u.isProtected && u.role === 'admin')
                    );
                    const isApprovedHeadteacher =
                      u.role === 'headteacher' && u.status === 'approved';
                    const isSoleHeadteacher =
                      isApprovedHeadteacher && approvedHeadteacherCount <= 1;
                    const uDisplayName =
                      language === 'bn' ? u.fullNameBn || u.fullName : u.fullName;

                    return (
                      <div
                        key={u.id}
                        className={`py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          u.status === 'pending' ? 'bg-amber-50/40 -mx-2 px-2 rounded-xl' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#050505] truncate">
                            {uDisplayName}
                          </p>
                          <p className="text-xs text-[#65676B] mt-0.5">
                            {fmtDigits(
                              u.normalizedPhone ||
                                u.phoneNumber ||
                                tx(language, 'No mobile', 'মোবাইল নম্বর নেই'),
                              language
                            )}{' '}
                            · {localizeRole(u.role, language)} ·{' '}
                            <span
                              className={
                                u.status === 'approved'
                                  ? 'font-semibold text-emerald-700'
                                  : 'font-semibold text-amber-700'
                              }
                            >
                              {localizeStatus(u.status, language)}
                            </span>
                          </p>
                          {u.role === 'student' &&
                            (u.studentClass || u.studentRoll || u.guardianName) && (
                              <p className="text-xs text-[#65676B] mt-0.5">
                                {u.studentClass
                                  ? `${tx(language, 'Class:', 'শ্রেণি:')} ${localizeClassName(u.studentClass, language)}`
                                  : ''}
                                {u.studentRoll
                                  ? ` · ${tx(language, 'Roll:', 'রোল:')} ${fmtDigits(u.studentRoll, language)}`
                                  : ''}
                                {u.guardianName
                                  ? ` · ${tx(language, 'Guardian:', 'অভিভাবক:')} ${u.guardianName}`
                                  : ''}
                              </p>
                            )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditUserTarget(u)}
                            className="min-h-[38px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            {tx(language, 'Edit', 'এডিট')}
                          </button>

                          <select
                            disabled={isProtectedAdmin || isSoleHeadteacher}
                            title={
                              isSoleHeadteacher
                                ? tx(
                                    language,
                                    'Assign another approved Headteacher before changing this role.',
                                    'এই পদ পরিবর্তনের আগে অন্য একজন অনুমোদিত প্রধান শিক্ষক নির্ধারণ করুন।'
                                  )
                                : undefined
                            }
                            value={u.role}
                            onChange={async (e) => {
                              try {
                                await updateUserAccount(u.id, {
                                  role: e.target.value as UserRole,
                                  status: 'approved',
                                });
                              } catch (err) {
                                pushToast(
                                  'error',
                                  err instanceof Error
                                    ? err.message
                                    : tx(language, 'Unable to update role', 'পদ হালনাগাদ করা যায়নি')
                                );
                              }
                            }}
                            className="h-[38px] px-2.5 rounded-lg bg-[#F0F2F5] text-xs font-semibold text-[#050505] disabled:opacity-60"
                          >
                            <option value="headteacher">
                              {localizeRole('headteacher', language)}
                            </option>
                            <option value="assistant_headteacher">
                              {localizeRole('assistant_headteacher', language)}
                            </option>
                            <option value="admin">{localizeRole('admin', language)}</option>
                            <option value="teacher">{localizeRole('teacher', language)}</option>
                            <option value="staff">{localizeRole('staff', language)}</option>
                            <option value="accountant">
                              {localizeRole('accountant', language)}
                            </option>
                            <option value="student">{localizeRole('student', language)}</option>
                          </select>

                          {u.status === 'pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await updateUserAccount(u.id, { status: 'approved' });
                                } catch (err) {
                                  pushToast(
                                    'error',
                                    err instanceof Error
                                      ? err.message
                                      : tx(
                                          language,
                                          'Unable to approve account',
                                          'অ্যাকাউন্ট অনুমোদন করা যায়নি'
                                        )
                                  );
                                }
                              }}
                              className="min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              {tx(language, 'Approve', 'অনুমোদন')}
                            </button>
                          )}

                          {u.status === 'pending' &&
                            !isSelf &&
                            !isProtectedAdmin &&
                            !isSoleHeadteacher && (
                              <button
                                type="button"
                                onClick={() => setRejectUserTarget(u)}
                                className="min-h-[38px] px-3 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                {tx(language, 'Reject', 'বাতিল')}
                              </button>
                            )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        );

      case 'backup_sync':
        return (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {cloudSyncStatus === 'offline' ? (
                    <CloudOff className="w-4 h-4 text-amber-600 shrink-0" />
                  ) : cloudSyncStatus === 'syncing' ? (
                    <RefreshCw className="w-4 h-4 text-[#1877F2] animate-spin shrink-0" />
                  ) : cloudSyncStatus === 'synced' ? (
                    <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <Cloud className="w-4 h-4 text-[#65676B] shrink-0" />
                  )}
                  <h3 className="text-sm font-bold text-[#050505]">
                    {tx(language, 'Google Drive Auto-Sync', 'গুগল ড্রাইভ অটো-সিঙ্ক')}
                  </h3>
                </div>
                <span
                  className={`text-xs font-bold ${
                    cloudSyncStatus === 'synced'
                      ? 'text-emerald-700'
                      : cloudSyncStatus === 'syncing'
                        ? 'text-[#1877F2]'
                        : cloudSyncStatus === 'offline'
                          ? 'text-amber-700'
                          : cloudSyncStatus === 'error'
                            ? 'text-[#E41E3F]'
                            : 'text-[#65676B]'
                  }`}
                >
                  {cloudSyncStatus === 'synced'
                    ? tx(language, 'Synced', 'সিঙ্ক সম্পন্ন')
                    : cloudSyncStatus === 'syncing'
                      ? tx(language, 'Syncing...', 'সিঙ্ক হচ্ছে...')
                      : cloudSyncStatus === 'offline'
                        ? tx(language, 'Offline', 'অফলাইন')
                        : cloudSyncStatus === 'error'
                          ? tx(language, 'Sync Error', 'সিঙ্ক ত্রুটি')
                          : tx(language, 'Not Configured', 'সেটআপ করা হয়নি')}
                </span>
              </div>

              {cloudLastSyncAt && (
                <p className="text-xs text-[#65676B]">
                  {tx(language, 'Last Cloud Backup:', 'সর্বশেষ ক্লাউড ব্যাকআপ:')}{' '}
                  <span className="font-mono tabular-nums font-bold text-[#050505]">
                    {formatSyncTimestampDMYHM(cloudLastSyncAt, language)}
                  </span>
                </p>
              )}

              {cloudSyncError && (
                <p className="text-xs font-semibold text-[#E41E3F] bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {cloudSyncError}
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#65676B] mb-1">
                  {tx(
                    language,
                    'Google Drive Backup Web App URL',
                    'গুগল ড্রাইভ ব্যাকআপ ওয়েব অ্যাপ URL'
                  )}
                </label>
                <input
                  type="url"
                  value={gdriveUrlInput}
                  onChange={(e) => setGdriveUrlInput(e.target.value)}
                  placeholder=""
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:bg-white focus:border-[#1877F2] focus:outline-none text-xs font-mono text-[#050505]"
                />
                <p className="text-[11px] text-[#65676B] mt-1.5 leading-relaxed">
                  {tx(
                    language,
                    'Syncs incrementally with a single persistent file (ccsc_school_master_data.json) in place—never creating duplicate records or multiple ZIP backups. Tapping Home automatically pulls newer changes and uploads only modified data.',
                    'একটি মাত্র স্থায়ী ফাইল (ccsc_school_master_data.json) ইন-প্লেস আপডেট করে—কোনো ডুপ্লিকেট তথ্য বা একাধিক ZIP ফাইল তৈরি হয় না। হোম বাটনে ক্লিক করলে স্বয়ংক্রিয়ভাবে নতুন পরিবর্তন সিঙ্ক হয়।'
                  )}
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={testingGdrive}
                  onClick={async () => {
                    setTestingGdrive(true);
                    try {
                      await saveAndTestGoogleDriveSync(gdriveUrlInput);
                    } catch (err) {
                      pushToast(
                        'error',
                        err instanceof Error
                          ? err.message
                          : tx(
                              language,
                              'Unable to connect to Google Drive Web App URL',
                              'গুগল ড্রাইভ URL-এর সাথে সংযোগ করা যায়নি'
                            )
                      );
                    } finally {
                      setTestingGdrive(false);
                    }
                  }}
                  className="flex-1 min-w-[160px] min-h-[44px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {testingGdrive
                    ? tx(language, 'Saving & Testing...', 'সংরক্ষণ ও টেস্ট হচ্ছে...')
                    : tx(language, 'Save & Test Sync', 'সংরক্ষণ ও টেস্ট সিঙ্ক')}
                </button>

                {isValidGoogleDriveWebhookUrl(
                  resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl) || gdriveUrlInput
                ) && (
                  <button
                    type="button"
                    disabled={cloudSyncStatus === 'syncing' || testingGdrive}
                    onClick={() => void syncNowToGoogleDrive()}
                    className="min-h-[44px] px-4 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] disabled:opacity-60 text-[#1877F2] text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`}
                    />
                    {tx(language, 'Backup Now', 'এখনই ব্যাকআপ করুন')}
                  </button>
                )}

                <button
                  type="button"
                  disabled={appUpdateStatus === 'checking'}
                  onClick={() => void checkAndApplyAppUpdate()}
                  className={`min-h-[44px] px-4 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    appUpdateStatus === 'updated'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-white hover:bg-[#F0F2F5] border-[#CBD5E1] text-[#050505]'
                  }`}
                >
                  <RefreshCw
                    className={`w-4 h-4 ${appUpdateStatus === 'checking' ? 'animate-spin text-[#1877F2]' : ''}`}
                  />
                  {appUpdateStatus === 'checking'
                    ? tx(language, 'Checking for updates...', 'আপডেট খোঁজা হচ্ছে...')
                    : appUpdateStatus === 'updated'
                      ? tx(language, 'Updated to latest version', 'সর্বশেষ সংস্করণে আপডেট হয়েছে')
                      : tx(language, 'Update App', 'অ্যাপ আপডেট করুন')}
                </button>
              </div>

              <div className="pt-3 border-t border-[#E4E6EB]">
                <button
                  type="button"
                  disabled={
                    restoringGdrive ||
                    !isValidGoogleDriveWebhookUrl(
                      gdriveUrlInput || settings.googleDriveBackupUrl || ''
                    )
                  }
                  onClick={() => setConfirmGdriveRestoreOpen(true)}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Cloud className="w-4 h-4 shrink-0" />
                  {restoringGdrive
                    ? tx(
                        language,
                        'Restoring Full Database from Google Drive...',
                        'গুগল ড্রাইভ থেকে সম্পূর্ণ ডাটা ফিরিয়ে আনা হচ্ছে...'
                      )
                    : tx(
                        language,
                        'Restore from Google Drive',
                        'গুগল ড্রাইভ থেকে ডাটা ফিরিয়ে আনুন'
                      )}
                </button>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowAppsScriptCode((p) => !p)}
                  className="text-xs font-bold text-[#1877F2] hover:underline"
                >
                  {showAppsScriptCode
                    ? tx(language, 'Hide Google Apps Script Setup Code', 'অ্যাপস স্ক্রিপ্ট কোড লুকান')
                    : tx(
                        language,
                        'Need a Backup URL? View Google Apps Script Setup Code',
                        'ব্যাকআপ URL তৈরির অ্যাপস স্ক্রিপ্ট কোড দেখুন'
                      )}
                </button>
                {showAppsScriptCode && (
                  <div className="mt-2.5 rounded-xl bg-[#0F172A] text-slate-100 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-300">
                        script.google.com → Deploy → Web app (Access: Anyone)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
                          setCopiedScript(true);
                          window.setTimeout(() => setCopiedScript(false), 2000);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-[11px] font-bold text-white inline-flex items-center gap-1"
                      >
                        {copiedScript ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedScript
                          ? tx(language, 'Copied', 'কপি হয়েছে')
                          : tx(language, 'Copy Code', 'কোড কপি')}
                      </button>
                    </div>
                    <pre className="text-[10px] leading-relaxed overflow-x-auto font-mono text-emerald-300 whitespace-pre">
                      {GOOGLE_APPS_SCRIPT_TEMPLATE}
                    </pre>
                  </div>
                )}
              </div>
            </div>

            {/* Manual JSON Backup / Restore Card */}
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Local JSON Backup & Restore', 'লোকাল JSON ব্যাকআপ ও পুনরুদ্ধার')}
                </h3>
                <p className="text-xs text-[#65676B] mt-0.5">
                  {tx(
                    language,
                    'Download a portable JSON snapshot of the school database or restore from a saved file.',
                    'বিদ্যালয়ের সম্পূর্ণ ডাটাবেজের ব্যাকআপ ফাইল ডাউনলোড বা পুনরুদ্ধার করুন।'
                  )}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="min-h-[46px] px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4 text-[#1877F2]" />
                  {tx(language, 'Export JSON Backup', 'ব্যাকআপ ফাইল ডাউনলোড')}
                </button>
                <label className="min-h-[46px] px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors">
                  <Upload className="w-4 h-4 text-emerald-600" />
                  {tx(language, 'Restore From JSON', 'ব্যাকআপ ফাইল থেকে পুনরুদ্ধার')}
                  <input
                    type="file"
                    accept="application/json"
                    onChange={handleSelectRestoreFile}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>
        );

      case 'store_account':
        return <StoreAccountSection />;

      case 'graduated_five':
        return <GraduatedFiveSection onOpenSubPage={onOpenSubPage} />;

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F0F2F5] flex flex-col overflow-x-clip">
      {/* Facebook-style Sticky Top Header (Level 1: Settings & Privacy | Level 2: Exact Setting Title) */}
      <header className="no-print sticky top-0 z-40 w-full bg-white border-b border-[#E4E6EB] pt-[env(safe-area-inset-top)]">
        <div className="max-w-3xl mx-auto h-14 px-2 sm:px-4 flex items-center gap-2">
          <button
            type="button"
            onClick={handleHeaderBack}
            aria-label={
              activePage
                ? tx(language, 'Back to Settings & Privacy', 'সেটিংসে ফিরে যান')
                : tx(language, 'Back to Menu', 'মেনুতে ফিরে যান')
            }
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[#F0F2F5] active:scale-[0.96] flex items-center justify-center text-[#050505] shrink-0 transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-[17px] sm:text-lg font-extrabold text-[#050505] leading-tight truncate">
              {headerTitle}
            </h1>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <div className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-5 pt-3.5 pb-28">
        {activePage === null ? (
          /* LEVEL 1 — SETTINGS HOME (Search bar + Clean Categorized Cards) */
          <div className="space-y-4">
            {/* Live Search Settings Bar */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder=""
                aria-label={tx(language, 'Search settings', 'সেটিংস খুঁজুন')}
                className="w-full h-11 pl-10 pr-10 rounded-full bg-white border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.04)] text-sm text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={tx(language, 'Clear search', 'খোঁজা মুছুন')}
                  className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] flex items-center justify-center text-[#65676B] absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Categorized Settings Cards */}
            {filteredCategories.length > 0 ? (
              <div className="space-y-4">
                {filteredCategories.map((category) => (
                  <section key={category.id} className="space-y-1.5">
                    <h2 className="text-[13px] font-bold text-[#65676B] px-1.5">
                      {language === 'bn' ? category.titleBn : category.titleEn}
                    </h2>
                    <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] divide-y divide-[#F0F2F5] overflow-hidden">
                      {category.items.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => onSelectPage(item.key)}
                          className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] active:bg-[#EBEDF0] text-left transition-colors"
                        >
                          <div className="flex items-center gap-3.5 min-w-0 flex-1">
                            <span
                              className={`w-10 h-10 rounded-full ${item.iconBg} ${item.iconColor} flex items-center justify-center shrink-0`}
                            >
                              {item.icon}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-1.5 flex-wrap">
                                <span className="text-[15px] font-bold text-[#050505] leading-snug">
                                  {language === 'bn' ? item.titleBn : item.titleEn}
                                </span>
                                {item.metaNote && (
                                  <span
                                    className={`text-xs font-semibold ${
                                      item.metaNoteTone === 'amber'
                                        ? 'text-amber-700'
                                        : item.metaNoteTone === 'rose'
                                          ? 'text-rose-700'
                                          : 'text-[#1877F2]'
                                    }`}
                                  >
                                    · {item.metaNote}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#65676B] truncate mt-0.5">
                                {language === 'bn' ? item.subtitleBn : item.subtitleEn}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="w-5 h-5 text-[#8A8D91] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center space-y-2.5">
                <Search className="w-8 h-8 text-[#8A8D91] mx-auto" />
                <p className="text-sm font-bold text-[#050505]">
                  {tx(language, 'No matching settings found', 'কোনো মিল পাওয়া যায়নি')}
                </p>
                <p className="text-xs text-[#65676B]">
                  {tx(
                    language,
                    'Try searching for password, salary, fees, language, QR, or holidays.',
                    'পাসওয়ার্ড, বেতন, ফি, ভাষা, QR বা ছুটি লিখে খুঁজে দেখুন।'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-1 min-h-[40px] px-4 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold transition-colors"
                >
                  {tx(language, 'Clear Search', 'অনুসন্ধান মুছুন')}
                </button>
              </div>
            )}
          </div>
        ) : (
          /* LEVEL 2 — DEDICATED SPECIFIC SETTING SCREEN */
          renderActiveSettingScreen()
        )}
      </div>

      {/* Confirmation Modals for Admin Settings Actions */}
      <ConfirmModal
        open={Boolean(transferConfirmUser)}
        title={tx(
          language,
          'Transfer Headteacher Role?',
          'প্রধান শিক্ষকের দায়িত্ব হস্তান্তর করবেন?'
        )}
        message={tx(
          language,
          `Transfer the approved Headteacher role and all Headteacher permissions (fee collection, approvals, GPS & attendance time control) to "${transferConfirmUser?.fullName}" (${transferConfirmUser?.normalizedPhone || transferConfirmUser?.phoneNumber})? The previous Headteacher account will transition to an approved Teacher account.`,
          `"${transferConfirmUser?.fullNameBn || transferConfirmUser?.fullName}" (${fmtDigits(transferConfirmUser?.normalizedPhone || transferConfirmUser?.phoneNumber || '', language)})-এর কাছে অনুমোদিত প্রধান শিক্ষকের পদ ও সকল ক্ষমতা হস্তান্তর করবেন? পূর্বের প্রধান শিক্ষকের অ্যাকাউন্ট অনুমোদিত শিক্ষকের পদে রূপান্তরিত হবে।`
        )}
        confirmLabel={
          transferringHeadteacher
            ? tx(language, 'Transferring...', 'হস্তান্তর হচ্ছে...')
            : tx(language, 'Transfer Leadership', 'দায়িত্ব হস্তান্তর করুন')
        }
        destructive={false}
        onCancel={() => setTransferConfirmUser(null)}
        onConfirm={async () => {
          if (!transferConfirmUser) return;
          setTransferringHeadteacher(true);
          try {
            await transferHeadteacherRole(transferConfirmUser.id);
            setSelectedTransferTargetId('');
            setTransferConfirmUser(null);
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error
                ? err.message
                : tx(
                    language,
                    'Unable to transfer Headteacher role',
                    'প্রধান শিক্ষকের দায়িত্ব হস্তান্তর করা যায়নি'
                  )
            );
          } finally {
            setTransferringHeadteacher(false);
          }
        }}
      />

      <ConfirmModal
        open={Boolean(rejectUserTarget)}
        title={tx(
          language,
          'Reject & Permanently Delete Account?',
          'অ্যাকাউন্ট বাতিল ও স্থায়ীভাবে মুছে ফেলবেন?'
        )}
        message={tx(
          language,
          `Are you sure you want to reject "${rejectUserTarget?.fullName}"? This account will be permanently deleted from the system.`,
          `আপনি কি "${rejectUserTarget?.fullNameBn || rejectUserTarget?.fullName}"-এর অ্যাকাউন্ট বাতিল করতে চান? এই অ্যাকাউন্টটি সিস্টেম থেকে স্থায়ীভাবে মুছে যাবে।`
        )}
        confirmLabel={tx(language, 'Reject & Delete Permanently', 'বাতিল ও স্থায়ীভাবে মুছুন')}
        onCancel={() => setRejectUserTarget(null)}
        onConfirm={async () => {
          if (rejectUserTarget) {
            try {
              await rejectAndDeleteUser(rejectUserTarget);
            } catch (err) {
              pushToast(
                'error',
                err instanceof Error
                  ? err.message
                  : tx(language, 'Unable to delete account', 'অ্যাকাউন্ট মুছে ফেলা যায়নি')
              );
            } finally {
              setRejectUserTarget(null);
            }
          }
        }}
      />

      <ConfirmModal
        open={Boolean(pendingRestoreJson)}
        title={tx(language, 'Restore School Backup?', 'বিদ্যালয়ের ব্যাকআপ পুনরুদ্ধার করবেন?')}
        message={tx(
          language,
          'This will restore all students, teachers, attendance logs, marksheets, routines, fees, certificates, notices, settings, and documents from the selected JSON backup file.',
          'এটি নির্বাচিত ব্যাকআপ ফাইল থেকে সকল শিক্ষার্থী, শিক্ষক, উপস্থিতি, মার্কশিট, রুটিন, ফি, সনদ, নোটিশ, সেটিংস ও ডকুমেন্ট পুনরুদ্ধার করবে।'
        )}
        confirmLabel={tx(language, 'Restore Now', 'এখনই পুনরুদ্ধার করুন')}
        destructive={false}
        onCancel={() => setPendingRestoreJson(null)}
        onConfirm={async () => {
          if (pendingRestoreJson) {
            try {
              await restoreSchoolBackup(pendingRestoreJson);
            } catch {
              pushToast(
                'error',
                tx(language, 'Invalid backup JSON file', 'ব্যাকআপ ফাইলটি সঠিক নয়')
              );
            }
            setPendingRestoreJson(null);
          }
        }}
      />

      <ConfirmModal
        open={confirmGdriveRestoreOpen}
        title={tx(language, 'Restore from Google Drive?', 'গুগল ড্রাইভ থেকে ডাটা ফিরিয়ে আনবেন?')}
        message={tx(
          language,
          'This will fetch the latest backup from your Google Drive Auto-Backup URL and restore all Students, Teachers, Staff, Attendance logs, Exam Marks, Exam Routines, Fee payments, Certificates, Notices, Settings, and uploaded Photos/Documents.',
          'এটি আপনার গুগল ড্রাইভ ব্যাকআপ URL থেকে সর্বশেষ সংরক্ষিত সকল শিক্ষার্থী, শিক্ষক, কর্মচারী, উপস্থিতি, মার্কশিট, রুটিন, ফি, সনদ, নোটিশ, সেটিংস ও ছবি/ডকুমেন্ট ফিরিয়ে আনবে।'
        )}
        confirmLabel={tx(language, 'Restore from Google Drive', 'গুগল ড্রাইভ থেকে পুনরুদ্ধার করুন')}
        destructive={false}
        onCancel={() => setConfirmGdriveRestoreOpen(false)}
        onConfirm={async () => {
          setConfirmGdriveRestoreOpen(false);
          setRestoringGdrive(true);
          try {
            await restoreFromGoogleDrive(gdriveUrlInput || settings.googleDriveBackupUrl);
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error
                ? err.message
                : tx(
                    language,
                    'Failed to restore backup from Google Drive',
                    'গুগল ড্রাইভ থেকে ব্যাকআপ পুনরুদ্ধার ব্যর্থ হয়েছে'
                  )
            );
          } finally {
            setRestoringGdrive(false);
          }
        }}
      />

      {editUserTarget && (
        <AdminEditUserModal user={editUserTarget} onClose={() => setEditUserTarget(null)} />
      )}
    </div>
  );
};
