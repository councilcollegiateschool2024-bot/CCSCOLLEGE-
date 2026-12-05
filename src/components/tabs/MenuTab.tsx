import React, { useEffect, useState } from 'react';
import {
  Award,
  Banknote,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  Copy,
  DatabaseBackup,
  Download,
  FileBadge,
  FileSpreadsheet,
  Globe,
  GraduationCap,
  KeyRound,
  Languages,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquareCode,
  Navigation,
  QrCode,
  RefreshCw,
  Save,
  Settings,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  formatSyncTimestampDMYHM,
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  isValidGoogleDriveWebhookUrl,
  resolveEffectiveGdriveUrl,
} from '../../lib/googleDriveSync';
import { useSchool } from '../../context/SchoolContext';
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
  getRoleLabel,
  getUiText,
  optimizeLogoImageFile,
  SCHOOL_LOGO_URL,
} from '../../lib/utils';
import {
  CLASS_LIST,
  type ClassTeacherAssignment,
  type SubPageId,
  type TabId,
  type UserProfile,
  type UserRole,
} from '../../types';
import { ChangePasswordSection } from '../ChangePasswordSection';
import { ConfirmModal } from '../ConfirmModal';
import { FeeStructureEditor } from '../FeeStructureEditor';
import { MarkSystemEditor } from '../MarkSystemEditor';
import { OfficialSchoolProfileCard } from '../OfficialSchoolProfileCard';
import { PersonalInfoSettingsSection } from '../PersonalInfoSettingsSection';

interface MenuTabProps {
  onNavigateTab?: (tab: TabId) => void;
  onOpenSubPage: (page: SubPageId) => void;
  openChangePasswordNonce?: number;
  openPersonalInfoNonce?: number;
}

type AccordionKey =
  | 'personal_info'
  | 'change_password'
  | 'language'
  | 'roles'
  | 'class_teachers'
  | 'school_attendance'
  | 'mark_system'
  | 'sms'
  | 'backup';

export const MenuTab: React.FC<MenuTabProps> = ({
  onNavigateTab,
  onOpenSubPage,
  openChangePasswordNonce = 0,
  openPersonalInfoNonce = 0,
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
    logout,
    pushToast,
  } = useSchool();

  const t = getUiText(language);
  const [aboutSchoolOpen, setAboutSchoolOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openAccordion, setOpenAccordion] = useState<AccordionKey | null>(null);
  const aboutPanelRef = React.useRef<HTMLDivElement | null>(null);
  const settingsPanelRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (openChangePasswordNonce > 0) {
      setAboutSchoolOpen(false);
      setSettingsOpen(true);
      setOpenAccordion('change_password');
      window.setTimeout(() => {
        settingsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [openChangePasswordNonce]);

  useEffect(() => {
    if (openPersonalInfoNonce > 0) {
      setAboutSchoolOpen(false);
      setSettingsOpen(true);
      setOpenAccordion('personal_info');
      window.setTimeout(() => {
        settingsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [openPersonalInfoNonce]);
  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [capturingGps, setCapturingGps] = useState(false);
  const [gdriveUrlInput, setGdriveUrlInput] = useState<string>(
    () => resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl)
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

  // Local editable settings state synced from Firestore settings
  const [gpsForm, setGpsForm] = useState({
    schoolLat: settings.schoolLat,
    schoolLng: settings.schoolLng,
    geofenceRadiusMeters: settings.geofenceRadiusMeters,
    attendanceStartTime: settings.attendanceStartTime,
    lateThresholdTime: settings.lateThresholdTime,
    standardOutTime: settings.standardOutTime,
    attendanceCutoffTime: settings.attendanceCutoffTime || '10:00',
    attendanceCutoffEnabled: settings.attendanceCutoffEnabled !== false,
  });

  const [academicForm, setAcademicForm] = useState({
    language: language,
    academicSession: settings.academicSession,
    schoolName: settings.schoolName,
    schoolNameBn: settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
    eiin: settings.eiin,
    schoolCode: settings.schoolCode || '491957',
    emisCode: settings.emisCode || '00702040143',
    isActiveStatus: settings.isActiveStatus !== false,
    teachingApproved: settings.teachingApproved !== false,
    division: settings.division && !/rangpur/i.test(settings.division) ? settings.division : '',
    divisionBn: settings.divisionBn && !/রংপুর/.test(settings.divisionBn) ? settings.divisionBn : '',
    district: settings.district || 'Thakurgaon',
    districtBn: settings.districtBn || 'ঠাকুরগাঁও',
    upazila: settings.upazila || 'Ranishankail',
    upazilaBn: settings.upazilaBn || 'রানীসংকৈল',
    cluster: settings.cluster || 'Kadihat',
    clusterBn: settings.clusterBn || 'কাদিহাট',
    unionWard: settings.unionWard || 'No. 1 Dharmagarh',
    unionWardBn: settings.unionWardBn || '১নং ধর্মগড়',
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
    establishedYear: settings.establishedYear || '2024',
    address: settings.address || 'No. 1 Dharmagarh, Ranishankail, Thakurgaon',
    schoolLogoUrl: settings.schoolLogoUrl || SCHOOL_LOGO_URL,
    defaultMonthlyFee: settings.defaultMonthlyFee,
    defaultExamFee: settings.defaultExamFee,
  });
  const [processingLogo, setProcessingLogo] = useState(false);

  const [smsForm, setSmsForm] = useState({
    smsProvider: settings.smsProvider,
    smsSenderId: settings.smsSenderId,
    smsApiUrl: settings.smsApiUrl,
    smsAutoAttendance: settings.smsAutoAttendance,
    smsAutoFees: settings.smsAutoFees,
    smsAutoNotice: settings.smsAutoNotice,
  });

  const [rejectUserTarget, setRejectUserTarget] = useState<UserProfile | null>(null);
  const [selectedTransferTargetId, setSelectedTransferTargetId] = useState<string>('');
  const [transferConfirmUser, setTransferConfirmUser] = useState<UserProfile | null>(null);
  const [transferringHeadteacher, setTransferringHeadteacher] = useState(false);
  const [pendingRestoreJson, setPendingRestoreJson] = useState<string | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const isActualHeadteacher =
    currentProfile?.role === 'headteacher' && currentProfile?.status === 'approved';
  const canEditSettings = effectiveRole === 'headteacher' || effectiveRole === 'admin';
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

  const [classTeachersDraft, setClassTeachersDraft] = useState<
    Record<string, ClassTeacherAssignment>
  >(() => ({ ...(settings.classTeachers || {}) }));

  // Build deduplicated list of teachers/leadership available for Class Teacher assignment
  const classTeacherCandidates = React.useMemo(() => {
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
      const linkedUsr = users.find(
        (u) =>
          (m.normalizedPhone && u.normalizedPhone === m.normalizedPhone) ||
          (m.ownerId && u.uid === m.ownerId)
      );
      const phone = m.normalizedPhone || linkedUsr?.normalizedPhone || '';
      if (phone) seenPhones.add(phone);
      seenIds.add(m.id);
      list.push({
        key: m.id,
        staffId: m.id,
        userId: linkedUsr?.uid || m.ownerId || '',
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
      if (u.normalizedPhone && seenPhones.has(u.normalizedPhone)) continue;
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

  const toggleAccordion = (key: AccordionKey) => {
    setOpenAccordion((prev) => {
      const next = prev === key ? null : key;
      if (next === 'class_teachers') {
        setClassTeachersDraft({ ...(settings.classTeachers || {}) });
      }
      if (next === 'school_attendance') {
        setGpsForm({
          schoolLat: settings.schoolLat,
          schoolLng: settings.schoolLng,
          geofenceRadiusMeters: settings.geofenceRadiusMeters,
          attendanceStartTime: settings.attendanceStartTime,
          lateThresholdTime: settings.lateThresholdTime,
          standardOutTime: settings.standardOutTime,
          attendanceCutoffTime: settings.attendanceCutoffTime || '10:00',
          attendanceCutoffEnabled: settings.attendanceCutoffEnabled !== false,
        });
        setAcademicForm({
          language: language,
          academicSession: settings.academicSession,
          schoolName: settings.schoolName,
          schoolNameBn: settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
          eiin: settings.eiin,
          schoolCode: settings.schoolCode || '491957',
          emisCode: settings.emisCode || '00702040143',
          isActiveStatus: settings.isActiveStatus !== false,
          teachingApproved: settings.teachingApproved !== false,
          division: settings.division && !/rangpur/i.test(settings.division) ? settings.division : '',
          divisionBn: settings.divisionBn && !/রংপুর/.test(settings.divisionBn) ? settings.divisionBn : '',
          district: settings.district || 'Thakurgaon',
          districtBn: settings.districtBn || 'ঠাকুরগাঁও',
          upazila: settings.upazila || 'Ranishankail',
          upazilaBn: settings.upazilaBn || 'রানীসংকৈল',
          cluster: settings.cluster || 'Kadihat',
          clusterBn: settings.clusterBn || 'কাদিহাট',
          unionWard: settings.unionWard || 'No. 1 Dharmagarh',
          unionWardBn: settings.unionWardBn || '১নং ধর্মগড়',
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
          establishedYear: settings.establishedYear || '2024',
          address: settings.address || 'No. 1 Dharmagarh, Ranishankail, Thakurgaon',
          schoolLogoUrl: settings.schoolLogoUrl || SCHOOL_LOGO_URL,
          defaultMonthlyFee: settings.defaultMonthlyFee,
          defaultExamFee: settings.defaultExamFee,
        });
      } else if (next === 'sms') {
        setSmsForm({
          smsProvider: settings.smsProvider,
          smsSenderId: settings.smsSenderId,
          smsApiUrl: settings.smsApiUrl,
          smsAutoAttendance: settings.smsAutoAttendance,
          smsAutoFees: settings.smsAutoFees,
          smsAutoNotice: settings.smsAutoNotice,
        });
      } else if (next === 'backup') {
        setGdriveUrlInput(resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl));
      }
      return next;
    });
  };

  const handleCaptureLiveCampusGps = () => {
    if (!navigator.geolocation) {
      pushToast(
        'error',
        tx(
          language,
          'Geolocation is not supported in this browser.',
          'এই ব্রাউজারে লোকেশন সেবা সমর্থিত নয়।'
        )
      );
      return;
    }
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsForm((prev) => ({
          ...prev,
          schoolLat: Number(pos.coords.latitude.toFixed(6)),
          schoolLng: Number(pos.coords.longitude.toFixed(6)),
        }));
        setCapturingGps(false);
        pushToast(
          'success',
          tx(
            language,
            'Live campus GPS coordinates captured. Click Save Permanently to lock.',
            'বিদ্যালয়ের বর্তমান জিপিএস অবস্থান সংগ্রহ হয়েছে। স্থায়ীভাবে সংরক্ষণ করতে সেভ বাটনে ক্লিক করুন।'
          )
        );
      },
      () => {
        setCapturingGps(false);
        pushToast(
          'error',
          tx(
            language,
            'Unable to capture live GPS. Please allow location access.',
            'জিপিএস অবস্থান সংগ্রহ করা যায়নি। অনুগ্রহ করে লোকেশন অনুমতি দিন।'
          )
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleDownloadBackup = async () => {
    const data = exportSchoolBackup();
    const blob = new Blob([data], { type: 'application/json' });
    const outcome = await downloadUniversalBlob(
      blob,
      `ccs-school-backup-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    if (outcome !== 'cancelled') {
      pushToast(
        'success',
        tx(language, 'Full school database backup downloaded', 'বিদ্যালয়ের সম্পূর্ণ ডাটাবেজ ব্যাকআপ ডাউনলোড হয়েছে')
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

  const handleUploadOfficialLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingLogo(true);
    try {
      const optimized = await optimizeLogoImageFile(file);
      setAcademicForm((prev) => ({ ...prev, schoolLogoUrl: optimized }));
      await saveSettings({
        ...academicForm,
        schoolLogoUrl: optimized,
      });
      pushToast(
        'success',
        tx(
          language,
          'Official school logo saved permanently across all screens & print documents',
          'বিদ্যালয়ের অফিসিয়াল লোগো সব পাতা ও প্রিন্ট ডকুমেন্টের জন্য স্থায়ীভাবে সংরক্ষিত হয়েছে'
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to process logo image', 'লোগো ছবি প্রক্রিয়া করা যায়নি')
      );
    } finally {
      setProcessingLogo(false);
    }
  };

  const displayName =
    language === 'bn'
      ? currentProfile?.fullNameBn || currentProfile?.fullName || authUser?.displayName || 'অতিথি ব্যবহারকারী'
      : currentProfile?.fullName || authUser?.displayName || 'Guest User';

  const pendingUsersCount = users.filter((u) => u.status === 'pending').length;

  const handleToggleAboutSchool = () => {
    setAboutSchoolOpen((prev) => {
      const next = !prev;
      if (next) {
        setSettingsOpen(false);
        window.setTimeout(() => {
          aboutPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      }
      return next;
    });
  };

  const handleToggleSettings = () => {
    setSettingsOpen((prev) => {
      const next = !prev;
      if (next) {
        setAboutSchoolOpen(false);
        window.setTimeout(() => {
          settingsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      }
      return next;
    });
  };

  // Single Unified Menu Grid — ordered by daily usage frequency (top to bottom), zero duplicates, strictly role-filtered
  const unifiedMenuItems: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
    visible: boolean;
    active?: boolean;
    badgeCount?: number;
  }> = [
    // Top Rows — Daily Frequent Tasks
    {
      id: 'attendance',
      label:
        effectiveRole === 'student'
          ? tx(language, 'My Attendance', 'আমার হাজিরা')
          : t.takeAttendance,
      icon: <CalendarCheck className="w-5 h-5 text-[#1877F2] shrink-0" />,
      onClick: () => onNavigateTab?.('attendance'),
      visible: true,
    },
    {
      id: 'qr_scanner',
      label: tx(language, 'QR Scanner', 'QR স্ক্যানার'),
      icon: <QrCode className="w-5 h-5 text-sky-600 shrink-0" />,
      onClick: () =>
        onNavigateTab ? onNavigateTab('qr_scanner') : onOpenSubPage('qr_scanner'),
      visible: canAccessShortcut(effectiveRole, 'qr_scanner'),
    },
    {
      id: 'fees',
      label:
        effectiveRole === 'headteacher'
          ? t.collectFee
          : effectiveRole === 'student'
            ? tx(language, 'My Fee', 'আমার ফি')
            : tx(language, 'Collect Fee', 'ফি সংগ্রহ'),
      icon: <Banknote className="w-5 h-5 text-emerald-600 shrink-0" />,
      onClick: () => onOpenSubPage('fees'),
      visible: canAccessShortcut(effectiveRole, 'fees'),
    },
    {
      id: 'notices',
      label: ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(effectiveRole)
        ? t.postNotice
        : tx(language, 'Notice Board', 'নোটিশ বোর্ড'),
      icon: <Megaphone className="w-5 h-5 text-amber-600 shrink-0" />,
      onClick: () => onOpenSubPage('notices'),
      visible: canAccessShortcut(effectiveRole, 'notices'),
    },
    {
      id: 'leaves',
      label: tx(language, 'Leave Applications', 'ছুটির আবেদন'),
      icon: <CalendarClock className="w-5 h-5 text-pink-600 shrink-0" />,
      onClick: () => onOpenSubPage('leaves'),
      visible: canAccessShortcut(effectiveRole, 'leaves'),
    },
    {
      id: 'results',
      label:
        effectiveRole === 'student'
          ? tx(language, 'My Results', 'আমার ফলাফল')
          : tx(language, 'Results & Marksheet', 'ফলাফল ও মার্কশিট'),
      icon: <FileSpreadsheet className="w-5 h-5 text-amber-600 shrink-0" />,
      onClick: () => onOpenSubPage('results'),
      visible: canAccessShortcut(effectiveRole, 'results'),
    },

    // Middle & Lower Rows — Occasional & Setup Tasks
    {
      id: 'admission',
      label:
        effectiveRole === 'student'
          ? tx(language, 'New Admission', 'নতুন ভর্তি')
          : tx(language, 'Admission', 'ভর্তি'),
      icon: <UserPlus className="w-5 h-5 text-rose-600 shrink-0" />,
      onClick: () => onOpenSubPage('admission'),
      visible: canAccessShortcut(effectiveRole, 'admission'),
    },
    {
      id: 'exam_routine',
      label:
        effectiveRole === 'student'
          ? tx(language, 'Exam Routine', 'পরীক্ষার রুটিন')
          : tx(language, 'Exam Schedule', 'পরীক্ষার সময়সূচি'),
      icon: <CalendarDays className="w-5 h-5 text-violet-600 shrink-0" />,
      onClick: () => onOpenSubPage('exam_routine'),
      visible: canAccessShortcut(effectiveRole, 'exam_routine'),
    },
    {
      id: 'admit_card',
      label:
        effectiveRole === 'student'
          ? tx(language, 'My Admit Card', 'আমার প্রবেশপত্র')
          : t.admitCard,
      icon: <FileBadge className="w-5 h-5 text-indigo-600 shrink-0" />,
      onClick: () => onOpenSubPage('admit_card'),
      visible: canAccessShortcut(effectiveRole, 'admit_card'),
    },
    {
      id: 'students',
      label: tx(language, 'Students', 'শিক্ষার্থী'),
      icon: <GraduationCap className="w-5 h-5 text-[#1877F2] shrink-0" />,
      onClick: () => onOpenSubPage('students'),
      visible: canAccessShortcut(effectiveRole, 'students'),
    },
    {
      id: 'staff',
      label: tx(language, 'Teachers & Staff', 'শিক্ষক ও কর্মচারী'),
      icon: <Users className="w-5 h-5 text-emerald-600 shrink-0" />,
      onClick: () => onOpenSubPage('staff'),
      visible: canAccessShortcut(effectiveRole, 'staff'),
    },
    {
      id: 'teacher_salary',
      label:
        effectiveRole === 'admin' || effectiveRole === 'headteacher'
          ? tx(language, 'Teacher Salary', 'শিক্ষক বেতন')
          : tx(language, 'My Salary', 'আমার বেতন'),
      icon: <Wallet className="w-5 h-5 text-teal-600 shrink-0" />,
      onClick: () => onOpenSubPage('teacher_salary'),
      visible: canAccessShortcut(effectiveRole, 'teacher_salary'),
    },
    {
      id: 'certificates',
      label: tx(language, 'Certificates', 'সনদপত্র'),
      icon: <Award className="w-5 h-5 text-orange-600 shrink-0" />,
      onClick: () => onOpenSubPage('certificates'),
      visible: canAccessShortcut(effectiveRole, 'certificates'),
    },
    {
      id: 'about_school',
      label: tx(language, 'About School', 'প্রতিষ্ঠানের তথ্য'),
      icon: <Building2 className="w-5 h-5 text-amber-700 shrink-0" />,
      onClick: handleToggleAboutSchool,
      visible: true,
      active: aboutSchoolOpen,
    },
    {
      id: 'settings',
      label: tx(language, 'Settings', 'সেটিংস'),
      icon: <Settings className="w-5 h-5 text-[#1877F2] shrink-0" />,
      onClick: handleToggleSettings,
      visible: true,
      active: settingsOpen,
      badgeCount: canEditSettings && pendingUsersCount > 0 ? pendingUsersCount : 0,
    },
  ].filter((item) => item.visible);

  return (
    <div className="space-y-4 pb-[120px] w-full max-w-full">
      {/* Single Unified 2-Column Menu Grid (Prioritized by Daily Usage, Zero Sub-Sections, Zero Duplicates) */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3">
        <div className="grid grid-cols-2 gap-2.5">
          {unifiedMenuItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-expanded={
                item.id === 'settings'
                  ? settingsOpen
                  : item.id === 'about_school'
                    ? aboutSchoolOpen
                    : undefined
              }
              className={`w-full min-w-0 min-h-[52px] px-3.5 py-3 rounded-xl border active:scale-[0.98] transition-all flex items-center gap-2.5 text-left ${
                item.active
                  ? 'bg-[#E7F3FF] border-[#1877F2]/40 ring-1 ring-[#1877F2]'
                  : 'bg-gray-100/90 border-gray-200/80 hover:bg-gray-200/70'
              }`}
            >
              {item.icon}
              <span className="text-[13.5px] sm:text-[14px] font-semibold text-[#050505] leading-snug break-words flex-1">
                {item.label}
              </span>
              {item.badgeCount ? (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold inline-flex items-center justify-center shrink-0">
                  {fmtDigits(item.badgeCount, language)}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Expandable Inline Panel: About School (Opens when "About School" card is tapped) */}
      {aboutSchoolOpen && (
        <div
          ref={aboutPanelRef}
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
        >
          <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </span>
              <p className="text-sm font-bold text-[#050505] truncate">
                {tx(language, 'About School', 'প্রতিষ্ঠানের তথ্য')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAboutSchoolOpen(false)}
              className="text-xs font-bold text-[#1877F2] hover:underline shrink-0"
            >
              {tx(language, 'Close', 'বন্ধ করুন')}
            </button>
          </div>
          <OfficialSchoolProfileCard embedded />
        </div>
      )}

      {/* Expandable Inline Panel: Settings (Opens when "Settings" card is tapped) */}
      {settingsOpen && (
        <div
          ref={settingsPanelRef}
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
        >
          <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                <Settings className="w-4 h-4" />
              </span>
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <p className="text-sm font-extrabold text-[#050505]">
                  {tx(language, 'Settings & Privacy', 'সেটিংস ও প্রাইভেসি')}
                </p>
                {canEditSettings && pendingUsersCount > 0 && (
                  <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                    {fmtDigits(pendingUsersCount, language)} {tx(language, 'Pending', 'অপেক্ষমাণ')}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="text-xs font-bold text-[#1877F2] hover:underline shrink-0"
            >
              {tx(language, 'Close', 'বন্ধ করুন')}
            </button>
          </div>

          <div className="p-3 sm:p-4 pb-12 space-y-4 bg-[#F0F2F5]/70 rounded-b-2xl">
              {/* Group 1: Account */}
              <div className="space-y-1.5">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#65676B] px-1">
                  {tx(language, 'Account', 'অ্যাকাউন্ট')}
                </h4>
                <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.05)] divide-y divide-gray-100">
                  {/* Row: My Personal Information */}
                  <div>
                    <button
                      type="button"
                      aria-expanded={openAccordion === 'personal_info'}
                      onClick={() => toggleAccordion('personal_info')}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-10 h-10 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                          <UserCog className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-bold text-[#050505] leading-snug">
                            {tx(language, 'My Personal Information', 'আমার ব্যক্তিগত তথ্য')}
                          </span>
                          <span className="block text-xs text-[#65676B] truncate">
                            {tx(
                              language,
                              'Profile photo, Bangla & English name, qualification & phone',
                              'প্রোফাইল ছবি, নাম, শিক্ষাগত যোগ্যতা ও মোবাইল নম্বর'
                            )}
                          </span>
                        </div>
                      </div>
                      <ChevronRight
                        className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                          openAccordion === 'personal_info' ? 'rotate-90 text-[#1877F2]' : ''
                        }`}
                      />
                    </button>

                    {openAccordion === 'personal_info' && (
                      <PersonalInfoSettingsSection mode="profile" />
                    )}
                  </div>

                  {/* Row: Change Password */}
                  <div>
                    <button
                      type="button"
                      aria-expanded={openAccordion === 'change_password'}
                      onClick={() => toggleAccordion('change_password')}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-10 h-10 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                          <KeyRound className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-[#050505] leading-snug">
                              {tx(language, 'Change Password', 'পাসওয়ার্ড পরিবর্তন')}
                            </span>
                            {currentProfile?.usingDefaultPassword && (
                              <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                                {tx(language, 'Action Needed', 'আপডেট করুন')}
                              </span>
                            )}
                          </div>
                          <span className="block text-xs text-[#65676B] truncate">
                            {tx(
                              language,
                              'Update your login password or reset via OTP',
                              'লগইন পাসওয়ার্ড পরিবর্তন বা OTP দিয়ে রিসেট করুন'
                            )}
                          </span>
                        </div>
                      </div>
                      <ChevronRight
                        className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                          openAccordion === 'change_password' ? 'rotate-90 text-[#1877F2]' : ''
                        }`}
                      />
                    </button>

                    {openAccordion === 'change_password' && (
                      <div className="border-t border-gray-100 bg-[#F7F8FA]">
                        <ChangePasswordSection />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Group 2: Preferences */}
              <div className="space-y-1.5">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#65676B] px-1">
                  {tx(language, 'Preferences', 'পছন্দসমূহ')}
                </h4>
                <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.05)] divide-y divide-gray-100">
                  {/* Row: Language / ভাষা */}
                  <div>
                    <button
                      type="button"
                      aria-expanded={openAccordion === 'language'}
                      onClick={() => toggleAccordion('language')}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-10 h-10 rounded-full bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
                          <Languages className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-sm font-bold text-[#050505] leading-snug">
                            {tx(language, 'Language / ভাষা', 'ভাষা / Language')}
                          </span>
                          <span className="block text-xs text-[#65676B] truncate">
                            {language === 'bn'
                              ? 'বর্তমান ভাষা: বাংলা (ইংরেজি বা বাংলা নির্বাচন করুন)'
                              : 'Current: English (Switch between English and Bangla)'}
                          </span>
                        </div>
                      </div>
                      <ChevronRight
                        className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                          openAccordion === 'language' ? 'rotate-90 text-[#1877F2]' : ''
                        }`}
                      />
                    </button>

                    {openAccordion === 'language' && (
                      <div className="px-4 py-3.5 border-t border-gray-100 bg-[#F7F8FA] space-y-2.5">
                        <p className="text-xs text-[#65676B]">
                          {tx(
                            language,
                            'Choose your preferred display language across the entire app.',
                            'অ্যাপের সকল পাতায় ব্যবহারের জন্য আপনার পছন্দের ভাষা নির্বাচন করুন।'
                          )}
                        </p>
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setLanguage('en')}
                            className={`min-h-[44px] px-3.5 rounded-xl border text-sm font-bold flex items-center justify-between gap-2 transition-colors ${
                              language === 'en'
                                ? 'bg-[#E7F3FF] border-[#1877F2] text-[#1877F2]'
                                : 'bg-white border-[#E4E6EB] text-[#050505] hover:bg-[#F0F2F5]'
                            }`}
                          >
                            <span>English</span>
                            {language === 'en' && <Check className="w-4 h-4 shrink-0" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setLanguage('bn')}
                            className={`min-h-[44px] px-3.5 rounded-xl border text-sm font-bold flex items-center justify-between gap-2 transition-colors ${
                              language === 'bn'
                                ? 'bg-[#E7F3FF] border-[#1877F2] text-[#1877F2]'
                                : 'bg-white border-[#E4E6EB] text-[#050505] hover:bg-[#F0F2F5]'
                            }`}
                          >
                            <span>বাংলা</span>
                            {language === 'bn' && <Check className="w-4 h-4 shrink-0" />}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Row: Notification Preferences & SMS (Admin/Headteacher only) */}
                  {canEditSettings && (
                    <div>
                      <button
                        type="button"
                        aria-expanded={openAccordion === 'sms'}
                        onClick={() => toggleAccordion('sms')}
                        className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                            <MessageSquareCode className="w-5 h-5" />
                          </span>
                          <div className="min-w-0">
                            <span className="block text-sm font-bold text-[#050505] leading-snug">
                              {tx(language, 'Notification Preferences & SMS', 'বিজ্ঞপ্তি ও এসএমএস সেটিংস')}
                            </span>
                            <span className="block text-xs text-[#65676B] truncate">
                              {tx(
                                language,
                                'SMS gateway, attendance, fee & urgent notice alerts',
                                'এসএমএস গেটওয়ে, উপস্থিতি, ফি ও জরুরি নোটিশ সতর্কতা'
                              )}
                            </span>
                          </div>
                        </div>
                        <ChevronRight
                          className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                            openAccordion === 'sms' ? 'rotate-90 text-[#1877F2]' : ''
                          }`}
                        />
                      </button>

                      {openAccordion === 'sms' && (
                        <div className="px-4 pb-4 pt-3 border-t border-gray-100 bg-[#F7F8FA] space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="text-xs font-semibold text-[#65676B]">
                                {tx(language, 'Gateway Provider', 'গেটওয়ে প্রোভাইডার')}
                              </label>
                              <input
                                type="text"
                                value={smsForm.smsProvider}
                                onChange={(e) => setSmsForm((p) => ({ ...p, smsProvider: e.target.value }))}
                                className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                                className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num font-semibold"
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
                              className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
                            />
                          </div>
                          <div className="space-y-2 text-xs font-semibold text-[#050505]">
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={smsForm.smsAutoAttendance}
                                onChange={(e) =>
                                  setSmsForm((p) => ({ ...p, smsAutoAttendance: e.target.checked }))
                                }
                              />
                              {tx(
                                language,
                                'Auto-SMS Guardians on Student Absence',
                                'শিক্ষার্থী অনুপস্থিত থাকলে অভিভাবককে স্বয়ংক্রিয় এসএমএস পাঠান'
                              )}
                            </label>
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={smsForm.smsAutoFees}
                                onChange={(e) =>
                                  setSmsForm((p) => ({ ...p, smsAutoFees: e.target.checked }))
                                }
                              />
                              {tx(
                                language,
                                'Auto-SMS Receipt Confirmation on Fee Payment',
                                'ফি পরিশোধে স্বয়ংক্রিয় রসিদ নিশ্চিতকরণ এসএমএস পাঠান'
                              )}
                            </label>
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={smsForm.smsAutoNotice}
                                onChange={(e) =>
                                  setSmsForm((p) => ({ ...p, smsAutoNotice: e.target.checked }))
                                }
                              />
                              {tx(
                                language,
                                `Auto-SMS Urgent Notices from Sender ID "${smsForm.smsSenderId}"`,
                                `"${smsForm.smsSenderId}" সেন্ডার আইডি থেকে জরুরি নোটিশ স্বয়ংক্রিয় এসএমএস পাঠান`
                              )}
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
                            className="w-full min-h-[42px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                          >
                            <Save className="w-4 h-4" />
                            {savingSection === 'sms'
                              ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                              : tx(language, 'Save SMS Gateway Settings', 'এসএমএস গেটওয়ে সেটিংস সংরক্ষণ করুন')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Group 3: School & System (Admin & Headteacher Only) */}
              {canEditSettings && (
                <div className="space-y-1.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#65676B] px-1">
                    {tx(language, 'School & System', 'বিদ্যালয় ও সিস্টেম')}
                  </h4>
                  <div className="bg-white rounded-xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.05)] divide-y divide-gray-100">
            {/* Row: Role & Account Control */}
            <div>
              <button
                type="button"
                aria-expanded={openAccordion === 'roles'}
                onClick={() => toggleAccordion('roles')}
                className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#050505] leading-snug">
                        {tx(language, 'Role & Account Control', 'পদ ও অ্যাকাউন্ট নিয়ন্ত্রণ')}
                      </span>
                      {pendingUsersCount > 0 && (
                        <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                          {fmtDigits(pendingUsersCount, language)} {tx(language, 'Pending', 'অপেক্ষমাণ')}
                        </span>
                      )}
                    </div>
                    <span className="block text-xs text-[#65676B] truncate">
                      {tx(
                        language,
                        'Approve accounts, manage roles & leadership transfer',
                        'অ্যাকাউন্ট অনুমোদন, পদ পরিচালনা ও দায়িত্ব হস্তান্তর'
                      )}
                    </span>
                  </div>
                </div>
                <ChevronRight
                  className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                    openAccordion === 'roles' ? 'rotate-90 text-[#1877F2]' : ''
                  }`}
                />
              </button>

              {openAccordion === 'roles' && (
                <div className="px-4 pb-4 pt-3 border-t border-gray-100 bg-[#F7F8FA] space-y-4">
                  {/* Headteacher Role Preview Switcher */}
                  {isActualHeadteacher && (
                    <div className="bg-white rounded-xl p-3 border border-[#E4E6EB] space-y-2">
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
                        ).map(
                          (r) => {
                            const active = (rolePreview || 'headteacher') === r;
                            return (
                              <button
                                key={r}
                                type="button"
                                onClick={() => setRolePreview(r === 'headteacher' ? null : r)}
                                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                                  active
                                    ? 'bg-[#1877F2] text-white'
                                    : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                                }`}
                              >
                                {getRoleLabel(r, language)}
                              </button>
                            );
                          }
                        )}
                      </div>
                    </div>
                  )}

                  {/* Approved Headteacher Leadership Transfer */}
                  <div className="bg-white rounded-xl p-3 border border-[#E4E6EB] space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <p className="text-xs font-bold text-[#050505]">
                          {tx(
                            language,
                            'Approved Headteacher Role (Changeable Leadership)',
                            'অনুমোদিত প্রধান শিক্ষক পদ (দায়িত্ব হস্তান্তরযোগ্য)'
                          )}
                        </p>
                        <p className="text-[11px] text-[#65676B] mt-0.5">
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
                      <span className="text-[10px] font-bold text-[#1877F2] bg-[#E7F3FF] px-2 py-0.5 rounded-full">
                        {tx(language, 'Min. 1 Active Required', 'ন্যূনতম ১ জন সক্রিয় প্রয়োজন')}
                      </span>
                    </div>

                    {transferCandidates.length > 0 && (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                        <select
                          value={selectedTransferTargetId}
                          onChange={(e) => setSelectedTransferTargetId(e.target.value)}
                          className="flex-1 h-9 px-2.5 rounded-lg bg-[#F0F2F5] text-xs font-semibold text-[#050505]"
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
                              {language === 'bn' ? cand.fullNameBn || cand.fullName : cand.fullName}{' '}
                              ({getRoleLabel(cand.role, language)} ·{' '}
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
                          className="min-h-[36px] px-3.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs font-semibold transition-colors shrink-0"
                        >
                          {tx(language, 'Transfer Headteacher Role', 'প্রধান শিক্ষক দায়িত্ব হস্তান্তর')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Registered Accounts List (Pending approvals surfaced first) */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Registered Accounts', 'নিবন্ধিত অ্যাকাউন্টসমূহ')} (
                      {fmtDigits(users.length, language)})
                    </p>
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
                            className={`bg-white rounded-xl p-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              u.status === 'pending'
                                ? 'border-amber-300 bg-amber-50/30'
                                : 'border-[#E4E6EB]'
                            }`}
                          >
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-bold text-[#050505]">{uDisplayName}</p>
                                {isApprovedHeadteacher && (
                                  <span className="text-[10px] font-bold text-[#1877F2] bg-[#E7F3FF] border border-[#BFD9FF] px-2 py-0.5 rounded-full">
                                    {tx(language, 'Approved Headteacher', 'অনুমোদিত প্রধান শিক্ষক')}
                                  </span>
                                )}
                                {isProtectedAdmin && (
                                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                    {tx(language, 'Approved Admin', 'অনুমোদিত অ্যাডমিন')}
                                  </span>
                                )}
                                {u.status === 'pending' && (
                                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                                    {tx(language, 'Pending Approval', 'অনুমোদনের অপেক্ষায়')}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#65676B] mt-0.5">
                                {fmtDigits(
                                  u.normalizedPhone ||
                                    u.phoneNumber ||
                                    tx(language, 'No mobile', 'মোবাইল নম্বর নেই'),
                                  language
                                )}
                                {u.designation ? ` · ${u.designation}` : ''} ·{' '}
                                {tx(language, 'Status:', 'অবস্থা:')}{' '}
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

                            <div className="flex items-center gap-2 flex-wrap">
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
                                className="h-9 px-2.5 rounded-lg bg-[#F0F2F5] text-xs font-semibold text-[#050505] disabled:opacity-60"
                              >
                                <option value="headteacher">{localizeRole('headteacher', language)}</option>
                                <option value="assistant_headteacher">
                                  {localizeRole('assistant_headteacher', language)}
                                </option>
                                <option value="admin">{localizeRole('admin', language)}</option>
                                <option value="teacher">{localizeRole('teacher', language)}</option>
                                <option value="staff">{localizeRole('staff', language)}</option>
                                <option value="accountant">{localizeRole('accountant', language)}</option>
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
                                  className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  {tx(language, 'Approve', 'অনুমোদন')}
                                </button>
                              )}

                              {!isSelf && !isProtectedAdmin && !isSoleHeadteacher && (
                                <button
                                  type="button"
                                  onClick={() => setRejectUserTarget(u)}
                                  className="min-h-[36px] px-3 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-semibold inline-flex items-center gap-1"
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
              )}
            </div>

            {/* Row: School & Geofence Settings */}
            <div>
              <button
                type="button"
                aria-expanded={openAccordion === 'school_attendance'}
                onClick={() => toggleAccordion('school_attendance')}
                className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                    <MapPin className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-sm font-bold text-[#050505] leading-snug">
                      {tx(language, 'School & Geofence Settings', 'বিদ্যালয় ও জিওফেন্স সেটিংস')}
                    </span>
                    <span className="block text-xs text-[#65676B] truncate">
                      {tx(
                        language,
                        'School info, official logo, fees & 1000m campus geofence',
                        'বিদ্যালয়ের তথ্য, লোগো, ফি ও ১০০০ মিটার জিওফেন্স'
                      )}
                    </span>
                  </div>
                </div>
                <ChevronRight
                  className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                    openAccordion === 'school_attendance' ? 'rotate-90 text-[#1877F2]' : ''
                  }`}
                />
              </button>

              {openAccordion === 'school_attendance' && (
                <div className="px-4 pb-4 pt-3 border-t border-gray-100 bg-[#F7F8FA] space-y-5">
                  <div className="space-y-3">
                    <p className="text-xs font-extrabold text-[#050505] uppercase tracking-wide flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#1877F2]" />
                      {tx(language, 'Campus Geofence & Attendance Time', 'ক্যাম্পাস জিওফেন্স ও হাজিরার সময়')}
                    </p>
                  {!isActualHeadteacher && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 font-medium">
                      {tx(
                        language,
                        'GPS coordinates and campus geofence are Headteacher-only. Admin and Headteacher can update the Attendance Cutoff Time below.',
                        'জিপিএস অবস্থান ও ক্যাম্পাস দূরত্ব শুধু প্রধান শিক্ষক পরিবর্তন করতে পারবেন। অ্যাডমিন ও প্রধান শিক্ষক নিচের হাজিরার শেষ সময় হালনাগাদ করতে পারবেন।'
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={capturingGps || !isActualHeadteacher}
                    onClick={handleCaptureLiveCampusGps}
                    className="w-full min-h-[42px] px-4 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] disabled:opacity-50 text-[#1877F2] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Navigation className="w-4 h-4" />
                    {capturingGps
                      ? tx(language, 'Capturing Live Campus GPS...', 'বর্তমান ক্যাম্পাস জিপিএস সংগ্রহ হচ্ছে...')
                      : tx(language, 'Capture Live Campus GPS Location', 'ক্যাম্পাসের বর্তমান জিপিএস অবস্থান সংগ্রহ করুন')}
                  </button>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Latitude', 'অক্ষাংশ')}
                      </label>
                      <input
                        type="number"
                        step="0.000001"
                        disabled={!isActualHeadteacher}
                        value={gpsForm.schoolLat}
                        onChange={(e) =>
                          setGpsForm((p) => ({ ...p, schoolLat: Number(e.target.value) }))
                        }
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Longitude', 'দ্রাঘিমাংশ')}
                      </label>
                      <input
                        type="number"
                        step="0.000001"
                        disabled={!isActualHeadteacher}
                        value={gpsForm.schoolLng}
                        onChange={(e) =>
                          setGpsForm((p) => ({ ...p, schoolLng: Number(e.target.value) }))
                        }
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Geofence Radius (m)', 'জিওফেন্স দূরত্ব (মিটার)')}
                      </label>
                      <input
                        type="number"
                        min={50}
                        max={50000}
                        disabled={!isActualHeadteacher}
                        value={gpsForm.geofenceRadiusMeters}
                        onChange={(e) =>
                          setGpsForm((p) => ({
                            ...p,
                            geofenceRadiusMeters: Number(e.target.value) || 1000,
                          }))
                        }
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Start Time', 'শুরুর সময়')}
                      </label>
                      <input
                        type="time"
                        disabled={!isActualHeadteacher}
                        value={gpsForm.attendanceStartTime}
                        onChange={(e) =>
                          setGpsForm((p) => ({ ...p, attendanceStartTime: e.target.value }))
                        }
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Late Threshold', 'বিলম্বের সীমা')}
                      </label>
                      <input
                        type="time"
                        disabled={!isActualHeadteacher}
                        value={gpsForm.lateThresholdTime}
                        onChange={(e) =>
                          setGpsForm((p) => ({ ...p, lateThresholdTime: e.target.value }))
                        }
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Standard Out-Time', 'নির্ধারিত প্রস্থান সময়')}
                      </label>
                      <input
                        type="time"
                        disabled={!isActualHeadteacher}
                        value={gpsForm.standardOutTime}
                        onChange={(e) =>
                          setGpsForm((p) => ({ ...p, standardOutTime: e.target.value }))
                        }
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num disabled:opacity-60"
                      />
                    </div>
                  </div>

                  {/* Grouped Attendance Cutoff Time Setting */}
                  <div className="rounded-xl border border-amber-200 bg-white p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <p className="text-xs font-extrabold text-[#050505]">
                          {tx(language, 'Attendance Cutoff Time Setting', 'হাজিরার শেষ সময় সেটিংস')}
                        </p>
                        <p className="text-[11px] text-[#65676B]">
                          {tx(
                            language,
                            'Automatically locks the QR Code Scanner after this time. Only Admin or Headteacher can mark Bypass Present with a reason.',
                            'এই সময়ের পর QR স্ক্যানার স্বয়ংক্রিয়ভাবে বন্ধ হয়ে যাবে। এরপর শুধু অ্যাডমিন বা প্রধান শিক্ষক কারণ উল্লেখ করে বিশেষ উপস্থিতি দিতে পারবেন।'
                          )}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          gpsForm.attendanceCutoffEnabled
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {gpsForm.attendanceCutoffEnabled
                          ? tx(language, 'Auto-Lock On', 'স্বয়ংক্রিয় লক চালু')
                          : tx(language, 'Auto-Lock Off', 'স্বয়ংক্রিয় লক বন্ধ')}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="text-xs font-semibold text-[#65676B]">
                          {tx(language, 'Attendance Cutoff Time', 'হাজিরার শেষ সময়')}
                        </label>
                        <input
                          type="time"
                          disabled={!canEditSettings}
                          value={gpsForm.attendanceCutoffTime}
                          onChange={(e) =>
                            setGpsForm((p) => ({ ...p, attendanceCutoffTime: e.target.value }))
                          }
                          className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num disabled:opacity-60"
                        />
                      </div>
                      <label className="flex items-center gap-2 min-h-[40px] px-3 rounded-xl border border-[#CED0D4] bg-[#F7F8FA] cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canEditSettings}
                          checked={gpsForm.attendanceCutoffEnabled}
                          onChange={(e) =>
                            setGpsForm((p) => ({
                              ...p,
                              attendanceCutoffEnabled: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-[#1877F2]"
                        />
                        <span className="text-xs font-semibold text-[#050505]">
                          {tx(language, 'Auto-lock QR Scanner after cutoff', 'শেষ সময়ের পর QR স্ক্যানার বন্ধ রাখুন')}
                        </span>
                      </label>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={savingSection === 'gps' || !canEditSettings}
                    onClick={async () => {
                      setSavingSection('gps');
                      try {
                        if (isActualHeadteacher) {
                          await saveSettings(gpsForm);
                        } else {
                          await saveSettings({
                            attendanceCutoffTime: gpsForm.attendanceCutoffTime,
                            attendanceCutoffEnabled: gpsForm.attendanceCutoffEnabled,
                          });
                        }
                      } catch (err) {
                        pushToast(
                          'error',
                          err instanceof Error
                            ? err.message
                            : tx(language, 'Unable to save Location & Time settings', 'লোকেশন ও সময় সেটিংস সংরক্ষণ করা যায়নি')
                        );
                      } finally {
                        setSavingSection(null);
                      }
                    }}
                    className="w-full min-h-[42px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    {savingSection === 'gps'
                      ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                      : isActualHeadteacher
                        ? tx(
                            language,
                            'Save Location & Time Settings Permanently',
                            'লোকেশন ও সময় সেটিংস স্থায়ীভাবে সংরক্ষণ করুন'
                          )
                        : tx(
                            language,
                            'Save Attendance Cutoff Time',
                            'হাজিরার শেষ সময় সংরক্ষণ করুন'
                          )}
                  </button>
                  </div>

                  {/* School Info, Official Logo & Education Year Fees inside School & Geofence Settings */}
                  <div className="pt-4 border-t border-[#E4E6EB] space-y-3">
                    <p className="text-xs font-extrabold text-[#050505] uppercase tracking-wide flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-emerald-600" />
                      {tx(
                        language,
                        'School Information, Logo & Fee Settings',
                        'বিদ্যালয়ের তথ্য, লোগো ও ফি সেটিংস'
                      )}
                    </p>
                  {/* Official School Logo Permanent Manager */}
                  <div className="bg-white rounded-xl border border-[#E4E6EB] p-3.5 flex flex-col sm:flex-row sm:items-center gap-3.5">
                    <div className="w-16 h-16 rounded-full bg-white p-0.5 border-2 border-[#D4A017] overflow-hidden shrink-0 mx-auto sm:mx-0">
                      <img
                        src={academicForm.schoolLogoUrl || SCHOOL_LOGO_URL}
                        alt={tx(language, 'Official School Logo', 'বিদ্যালয়ের অফিসিয়াল লোগো')}
                        referrerPolicy="no-referrer"
                        className="w-full h-full rounded-full object-contain"
                      />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5 text-center sm:text-left">
                      <p className="text-xs font-bold text-[#050505]">
                        {tx(
                          language,
                          'Official School Logo (Header, Home Tab & All Print Documents)',
                          'বিদ্যালয়ের অফিসিয়াল লোগো (হেডার, হোম ট্যাব ও সকল প্রিন্ট ডকুমেন্ট)'
                        )}
                      </p>
                      <p className="text-[11px] text-[#65676B] leading-snug">
                        {tx(
                          language,
                          'Saved permanently to cloud settings so it never resets on refresh or updates.',
                          'ক্লাউড সেটিংসে স্থায়ীভাবে সংরক্ষিত থাকে, তাই রিফ্রেশ বা আপডেটে কখনো মুছে যায় না।'
                        )}
                      </p>
                      <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap pt-1">
                        <label className="min-h-[34px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                          <Upload className="w-3.5 h-3.5" />
                          {processingLogo
                            ? tx(language, 'Optimizing & Saving...', 'সংরক্ষণ হচ্ছে...')
                            : tx(language, 'Upload Official Logo', 'অফিসিয়াল লোগো আপলোড')}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={processingLogo}
                            onChange={(e) => void handleUploadOfficialLogo(e)}
                            className="hidden"
                          />
                        </label>
                        {academicForm.schoolLogoUrl !== SCHOOL_LOGO_URL && (
                          <button
                            type="button"
                            onClick={async () => {
                              setAcademicForm((p) => ({ ...p, schoolLogoUrl: SCHOOL_LOGO_URL }));
                              await saveSettings({ ...academicForm, schoolLogoUrl: SCHOOL_LOGO_URL });
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-semibold"
                          >
                            {tx(language, 'Reset Default Crest', 'ডিফল্ট লোগো ফিরিয়ে আনুন')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Institution Names — Bangla FIRST, English SECOND */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-semibold"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'EIIN Number (Code 1)', 'ইআইআইএন নম্বর (কোড ১)')}
                      </label>
                      <input
                        type="text"
                        value={academicForm.eiin}
                        onChange={(e) =>
                          setAcademicForm((p) => ({ ...p, eiin: e.target.value }))
                        }
                        placeholder="108452"
                        maxLength={32}
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'School Code (Code 2)', 'স্কুল কোড (কোড ২)')}
                      </label>
                      <input
                        type="text"
                        value={academicForm.schoolCode}
                        onChange={(e) =>
                          setAcademicForm((p) => ({ ...p, schoolCode: e.target.value }))
                        }
                        placeholder="491957"
                        maxLength={32}
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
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
                        placeholder="00702040143"
                        maxLength={32}
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Default Portal Language', 'পোর্টালের ডিফল্ট ভাষা')}
                      </label>
                      <select
                        value={academicForm.language}
                        onChange={(e) => {
                          const nextLang = e.target.value as 'en' | 'bn';
                          setAcademicForm((p) => ({ ...p, language: nextLang }));
                          setLanguage(nextLang);
                        }}
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-semibold"
                      >
                        <option value="en">{tx(language, 'English', 'ইংরেজি')}</option>
                        <option value="bn">{tx(language, 'Bangla', 'বাংলা')}</option>
                      </select>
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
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
                        placeholder="2024"
                        maxLength={16}
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Campus Address', 'ক্যাম্পাসের ঠিকানা')}
                      </label>
                      <input
                        type="text"
                        value={academicForm.address}
                        onChange={(e) =>
                          setAcademicForm((p) => ({ ...p, address: e.target.value }))
                        }
                        placeholder={tx(
                          language,
                          'No. 1 Dharmagarh, Ranishankail, Thakurgaon',
                          '১নং ধর্মগড়, রানীসংকৈল, ঠাকুরগাঁও'
                        )}
                        maxLength={240}
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm"
                      />
                    </div>
                  </div>

                  {/* Sanctioned Posts & Official Status Flags */}
                  <div className="grid grid-cols-3 gap-2.5">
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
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
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="flex items-center gap-2 rounded-xl bg-white border border-[#CED0D4] px-3 py-2.5 text-xs font-semibold text-[#050505] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={academicForm.isActiveStatus}
                        onChange={(e) =>
                          setAcademicForm((p) => ({ ...p, isActiveStatus: e.target.checked }))
                        }
                        className="w-4 h-4 accent-[#1877F2]"
                      />
                      <span>{tx(language, 'Active', 'সক্রিয়')}</span>
                    </label>
                    <label className="flex items-center gap-2 rounded-xl bg-white border border-[#CED0D4] px-3 py-2.5 text-xs font-semibold text-[#050505] cursor-pointer">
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
                    <label className="flex items-center gap-2 rounded-xl bg-white border border-[#CED0D4] px-3 py-2.5 text-xs font-semibold text-[#050505] cursor-pointer">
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Default Monthly Tuition Fee (৳)', 'ডিফল্ট মাসিক বেতন (৳)')}
                      </label>
                      <input
                        type="number"
                        value={academicForm.defaultMonthlyFee}
                        onChange={(e) =>
                          setAcademicForm((p) => ({
                            ...p,
                            defaultMonthlyFee: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Default Exam Fee (৳)', 'ডিফল্ট পরীক্ষার ফি (৳)')}
                      </label>
                      <input
                        type="number"
                        value={academicForm.defaultExamFee}
                        onChange={(e) =>
                          setAcademicForm((p) => ({
                            ...p,
                            defaultExamFee: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={savingSection === 'academic'}
                    onClick={async () => {
                      setSavingSection('academic');
                      try {
                        setLanguage(academicForm.language);
                        await saveSettings(academicForm);
                      } finally {
                        setSavingSection(null);
                      }
                    }}
                    className="w-full min-h-[42px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    {savingSection === 'academic'
                      ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                      : tx(
                          language,
                          'Save Official School Profile & Settings',
                          'বিদ্যালয়ের প্রোফাইল ও সেটিংস সংরক্ষণ করুন'
                        )}
                  </button>

                  {/* Education Year Default Fee Configuration (Class -> Fee Type -> Exam -> Amount) */}
                  <FeeStructureEditor educationYear={academicForm.academicSession} />
                  </div>
                </div>
              )}
            </div>

            {/* Row: Class Teacher Assignment */}
            <div>
              <button
                type="button"
                aria-expanded={openAccordion === 'class_teachers'}
                onClick={() => toggleAccordion('class_teachers')}
                className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-sm font-bold text-[#050505] leading-snug">
                      {tx(language, 'Class Teacher Assignment', 'শ্রেণি শিক্ষক নির্ধারণ')}
                    </span>
                    <span className="block text-xs text-[#65676B] truncate">
                      {tx(
                        language,
                        'Assign class teachers for marksheets & attendance alerts',
                        'নম্বরপত্র ও উপস্থিতি সতর্কতার জন্য শ্রেণি শিক্ষক নির্ধারণ'
                      )}
                    </span>
                  </div>
                </div>
                <ChevronRight
                  className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                    openAccordion === 'class_teachers' ? 'rotate-90 text-[#1877F2]' : ''
                  }`}
                />
              </button>

              {openAccordion === 'class_teachers' && (
                <div className="px-4 pb-4 pt-3 border-t border-gray-100 bg-[#F7F8FA] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {CLASS_LIST.map((clsName) => {
                      const currentAssign = classTeachersDraft[clsName];
                      const selectedKey = currentAssign
                        ? classTeacherCandidates.find(
                            (c) =>
                              (currentAssign.staffId && c.staffId === currentAssign.staffId) ||
                              (currentAssign.userId && c.userId === currentAssign.userId) ||
                              (currentAssign.phone && c.phone === currentAssign.phone)
                          )?.key || ''
                        : '';
                      const selectedCand = classTeacherCandidates.find((c) => c.key === selectedKey);

                      return (
                        <div
                          key={clsName}
                          className="bg-white rounded-xl p-3 border border-[#E4E6EB] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-[#0B3B8C] bg-[#E7F3FF] px-2.5 py-0.5 rounded-lg">
                              {tx(language, 'Class', 'শ্রেণি')} {localizeClassName(clsName, language)}
                            </span>
                            {selectedCand ? (
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  selectedCand.hasSignature
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                                }`}
                              >
                                {selectedCand.hasSignature
                                  ? tx(language, 'Signature Ready', 'স্বাক্ষর যুক্ত আছে')
                                  : tx(language, 'No Signature Yet', 'স্বাক্ষর নেই')}
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold text-[#65676B]">
                                {tx(language, 'Unassigned', 'নির্ধারিত নয়')}
                              </span>
                            )}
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
                                  };
                                }
                                return next;
                              });
                            }}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#F0F2F5] text-xs font-semibold text-[#050505]"
                          >
                            <option value="">
                              {tx(language, '-- Select Class Teacher --', '-- শ্রেণি শিক্ষক নির্বাচন করুন --')}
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
                              {tx(language, 'Assigned:', 'দায়িত্বপ্রাপ্ত:')}{' '}
                              <span className="font-semibold text-[#050505]">
                                {language === 'bn'
                                  ? currentAssign.nameBn || currentAssign.name
                                  : currentAssign.name}
                              </span>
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
                    className="w-full min-h-[42px] rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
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
            </div>

            {/* Row: Exam & Mark System Settings */}
            <div>
              <button
                type="button"
                aria-expanded={openAccordion === 'mark_system'}
                onClick={() => toggleAccordion('mark_system')}
                className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                    <Sliders className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-sm font-bold text-[#050505] leading-snug">
                      {tx(language, 'Exam & Mark System Settings', 'পরীক্ষা ও নম্বর পদ্ধতি সেটিংস')}
                    </span>
                    <span className="block text-xs text-[#65676B] truncate">
                      {tx(
                        language,
                        'Configure full marks, pass marks & grading scale',
                        'পূর্ণমান, পাশ নম্বর ও গ্রেডিং নিয়ম নির্ধারণ'
                      )}
                    </span>
                  </div>
                </div>
                <ChevronRight
                  className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                    openAccordion === 'mark_system' ? 'rotate-90 text-[#1877F2]' : ''
                  }`}
                />
              </button>

              {openAccordion === 'mark_system' && (
                <div className="px-4 pb-4 pt-3 border-t border-gray-100 bg-[#F7F8FA]">
                  <MarkSystemEditor compact />
                </div>
              )}
            </div>

            {/* Row: Google Drive Backup & Sync */}
            <div>
              <button
                type="button"
                aria-expanded={openAccordion === 'backup'}
                onClick={() => toggleAccordion('backup')}
                className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-[#F7F8FA] transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <DatabaseBackup className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-sm font-bold text-[#050505] leading-snug">
                      {tx(language, 'Google Drive Backup & Sync', 'গুগল ড্রাইভ ব্যাকআপ ও সিঙ্ক')}
                    </span>
                    <span className="block text-xs text-[#65676B] truncate">
                      {cloudSyncStatus === 'synced'
                        ? tx(
                            language,
                            `Drive Synced ✓${cloudLastSyncAt ? ` (${formatSyncTimestampDMYHM(cloudLastSyncAt, 'en')})` : ''}`,
                            `ড্রাইভ সিঙ্ক সম্পন্ন ✓${cloudLastSyncAt ? ` (${formatSyncTimestampDMYHM(cloudLastSyncAt, 'bn')})` : ''}`
                          )
                        : cloudSyncStatus === 'syncing'
                          ? tx(language, 'Syncing to Google Drive...', 'গুগল ড্রাইভে সিঙ্ক হচ্ছে...')
                          : cloudSyncStatus === 'offline'
                            ? tx(
                                language,
                                'Offline - Will Sync Automatically',
                                'অফলাইন - ইন্টারনেট এলে স্বয়ংক্রিয়ভাবে সিঙ্ক হবে'
                              )
                            : cloudSyncStatus === 'error'
                              ? tx(language, 'Sync Error — Click to review', 'সিঙ্ক ত্রুটি — যাচাই করুন')
                              : tx(
                                  language,
                                  'Auto-backup, cloud restore & JSON export',
                                  'অটো-ব্যাকআপ, ক্লাউড পুনরুদ্ধার ও ডাটা সিঙ্ক'
                                )}
                    </span>
                  </div>
                </div>
                <ChevronRight
                  className={`w-5 h-5 text-[#65676B] shrink-0 transition-transform duration-200 ${
                    openAccordion === 'backup' ? 'rotate-90 text-[#1877F2]' : ''
                  }`}
                />
              </button>

              {openAccordion === 'backup' && (
                <div className="px-4 pb-4 pt-3 border-t border-gray-100 bg-[#F7F8FA] space-y-3.5">
                  {/* Live Sync Status Card */}
                  <div className="rounded-xl bg-white border border-[#E4E6EB] p-3.5 space-y-3">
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
                        <span className="text-xs font-bold text-[#050505]">
                          {tx(language, 'Google Drive Auto-Sync Status', 'গুগল ড্রাইভ অটো-সিঙ্ক স্ট্যাটাস')}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                          cloudSyncStatus === 'synced'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : cloudSyncStatus === 'syncing'
                              ? 'bg-blue-50 text-[#1877F2] border border-blue-200'
                              : cloudSyncStatus === 'offline'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : cloudSyncStatus === 'error'
                                  ? 'bg-rose-50 text-[#E41E3F] border border-rose-200'
                                  : 'bg-[#F0F2F5] text-[#65676B]'
                        }`}
                      >
                        {cloudSyncStatus === 'synced'
                          ? tx(
                              language,
                              `Drive Synced ✓${cloudLastSyncAt ? ` (${formatSyncTimestampDMYHM(cloudLastSyncAt, 'en')})` : ''}`,
                              `ড্রাইভ সিঙ্ক ✓${cloudLastSyncAt ? ` (${formatSyncTimestampDMYHM(cloudLastSyncAt, 'bn')})` : ''}`
                            )
                          : cloudSyncStatus === 'syncing'
                            ? tx(language, 'Syncing...', 'সিঙ্ক হচ্ছে...')
                            : cloudSyncStatus === 'offline'
                              ? tx(
                                  language,
                                  'Offline - Will Sync Automatically',
                                  'অফলাইন - স্বয়ংক্রিয়ভাবে সিঙ্ক হবে'
                                )
                              : cloudSyncStatus === 'error'
                                ? tx(language, 'Sync Error', 'সিঙ্ক ত্রুটি')
                                : tx(language, 'Not Configured', 'সেটআপ করা হয়নি')}
                      </span>
                    </div>

                    {cloudLastSyncAt && (
                      <p className="text-xs text-[#65676B]">
                        {tx(language, 'Last Cloud Backup:', 'সর্বশেষ ক্লাউড ব্যাকআপ:')}{' '}
                        <span className="font-mono-num font-bold text-[#050505]">
                          {formatSyncTimestampDMYHM(cloudLastSyncAt, language)}
                        </span>
                      </p>
                    )}

                    {cloudSyncError && (
                      <p className="text-xs font-semibold text-[#E41E3F] bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                        {cloudSyncError}
                      </p>
                    )}

                    {/* Google Drive Backup Web App URL Input */}
                    <div>
                      <label className="block text-xs font-bold text-[#050505] mb-1">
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
                        placeholder="https://script.google.com/macros/s/.../exec"
                        className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-xs font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      />
                      <p className="text-[11px] text-[#65676B] mt-1 leading-snug">
                        {tx(
                          language,
                          'Automatically backs up every record, photo, document, and signature in the background (1.5s after any change) and auto-restores on a fresh install.',
                          'প্রতিটি তথ্য, ছবি, ডকুমেন্ট ও স্বাক্ষর পরিবর্তনের সাথে সাথেই স্বয়ংক্রিয়ভাবে গুগল ড্রাইভে ব্যাকআপ হবে এবং নতুন ফোনে ইনস্টল করলেই অটো-রিস্টোর হবে।'
                        )}
                      </p>
                    </div>

                    {/* Save & Test Sync + Backup Now Buttons */}
                    <div className="flex flex-wrap gap-2">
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
                        className="flex-1 min-w-[160px] min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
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
                          className="min-h-[42px] px-4 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] disabled:opacity-60 text-[#1877F2] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`}
                          />
                          {tx(language, 'Backup Now', 'এখনই ব্যাকআপ করুন')}
                        </button>
                      )}
                    </div>

                    {/* One-Click Cloud Restore from Google Drive */}
                    <div className="pt-2 border-t border-[#E4E6EB]">
                      <button
                        type="button"
                        disabled={
                          restoringGdrive ||
                          !isValidGoogleDriveWebhookUrl(gdriveUrlInput || settings.googleDriveBackupUrl || '')
                        }
                        onClick={() => setConfirmGdriveRestoreOpen(true)}
                        className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-colors"
                      >
                        <Cloud className="w-4 h-4 shrink-0" />
                        {restoringGdrive
                          ? tx(
                              language,
                              'Restoring Full Database from Google Drive...',
                              'গুগল ড্রাইভ থেকে সম্পূর্ণ ডাটা ফিরিয়ে আনা হচ্ছে...'
                            )
                          : 'Restore from Google Drive (গুগল ড্রাইভ থেকে ডাটা ফিরিয়ে আনুন)'}
                      </button>
                    </div>

                    {/* Collapsible Google Apps Script Helper */}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setShowAppsScriptCode((p) => !p)}
                        className="text-[11px] font-bold text-[#1877F2] hover:underline"
                      >
                        {showAppsScriptCode
                          ? tx(language, '▲ Hide Google Apps Script Setup Code', '▲ গুগল অ্যাপস স্ক্রিপ্ট কোড লুকান')
                          : tx(
                              language,
                              '▼ Need a Backup URL? View Google Apps Script Setup Code',
                              '▼ ব্যাকআপ URL তৈরি করবেন কীভাবে? অ্যাপস স্ক্রিপ্ট কোড দেখুন'
                            )}
                      </button>
                      {showAppsScriptCode && (
                        <div className="mt-2 rounded-xl bg-[#0F172A] text-slate-100 p-3 space-y-2">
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
                              {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              {copiedScript ? tx(language, 'Copied', 'কপি হয়েছে') : tx(language, 'Copy Code', 'কোড কপি')}
                            </button>
                          </div>
                          <pre className="text-[10px] leading-relaxed overflow-x-auto font-mono text-emerald-300 whitespace-pre">
                            {GOOGLE_APPS_SCRIPT_TEMPLATE}
                          </pre>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Manual Local JSON Backup / Restore */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownloadBackup}
                      className="min-h-[44px] px-4 rounded-xl bg-white border border-[#CED0D4] hover:bg-[#F0F2F5] text-[#050505] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Download className="w-4 h-4 text-[#1877F2]" />
                      {tx(language, 'Export JSON Backup', 'ব্যাকআপ ফাইল ডাউনলোড')}
                    </button>
                    <label className="min-h-[44px] px-4 rounded-xl bg-white border border-[#CED0D4] hover:bg-[#F0F2F5] text-[#050505] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors">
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
              )}
            </div>
                  </div>
                </div>
              )}
          </div>
        </div>
      )}

      {/* Full-Width Logout Button at the Very Bottom */}
      {authUser && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            className="w-full min-h-[52px] px-4 py-3 rounded-xl bg-red-50 hover:bg-red-100/80 active:scale-[0.99] text-red-600 border border-red-100 font-semibold text-[14px] flex items-center justify-center gap-2 transition-all shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
          >
            <LogOut className="w-5 h-5 shrink-0" />
            <span>{t.logOut}</span>
          </button>
        </div>
      )}

      {/* Log Out Confirmation Modal */}
      <ConfirmModal
        open={logoutConfirmOpen}
        title={tx(language, 'Log Out', 'লগ আউট')}
        message={tx(
          language,
          'Are you sure you want to log out? Your saved school records will remain safely stored.',
          'আপনি কি নিশ্চিতভাবে লগ আউট করতে চান? আপনার সংরক্ষিত বিদ্যালয়ের তথ্য নিরাপদে সংরক্ষিত থাকবে।'
        )}
        confirmLabel={tx(language, 'Log Out', 'লগ আউট')}
        destructive={true}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={async () => {
          setLogoutConfirmOpen(false);
          await logout();
        }}
      />

      {/* Transfer Headteacher Leadership Confirmation Modal */}
      <ConfirmModal
        open={Boolean(transferConfirmUser)}
        title={tx(language, 'Transfer Headteacher Role?', 'প্রধান শিক্ষকের দায়িত্ব হস্তান্তর করবেন?')}
        message={tx(
          language,
          `Transfer the approved Headteacher role and all Headteacher permissions (fee collection, approvals, GPS & attendance time control) to "${transferConfirmUser?.fullName}" (${transferConfirmUser?.normalizedPhone || transferConfirmUser?.phoneNumber})? The previous Headteacher account will transition to an approved Teacher account.`,
          `"${transferConfirmUser?.fullNameBn || transferConfirmUser?.fullName}" (${fmtDigits(transferConfirmUser?.normalizedPhone || transferConfirmUser?.phoneNumber || '', language)})-এর কাছে অনুমোদিত প্রধান শিক্ষকের পদ ও সকল ক্ষমতা (ফি সংগ্রহ, অনুমোদন, জিপিএস ও উপস্থিতি সময় নিয়ন্ত্রণ) হস্তান্তর করবেন? পূর্বের প্রধান শিক্ষকের অ্যাকাউন্ট অনুমোদিত শিক্ষকের পদে রূপান্তরিত হবে।`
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

      {/* Reject & Permanently Delete User Account Confirmation Modal */}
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

      {/* Restore Backup Confirmation Modal */}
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

      {/* Restore from Google Drive Confirmation Modal */}
      <ConfirmModal
        open={confirmGdriveRestoreOpen}
        title={tx(
          language,
          'Restore from Google Drive?',
          'গুগল ড্রাইভ থেকে ডাটা ফিরিয়ে আনবেন?'
        )}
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
    </div>
  );
};
