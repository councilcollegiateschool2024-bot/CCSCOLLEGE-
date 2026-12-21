import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Banknote,
  Bell,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  FileBadge,
  FileSpreadsheet,
  GraduationCap,
  ImagePlus,
  KeyRound,
  Loader2,
  LogIn,
  MapPin,
  Megaphone,
  Menu as MenuIcon,
  Phone,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  UserCircle,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatSyncTimestampDMYHM,
  isValidGoogleDriveWebhookUrl,
  resolveEffectiveGdriveUrl,
} from './lib/googleDriveSync';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PdfPrintPreviewModal } from './components/PdfPrintPreviewModal';
import { restoreBodyScroll } from './lib/scrollRecovery';
import { ProfilePage } from './components/pages/ProfilePage';
import { AttendanceTab } from './components/tabs/AttendanceTab';
import { HomeTab } from './components/tabs/HomeTab';
import { MenuTab } from './components/tabs/MenuTab';
import { NotificationsTab } from './components/tabs/NotificationsTab';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { SchoolProvider, useSchool } from './context/SchoolContext';

const GlobalSearchModal = lazyWithRetry(() =>
  import('./components/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
const EntityProfileModal = lazyWithRetry(() =>
  import('./components/EntityProfileModal').then((m) => ({ default: m.EntityProfileModal }))
);
const AccountMatchReviewModal = lazyWithRetry(() =>
  import('./components/AccountMatchReviewModal').then((m) => ({ default: m.AccountMatchReviewModal }))
);
const MarksheetVerifyView = lazyWithRetry(() =>
  import('./components/MarksheetVerifyView').then((m) => ({ default: m.MarksheetVerifyView }))
);
const StandalonePrintDocView = lazyWithRetry(() =>
  import('./components/StandalonePrintDocView').then((m) => ({ default: m.StandalonePrintDocView }))
);
const AdmissionPage = lazyWithRetry(() =>
  import('./components/pages/AdmissionPage').then((m) => ({ default: m.AdmissionPage }))
);
const AdmitCardPage = lazyWithRetry(() =>
  import('./components/pages/AdmitCardPage').then((m) => ({ default: m.AdmitCardPage }))
);
const CertificatesPage = lazyWithRetry(() =>
  import('./components/pages/CertificatesPage').then((m) => ({ default: m.CertificatesPage }))
);
const EconomicAccountPage = lazyWithRetry(() =>
  import('./components/pages/EconomicAccountPage').then((m) => ({ default: m.EconomicAccountPage }))
);
const ExamRoutinePage = lazyWithRetry(() =>
  import('./components/pages/ExamRoutinePage').then((m) => ({ default: m.ExamRoutinePage }))
);
const LeavesPage = lazyWithRetry(() =>
  import('./components/pages/LeavesPage').then((m) => ({ default: m.LeavesPage }))
);
const QrScannerPage = lazyWithRetry(() =>
  import('./components/pages/QrScannerPage').then((m) => ({ default: m.QrScannerPage }))
);
const ResultsPage = lazyWithRetry(() =>
  import('./components/pages/ResultsPage').then((m) => ({ default: m.ResultsPage }))
);
const StaffPage = lazyWithRetry(() =>
  import('./components/pages/StaffPage').then((m) => ({ default: m.StaffPage }))
);
const StudentsPage = lazyWithRetry(() =>
  import('./components/pages/StudentsPage').then((m) => ({ default: m.StudentsPage }))
);
const NoticesTab = lazyWithRetry(() =>
  import('./components/tabs/NoticesTab').then((m) => ({ default: m.NoticesTab }))
);
import {
  checkForgotPasswordPhoneApi,
  resetForgotPasswordApi,
  sendForgotPasswordOtpApi,
  verifyForgotPasswordOtpApi,
} from './lib/authApi';
import { persistPasswordChangeLocally } from './lib/credentialPersistence';
import {
  canAccessShortcut,
  extractEducationYear,
  findDuplicateClassSessionRollStudent,
  formatDuplicateClassSessionRollError,
  getEducationYearOptions,
  getLocalizedSchoolName,
  getOfficialPrintableMeta,
  getRoleLabel,
  getUiText,
  hasNonEnglishNameChars,
  isImageFileCandidate,
  isValidBangladeshMobile,
  isValidEnglishName,
  optimizeProfilePhotoFile,
  parseSmartPhoneInput,
  PROFILE_PHOTO_HELPER_NOTE_BN,
  PROFILE_PHOTO_HELPER_NOTE_EN,
  toTitleCase,
} from './lib/utils';
import {
  isNotificationSeenByUser,
  isNotificationVisibleToUser,
} from './lib/notificationEngine';
import { extractMatchPairKeyFromRef } from './lib/accountMatchDetector';
import { fmtDigits, localizeClassName, tx } from './lib/i18n';
import {
  CLASS_LIST,
  COUNTRY_CODES,
  type SiblingAccountSummary,
  type SubPageId,
  type TabId,
  type TeacherClassSubjectAssignment,
} from './types';
import {
  buildMarksheetVerifyQueryFromSearch,
  type MarksheetVerifyQuery,
} from './lib/marksheetImage';
import {
  parsePrintDocRouteFromSearch,
  type ParsedPrintDocRoute,
} from './lib/printDocRoute';
import { OfficialSchoolProfileCard } from './components/OfficialSchoolProfileCard';
import { GovernmentLeaveListSection } from './components/GovernmentLeaveListSection';
import {
  AssignedClassSubjectsEditor,
  deriveClassesAndSubjects,
  sanitizeClassSubjectAssignments,
} from './components/AssignedClassSubjectsEditor';

const SUBPAGE_TITLES_EN: Record<SubPageId, string> = {
  profile: 'My Profile',
  notices: 'Notice Board',
  students: 'Students',
  staff: 'Teachers & Staff',
  admission: 'Admission',
  admit_card: 'Admit Card',
  exam_routine: 'Exam Routine',
  results: 'Results & MarkSheet',
  economic_account: 'Economic Account',
  qr_scanner: 'QR Scanner & ID',
  certificates: 'Certificates',
  leaves: 'Leave Management',
  govt_holidays: 'Government Holiday List',
};

const SUBPAGE_TITLES_BN: Record<SubPageId, string> = {
  profile: 'আমার প্রোফাইল',
  notices: 'নোটিশ বোর্ড',
  students: 'শিক্ষার্থী',
  staff: 'শিক্ষক ও কর্মচারী',
  admission: 'ভর্তি',
  admit_card: 'প্রবেশপত্র',
  exam_routine: 'পরীক্ষার রুটিন',
  results: 'ফলাফল ও মার্কশিট',
  economic_account: 'অর্থনৈতিক হিসাব',
  qr_scanner: 'QR স্ক্যানার ও আইডি',
  certificates: 'সনদপত্র',
  leaves: 'ছুটি ব্যবস্থাপনা',
  govt_holidays: 'সরকারি ছুটির তালিকা',
};

const PortalShell: React.FC = () => {
  const {
    authUser,
    authLoading,
    authSigningIn,
    needsInitialSetup,
    canInitialRestore,
    currentProfile,
    effectiveRole,
    rolePreview,
    setRolePreview,
    language,
    setLanguage,
    settings,
    markSystem,
    schoolLogoUrl,
    students,
    staff,
    notifications,
    admissions,
    leaves,
    toasts,
    dismissToast,
    activeEntityProfile,
    accountMatchPairs,
    activeAccountMatchPairKey,
    siblingAccounts,
    loginWithMobile,
    switchSiblingAccount,
    registerWithMobile,
    cloudSyncStatus,
    cloudLastSyncAt,
    cloudSyncError,
    autoRestoringFromDrive,
    syncNowToGoogleDrive,
    restoreFromGoogleDrive,
    homeSyncStatus,
    appUpdateStatus,
    syncLatestChanges,
    checkAndApplyAppUpdate,
  } = useSchool();

  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [activeSubPage, setActiveSubPage] = useState<SubPageId | null>(null);
  const [attendanceView, setAttendanceView] = useState<'qr' | 'report'>('qr');
  const [attendanceViewNonce, setAttendanceViewNonce] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [studentsInitialClass, setStudentsInitialClass] = useState<string | null>(null);
  const [studentsClassNonce, setStudentsClassNonce] = useState(0);
  const [openPasswordSettingsNonce, setOpenPasswordSettingsNonce] = useState(0);
  const [openPersonalInfoNonce, setOpenPersonalInfoNonce] = useState(0);
  const [menuSettingsOpen, setMenuSettingsOpen] = useState(false);
  const [showCloudRestoreBox, setShowCloudRestoreBox] = useState(false);
  const [cloudRestoreUrlInput, setCloudRestoreUrlInput] = useState<string>(
    () => resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl)
  );
  const [cloudRestoring, setCloudRestoring] = useState(false);

  // Mobile Number & Password Login / Create Account / Forgot Password state (signed-out screen)
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [phoneCode, setPhoneCode] = useState('+880');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [fullNameBn, setFullNameBn] = useState('');
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const [registerAccountType, setRegisterAccountType] = useState<'student' | 'teacher'>('student');
  const [registerStudentClass, setRegisterStudentClass] = useState<string>(CLASS_LIST[0]);
  const [registerStudentSession, setRegisterStudentSession] = useState<string>(
    () => extractEducationYear(settings.academicSession) || '2026'
  );
  const [registerStudentRoll, setRegisterStudentRoll] = useState('');
  const [registerClassSubjects, setRegisterClassSubjects] = useState<
    TeacherClassSubjectAssignment[]
  >([{ className: '', subjectName: '' }]);
  const [registerAvatarUrl, setRegisterAvatarUrl] = useState('');
  const [registerPhotoProcessing, setRegisterPhotoProcessing] = useState(false);
  const [registerPhotoError, setRegisterPhotoError] = useState('');

  const registerSessionOptions = useMemo(
    () => getEducationYearOptions(settings.academicSession),
    [settings.academicSession]
  );

  const registerDuplicateRollStudent = useMemo(() => {
    if (authMode !== 'register' || registerAccountType !== 'student') return null;
    if (!registerStudentRoll.trim()) return null;
    return findDuplicateClassSessionRollStudent(students, {
      className: registerStudentClass,
      session: registerStudentSession || settings.academicSession,
      rollNumber: registerStudentRoll,
      defaultSession: settings.academicSession,
    });
  }, [
    authMode,
    registerAccountType,
    registerStudentClass,
    registerStudentRoll,
    registerStudentSession,
    settings.academicSession,
    students,
  ]);
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [pendingSiblingChoices, setPendingSiblingChoices] = useState<
    SiblingAccountSummary[] | null
  >(null);
  const [siblingSwitcherOpen, setSiblingSwitcherOpen] = useState(false);

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [schoolLogoUrl]);

  // 3-Step SMS OTP Forgot Password state
  const [forgotStep, setForgotStep] = useState<1 | 2 | 3>(1);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotResetToken, setForgotResetToken] = useState('');
  const [forgotVerifiedPhone, setForgotVerifiedPhone] = useState('');
  const [forgotSenderId, setForgotSenderId] = useState('CCS&C');
  const [forgotResendTimer, setForgotResendTimer] = useState(0);
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');

  useEffect(() => {
    if (forgotResendTimer <= 0) return;
    const timer = window.setInterval(() => {
      setForgotResendTimer((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [forgotResendTimer]);

  // Immediately restore document.body vertical scrolling whenever any modal, popup, or drawer closes or route/view changes
  useEffect(() => {
    restoreBodyScroll();
    let hadDialog = Boolean(document.querySelector('[role="dialog"], [aria-modal="true"]'));
    const observer = new MutationObserver(() => {
      const hasDialog = Boolean(document.querySelector('[role="dialog"], [aria-modal="true"]'));
      if (hadDialog && !hasDialog) {
        restoreBodyScroll();
      } else if (
        !hasDialog &&
        (document.body.style.overflow === 'hidden' ||
          document.body.style.overflowY === 'hidden' ||
          document.documentElement.style.overflowY === 'hidden')
      ) {
        restoreBodyScroll();
      }
      hadDialog = hasDialog;
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
    return () => {
      observer.disconnect();
      restoreBodyScroll();
    };
  }, [activeTab, activeSubPage, menuSettingsOpen, searchOpen]);

  const openForgotPasswordFlow = () => {
    setAuthMode('forgot');
    setForgotStep(1);
    setForgotOtp('');
    setForgotResetToken('');
    setForgotVerifiedPhone('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setForgotResendTimer(0);
    setAuthError('');
    setAuthSuccess('');
  };

  const handleForgotStep1CheckAndSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    setForgotBusy(true);
    try {
      const check = await checkForgotPasswordPhoneApi({ phoneCode, phoneNumber });
      setForgotVerifiedPhone(check.normalizedPhone);
      setForgotSenderId(check.senderId || 'CCS&C');

      const sent = await sendForgotPasswordOtpApi({ phoneCode, phoneNumber });
      setForgotStep(2);
      setForgotResendTimer(sent.resendCooldownSeconds || 60);
      setAuthSuccess(sent.message);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to send OTP right now.', 'এই মুহূর্তে OTP পাঠানো যায়নি।')
      );
    } finally {
      setForgotBusy(false);
    }
  };

  const handleForgotResendOtp = async () => {
    if (forgotResendTimer > 0 || forgotBusy) return;
    setAuthError('');
    setAuthSuccess('');
    setForgotBusy(true);
    try {
      const sent = await sendForgotPasswordOtpApi({ phoneCode, phoneNumber });
      setForgotResendTimer(sent.resendCooldownSeconds || 60);
      setAuthSuccess(sent.message);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to resend OTP.', 'পুনরায় OTP পাঠানো যায়নি।')
      );
    } finally {
      setForgotBusy(false);
    }
  };

  const handleForgotStep2VerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    const digits = forgotOtp.replace(/\D/g, '').trim();
    if (digits.length !== 6) {
      setAuthError(
        tx(
          language,
          'Please enter the 6-digit numeric OTP sent to your mobile number.',
          'আপনার মোবাইলে পাঠানো ৬ সংখ্যার OTP লিখুন।'
        )
      );
      return;
    }
    setForgotBusy(true);
    try {
      const verified = await verifyForgotPasswordOtpApi({
        phoneCode,
        phoneNumber,
        otp: digits,
      });
      setForgotResetToken(verified.resetToken);
      setForgotStep(3);
      setAuthSuccess(verified.message);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : tx(language, 'Invalid or expired OTP.', 'ভুল অথবা মেয়াদোত্তীর্ণ OTP।')
      );
    } finally {
      setForgotBusy(false);
    }
  };

  const handleForgotStep3Reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    if (forgotNewPassword.length < 6) {
      setAuthError(
        tx(
          language,
          'New password must be at least 6 characters.',
          'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
        )
      );
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setAuthError(
        tx(
          language,
          'New password and confirmation do not match.',
          'নতুন পাসওয়ার্ড ও নিশ্চিত পাসওয়ার্ড মেলেনি।'
        )
      );
      return;
    }
    setForgotBusy(true);
    try {
      const result = await resetForgotPasswordApi({
        phoneCode,
        phoneNumber,
        resetToken: forgotResetToken,
        newPassword: forgotNewPassword,
        confirmNewPassword: forgotConfirmPassword,
      });
      await persistPasswordChangeLocally(result.normalizedPhone || forgotVerifiedPhone);
      setForgotOtp('');
      setForgotResetToken('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setPassword('');
      setForgotStep(1);
      setAuthMode('login');
      setAuthSuccess(result.message);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to reset password.', 'পাসওয়ার্ড পরিবর্তন করা যায়নি।')
      );
    } finally {
      setForgotBusy(false);
    }
  };

  const isAuthenticated = Boolean(authUser?.uid);
  useEffect(() => {
    if (!isAuthenticated) {
      setActiveTab('home');
      setActiveSubPage(null);
      setSearchOpen(false);
      setSiblingSwitcherOpen(false);
    } else {
      setPendingSiblingChoices(null);
    }
  }, [isAuthenticated]);

  const handleSmartPhoneChange = (rawVal: string) => {
    const parsed = parseSmartPhoneInput(rawVal, phoneCode);
    setPhoneCode(parsed.phoneCode);
    setPhoneNumber(parsed.phoneNumber);
  };

  const handleSmartPhonePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    const parsed = parseSmartPhoneInput(pasted, phoneCode);
    setPhoneCode(parsed.phoneCode);
    setPhoneNumber(parsed.phoneNumber);
  };

  const handleSelectSiblingLogin = async (sibling: SiblingAccountSummary) => {
    setAuthError('');
    setAuthSuccess('');
    try {
      await loginWithMobile({
        phoneCode,
        phoneNumber: phoneNumber.trim(),
        password: password.trim(),
        targetUid: sibling.uid,
      });
      setPendingSiblingChoices(null);
      setPassword('');
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to open sibling profile. Please try again.', 'প্রোফাইল খুলতে সমস্যা হয়েছে। আবার চেষ্টা করুন।')
      );
    }
  };

  const handleRegisterPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRegisterPhotoError('');
    setAuthError('');
    if (!isImageFileCandidate(file)) {
      setRegisterPhotoError(
        tx(
          language,
          'Photo rejected: Unsupported file format. Only JPG, PNG, or WEBP images (300x300 px, max 100 KB) are allowed.',
          'ছবি গৃহীত হয়নি: ফরম্যাট সমর্থিত নয়। শুধুমাত্র JPG, PNG বা WEBP ছবি (৩০০×৩০০ পিক্সেল, সর্বোচ্চ ১০০ KB) গ্রহণযোগ্য।'
        )
      );
      return;
    }
    setRegisterPhotoProcessing(true);
    try {
      const optimized = await optimizeProfilePhotoFile(file);
      setRegisterAvatarUrl(optimized);
    } catch (err) {
      setRegisterPhotoError(
        err instanceof Error
          ? err.message
          : tx(
              language,
              'Photo rejected: File size exceeds 100 KB limit or image is unreadable. Please choose a smaller JPG/PNG photo.',
              'ছবি গৃহীত হয়নি: ছবির সাইজ ১০০ KB-এর বেশি অথবা ছবিটি পড়া যায়নি। অনুগ্রহ করে ছোট JPG/PNG ছবি দিন।'
            )
      );
    } finally {
      setRegisterPhotoProcessing(false);
    }
  };

  const handleMobileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');

    if (authMode === 'login') {
      try {
        const res = await loginWithMobile({
          phoneCode,
          phoneNumber: phoneNumber.trim(),
          password: password.trim(),
        });
        if (res.requiresSiblingSelection && Array.isArray(res.siblings) && res.siblings.length > 1) {
          setPendingSiblingChoices(res.siblings);
          return;
        }
        setPendingSiblingChoices(null);
        setPassword('');
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : tx(language, 'Unable to log in. Please try again.', 'লগইন করা যায়নি। আবার চেষ্টা করুন।')
        );
      }
      return;
    }

    if (!isValidEnglishName(fullName)) {
      setAuthError(
        tx(
          language,
          'Full Name must be written in English letters only (A-Z, spaces, dots, or hyphens).',
          'পূর্ণ নাম শুধুমাত্র ইংরেজি অক্ষরে (A-Z) লিখতে হবে।'
        )
      );
      return;
    }
    if (!isValidBangladeshMobile(phoneCode, phoneNumber)) {
      setAuthError(
        tx(
          language,
          'Please enter a valid 11-digit Bangladeshi mobile number.',
          'অনুগ্রহ করে একটি সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন।'
        )
      );
      return;
    }
    const cleanPwd = password.trim();
    const effectivePwd = cleanPwd || ['123', '456'].join('');
    if (cleanPwd && cleanPwd.length < 6) {
      setAuthError(tx(language, 'Password must be at least 6 characters.', 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'));
      return;
    }
    if (cleanPwd && cleanPwd !== confirmPassword.trim()) {
      setAuthError(tx(language, 'Passwords do not match.', 'পাসওয়ার্ড মেলেনি।'));
      return;
    }
    if (registerAccountType === 'student' && registerDuplicateRollStudent) {
      setAuthError(
        formatDuplicateClassSessionRollError(
          registerStudentRoll.trim(),
          registerStudentClass,
          extractEducationYear(registerStudentSession || settings.academicSession),
          language
        )
      );
      return;
    }
    try {
      const isTeachingRegisterRole = registerAccountType === 'teacher';
      const cleanedClassSubjects = isTeachingRegisterRole
        ? sanitizeClassSubjectAssignments(registerClassSubjects)
        : [];
      const derivedTeaching = deriveClassesAndSubjects(cleanedClassSubjects);
      const cleanFullNameBn = fullNameBn.trim();
      const cleanRegRoll = registerStudentRoll.trim();
      const cleanRegSession = extractEducationYear(registerStudentSession || settings.academicSession);
      const result = await registerWithMobile({
        fullName: toTitleCase(fullName),
        ...(cleanFullNameBn ? { fullNameBn: cleanFullNameBn } : {}),
        phoneCode,
        phoneNumber,
        password: effectivePwd,
        role: registerAccountType,
        ...(registerAccountType === 'student'
          ? {
              studentClass: registerStudentClass,
              session: cleanRegSession,
              ...(cleanRegRoll ? { studentRoll: cleanRegRoll } : {}),
            }
          : {}),
        ...(registerAvatarUrl ? { avatarUrl: registerAvatarUrl } : {}),
        ...(isTeachingRegisterRole && cleanedClassSubjects.length > 0
          ? {
              assignedClassSubjects: cleanedClassSubjects,
              assignedClasses: derivedTeaching.assignedClasses,
              subjects: derivedTeaching.subjects,
            }
          : {}),
      });
      setPassword('');
      setConfirmPassword('');
      setFullName('');
      setFullNameBn('');
      setRegisterStudentRoll('');
      setRegisterAvatarUrl('');
      setRegisterPhotoError('');
      setRegisterClassSubjects([{ className: '', subjectName: '' }]);
      if (result.pendingApproval) {
        setAuthSuccess(result.message);
        setAuthMode('login');
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to register. Please try again.', 'নিবন্ধন করা যায়নি। আবার চেষ্টা করুন।')
      );
    }
  };

  const t = getUiText(language);
  const localizedSchoolTitle = getLocalizedSchoolName(settings);

  const canSeeFees = canAccessShortcut(effectiveRole, 'economic_account');

  const isAdminOrHeadteacher = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const isLeadership =
    effectiveRole === 'headteacher' ||
    effectiveRole === 'admin' ||
    effectiveRole === 'assistant_headteacher';

  const activeMatchPairKeys = useMemo(
    () => new Set(accountMatchPairs.map((p) => p.pairKey)),
    [accountMatchPairs]
  );

  const unreadCount = useMemo(() => {
    if (!authUser?.uid || !currentProfile) return 0;
    return notifications.filter((n) => {
      const pk = extractMatchPairKeyFromRef(n.referenceId || n.relatedEntityId);
      if (pk && !activeMatchPairKeys.has(pk)) return false;
      if (isNotificationSeenByUser(n, authUser.uid)) return false;
      return isNotificationVisibleToUser(n, {
        userId: authUser.uid,
        role: effectiveRole,
        normalizedPhone: currentProfile.normalizedPhone,
        canSeeFees,
        isLeadership,
        currentProfile,
        settings,
        staff,
      });
    }).length;
  }, [
    activeMatchPairKeys,
    authUser?.uid,
    canSeeFees,
    currentProfile,
    effectiveRole,
    isLeadership,
    notifications,
    settings,
    staff,
  ]);

  const pendingAdmissionsCount = admissions.filter((a) => a.status === 'pending').length;
  const pendingLeavesCount = leaves.filter((l) => l.status === 'pending').length;

  useEffect(() => {
    if (
      activeSubPage &&
      activeSubPage !== 'profile' &&
      !canAccessShortcut(effectiveRole, activeSubPage)
    ) {
      setActiveSubPage(null);
    }
  }, [activeSubPage, effectiveRole]);

  const handleSelectTab = (tab: TabId) => {
    setActiveSubPage(null);
    if (tab === 'qr_scanner' || tab === 'attendance') {
      if (effectiveRole === 'student') {
        setAttendanceView('report');
      } else {
        setAttendanceView('qr');
      }
      setAttendanceViewNonce((n) => n + 1);
      setActiveTab('attendance');
    } else {
      setActiveTab(tab);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (tab === 'home') {
      void syncLatestChanges({ source: 'home' });
    }
  };

  const handleOpenSubPage = (page: SubPageId) => {
    if (page === 'profile') {
      setActiveSubPage(null);
      setActiveTab('profile');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!canAccessShortcut(effectiveRole, page)) {
      return;
    }
    if (page === 'qr_scanner') {
      setActiveSubPage(null);
      setAttendanceView('qr');
      setAttendanceViewNonce((n) => n + 1);
      setActiveTab('attendance');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setActiveSubPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleConsumeSettingsJump = useCallback(() => {
    setOpenPasswordSettingsNonce(0);
    setOpenPersonalInfoNonce(0);
  }, []);

  const handleCloseGlobalSearch = useCallback(() => {
    setSearchOpen(false);
  }, []);

  // Loading state
  if (authLoading) {
    return (
      <div className="min-h-screen w-full bg-[#F0F2F5] overflow-x-clip flex flex-col items-center justify-center p-6 pb-28 pt-[max(env(safe-area-inset-top),1.5rem)] gap-4">
        <div className="w-20 h-20 rounded-full bg-white p-1.5 shadow-md border-2 border-[#D4A017] overflow-hidden flex items-center justify-center">
          {schoolLogoUrl && !logoLoadFailed ? (
            <img
              src={schoolLogoUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setLogoLoadFailed(true)}
              className="w-full h-full rounded-full object-contain"
            />
          ) : (
            <div className="w-full h-full rounded-full bg-[#0B3B8C]/[0.06] px-1.5 flex items-center justify-center text-center overflow-hidden">
              <span className="text-[7.5px] leading-[1.15] font-extrabold text-[#0B3B8C] tracking-tight break-words">
                {localizedSchoolTitle}
              </span>
            </div>
          )}
        </div>
        <p className="text-sm font-semibold text-[#65676B]">
          {tx(
            language,
            'Loading Council Collegiate School and College...',
            'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ লোড হচ্ছে...'
          )}
        </p>
      </div>
    );
  }

  // Signed-out Mobile Number & Password Login / Register Screen
  if (!authUser) {
    return (
      <div className="min-h-screen w-full bg-[#F0F2F5] overflow-x-clip flex flex-col items-center justify-start sm:justify-center px-4 pb-28 pt-[max(env(safe-area-inset-top),1.5rem)] gap-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm p-5 sm:p-7 space-y-5">
          {/* Top-right Strict Language Switcher (EN / বাংলা) */}
          <div className="flex justify-end -mb-2">
            <div
              className="inline-flex rounded-lg bg-[#F0F2F5] p-0.5 border border-[#E4E6EB]"
              role="group"
              aria-label={tx(language, 'Language Switcher', 'ভাষা পরিবর্তন')}
            >
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                  language === 'en'
                    ? 'bg-[#1877F2] text-white'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLanguage('bn')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                  language === 'bn'
                    ? 'bg-[#1877F2] text-white'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                বাংলা
              </button>
            </div>
          </div>

          {/* Official School Crest & Title */}
          <div className="text-center space-y-2.5">
            <div className="w-24 h-24 rounded-full bg-white p-1.5 mx-auto border-2 border-[#D4A017] shadow-sm overflow-hidden flex items-center justify-center">
              {schoolLogoUrl && !logoLoadFailed ? (
                <img
                  src={schoolLogoUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setLogoLoadFailed(true)}
                  className="w-full h-full rounded-full object-contain"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#0B3B8C]/[0.06] px-2 flex items-center justify-center text-center overflow-hidden">
                  <span className="text-[8.5px] leading-[1.18] font-extrabold text-[#0B3B8C] tracking-tight break-words">
                    {localizedSchoolTitle}
                  </span>
                </div>
              )}
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-[#050505] leading-snug">
                {localizedSchoolTitle}
              </h1>
              <p className="text-xs font-medium text-[#1877F2] mt-1 leading-snug">
                {getOfficialPrintableMeta(settings).locationLine}
              </p>
              <p className="text-[11px] font-medium text-[#475569] font-mono-num mt-0.5 leading-snug">
                {getOfficialPrintableMeta(settings).codesLine}
              </p>
            </div>
          </div>

          {/* Log In / Create Account Mode Switch (hidden during Forgot Password or Sibling Selection) */}
          {pendingSiblingChoices && pendingSiblingChoices.length > 1 ? (
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E4E6EB]">
              <button
                type="button"
                onClick={() => {
                  setPendingSiblingChoices(null);
                  setAuthError('');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1877F2] hover:underline"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {tx(language, 'Back to Log In', 'লগইনে ফিরুন')}
              </button>
              <span className="text-xs font-bold text-[#050505]">
                {tx(language, 'Select Sibling Profile', 'ভাই-বোনের প্রোফাইল নির্বাচন')}
              </span>
            </div>
          ) : authMode !== 'forgot' ? (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F0F2F5]">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setPendingSiblingChoices(null);
                  setAuthError('');
                }}
                className={`min-h-[38px] rounded-lg text-sm font-bold transition-all ${
                  authMode === 'login'
                    ? 'bg-white text-[#1877F2] shadow-xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                {tx(language, 'Log In', 'লগইন')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setPendingSiblingChoices(null);
                  setAuthError('');
                  setAuthSuccess('');
                }}
                className={`min-h-[38px] rounded-lg text-sm font-bold transition-all ${
                  authMode === 'register'
                    ? 'bg-white text-[#1877F2] shadow-xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                {tx(language, 'Create Account', 'অ্যাকাউন্ট তৈরি')}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#E4E6EB]">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                  setAuthSuccess('');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1877F2] hover:underline"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {tx(language, 'Back to Log In', 'লগইনে ফিরুন')}
              </button>
              <span className="text-xs font-bold text-[#050505]">
                {language === 'bn'
                  ? `পাসওয়ার্ড পুনরুদ্ধার · ধাপ ${fmtDigits(forgotStep, 'bn')}/৩`
                  : `Forgot Password · Step ${forgotStep} of 3`}
              </span>
            </div>
          )}

          {autoRestoringFromDrive && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 text-[#1877F2] px-3.5 py-2.5 text-xs font-bold flex items-center gap-2">
              <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
              <span>
                {tx(
                  language,
                  'Restoring school database automatically from Google Drive...',
                  'গুগল ড্রাইভ থেকে বিদ্যালয়ের সম্পূর্ণ ডাটা স্বয়ংক্রিয়ভাবে পুনরুদ্ধার হচ্ছে...'
                )}
              </span>
            </div>
          )}

          {authSuccess && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{authSuccess}</span>
            </div>
          )}

          {authError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 text-[#E41E3F] px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {/* Multi-Profile Chooser Screen (when 2+ accounts—siblings or Teacher + Student—share the same mobile number) */}
          {pendingSiblingChoices && pendingSiblingChoices.length > 1 ? (
            (() => {
              const hasNonStudentProfile = pendingSiblingChoices.some(
                (p) => p.role && p.role !== 'student'
              );
              const getProfileRoleLabel = (sib: SiblingAccountSummary) => {
                if (sib.role === 'headteacher') return tx(language, 'Headteacher', 'প্রধান শিক্ষক');
                if (sib.role === 'assistant_headteacher') {
                  return tx(language, 'Asst. Headteacher', 'সহকারী প্রধান শিক্ষক');
                }
                if (sib.role === 'admin') return tx(language, 'Admin', 'অ্যাডমিন');
                if (sib.role === 'accountant') return tx(language, 'Accountant', 'হিসাবরক্ষক');
                if (sib.role === 'staff') return tx(language, 'Staff', 'কর্মচারী');
                if (sib.role === 'teacher') return tx(language, 'Teacher', 'শিক্ষক');
                return tx(language, 'Student', 'শিক্ষার্থী');
              };
              const getProfileDetailsLine = (sib: SiblingAccountSummary) => {
                if (sib.role && sib.role !== 'student') {
                  return sib.designation || getProfileRoleLabel(sib);
                }
                const parts: string[] = [];
                if (sib.className) {
                  parts.push(tx(language, `Class ${sib.className}`, `শ্রেণি: ${sib.className}`));
                }
                if (sib.rollNumber) {
                  parts.push(
                    tx(language, `Roll ${sib.rollNumber}`, `রোল ${fmtDigits(sib.rollNumber, 'bn')}`)
                  );
                }
                return parts.length > 0 ? parts.join(' · ') : tx(language, 'Student Profile', 'শিক্ষার্থী প্রোফাইল');
              };
              return (
                <div className="space-y-3.5">
                  <div className="rounded-xl bg-blue-50/80 border border-blue-200 px-3.5 py-2.5">
                    <p className="text-xs font-extrabold text-[#0B3B8C]">
                      {tx(
                        language,
                        'Select Profile — Choose Sibling / Account',
                        'প্রোফাইল নির্বাচন করুন (ভাই-বোন / অ্যাকাউন্ট)'
                      )}
                    </p>
                    <p className="text-[11px] text-[#475569] mt-0.5 leading-snug">
                      {hasNonStudentProfile
                        ? language === 'bn'
                          ? `এই মোবাইল নম্বরে ${fmtDigits(pendingSiblingChoices.length, 'bn')}টি আলাদা প্রোফাইল যুক্ত আছে। যে প্রোফাইলে প্রবেশ করতে চান তাতে ট্যাপ করুন।`
                          : `${pendingSiblingChoices.length} separate accounts are linked to this mobile number. Tap a profile to open its dedicated dashboard.`
                        : language === 'bn'
                          ? `এই মোবাইল নম্বরে ${fmtDigits(pendingSiblingChoices.length, 'bn')} জন ভাই-বোনের অ্যাকাউন্ট রয়েছে। যার ড্যাশবোর্ডে প্রবেশ করতে চান তার নামে ট্যাপ করুন।`
                          : `${pendingSiblingChoices.length} sibling student profiles are linked to this mobile number. Tap a student to open their separate dashboard.`}
                    </p>
                  </div>

                  <div className="space-y-2">
                    {pendingSiblingChoices.map((sib, idx) => {
                      const isNonStudent = Boolean(sib.role && sib.role !== 'student');
                      return (
                        <button
                          key={sib.uid}
                          type="button"
                          disabled={authSigningIn}
                          onClick={() => void handleSelectSiblingLogin(sib)}
                          className="w-full p-3 rounded-xl bg-[#F8FAFC] hover:bg-[#E7F3FF] border border-[#E4E6EB] hover:border-[#1877F2] flex items-center justify-between gap-3 text-left transition-all disabled:opacity-60"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-6 h-6 rounded-full bg-[#1877F2] text-white text-xs font-extrabold font-mono-num flex items-center justify-center shrink-0">
                              {fmtDigits(idx + 1, language)}
                            </span>
                            {sib.avatarUrl ? (
                              <img
                                src={sib.avatarUrl}
                                alt={sib.fullName}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-full object-cover border border-[#CBD5E1] shrink-0"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-full bg-[#1877F2]/15 text-[#1877F2] flex items-center justify-center text-sm font-extrabold shrink-0">
                                {sib.fullName.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-sm font-bold text-[#050505] truncate">
                                  {sib.fullName}
                                </p>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${
                                    isNonStudent
                                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                      : 'bg-blue-100 text-[#0B3B8C] border border-blue-200'
                                  }`}
                                >
                                  {getProfileRoleLabel(sib)}
                                </span>
                              </div>
                              {sib.fullNameBn && (
                                <p className="text-xs font-medium text-[#475569] truncate">
                                  {sib.fullNameBn}
                                </p>
                              )}
                              <p className="text-xs font-semibold text-[#1877F2] mt-0.5 truncate">
                                {getProfileDetailsLine(sib)}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#65676B] shrink-0" />
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={authSigningIn}
                    onClick={() => {
                      setPendingSiblingChoices(null);
                      setAuthError('');
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    {tx(language, 'Back to Log In', 'লগইন স্ক্রিনে ফিরে যান')}
                  </button>
                </div>
              );
            })()
          ) : authMode === 'forgot' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1.5 text-[11px] font-bold text-center">
                {[
                  { num: 1, label: tx(language, '1. Mobile', '১. মোবাইল') },
                  { num: 2, label: tx(language, '2. 6-Digit OTP', '২. ৬ সংখ্যার OTP') },
                  { num: 3, label: tx(language, '3. New Password', '৩. নতুন পাসওয়ার্ড') },
                ].map((s) => (
                  <div
                    key={s.num}
                    className={`py-1.5 px-2 rounded-lg ${
                      forgotStep === s.num
                        ? 'bg-[#1877F2] text-white'
                        : forgotStep > s.num
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-[#F0F2F5] text-[#65676B]'
                    }`}
                  >
                    {s.label}
                  </div>
                ))}
              </div>

              {forgotStep === 1 && (
                <form onSubmit={(e) => void handleForgotStep1CheckAndSend(e)} className="space-y-3.5">
                  <div>
                    <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5" />
                      {tx(language, 'Registered Mobile Number', 'নিবন্ধিত মোবাইল নম্বর')}
                    </label>
                    <div className="mt-1 flex items-center gap-2">
                      <select
                        value={phoneCode}
                        onChange={(e) => setPhoneCode(e.target.value)}
                        aria-label={tx(language, 'Country Code', 'কান্ট্রি কোড')}
                        className="h-11 px-2.5 rounded-xl bg-[#F0F2F5] text-xs font-bold font-mono-num text-[#050505] shrink-0"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        required
                        autoComplete="tel"
                        maxLength={24}
                        value={phoneNumber}
                        onChange={(e) => handleSmartPhoneChange(e.target.value)}
                        onPaste={handleSmartPhonePaste}
                        placeholder=""
                        className="flex-1 h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num font-medium text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      />
                    </div>
                    <p className="text-[11px] text-[#65676B] mt-1">
                      {tx(
                        language,
                        `We will verify your account and send a 6-digit OTP via SMSGat (Sender ID: "${settings.smsSenderId || 'CCS&C'}").`,
                        `আপনার অ্যাকাউন্ট যাচাই করে SMSGat-এর মাধ্যমে ৬ সংখ্যার OTP পাঠানো হবে (প্রেরক: "${settings.smsSenderId || 'CCS&C'}")।`
                      )}
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={forgotBusy}
                    className="w-full min-h-[46px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
                  >
                    {forgotBusy
                      ? tx(language, 'Verifying & Sending OTP...', 'যাচাই ও OTP পাঠানো হচ্ছে...')
                      : tx(language, 'Verify Mobile & Send 6-Digit OTP', 'মোবাইল যাচাই করে OTP পাঠান')}
                  </button>
                </form>
              )}

              {forgotStep === 2 && (
                <form onSubmit={(e) => void handleForgotStep2VerifyOtp(e)} className="space-y-3.5">
                  <div className="rounded-xl bg-[#F0F2F5] px-3.5 py-2.5 text-xs text-[#050505]">
                    {language === 'bn' ? (
                      <>
                        <strong className="font-mono-num">{forgotVerifiedPhone}</strong> নম্বরে OTP পাঠানো হয়েছে (প্রেরক: <strong>{forgotSenderId}</strong>)। মেয়াদ ৫ মিনিট।
                      </>
                    ) : (
                      <>
                        OTP sent to <strong className="font-mono-num">{forgotVerifiedPhone}</strong> via SMSGat (Sender ID: <strong>{forgotSenderId}</strong>). Valid for 5 minutes.
                      </>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Enter 6-Digit SMS OTP', '৬ সংখ্যার SMS OTP লিখুন')}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      required
                      maxLength={6}
                      value={forgotOtp}
                      onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder=""
                      className="mt-1 w-full h-12 px-4 rounded-xl bg-[#F0F2F5] text-center text-lg tracking-[0.4em] font-mono-num font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={forgotBusy}
                    className="w-full min-h-[46px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
                  >
                    {forgotBusy
                      ? tx(language, 'Verifying OTP...', 'OTP যাচাই হচ্ছে...')
                      : tx(language, 'Verify 6-Digit OTP', '৬ সংখ্যার OTP যাচাই করুন')}
                  </button>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotStep(1);
                        setAuthError('');
                        setAuthSuccess('');
                      }}
                      className="font-semibold text-[#65676B] hover:text-[#050505]"
                    >
                      {tx(language, 'Change Mobile Number', 'মোবাইল নম্বর পরিবর্তন')}
                    </button>
                    <button
                      type="button"
                      disabled={forgotResendTimer > 0 || forgotBusy}
                      onClick={() => void handleForgotResendOtp()}
                      className="font-bold text-[#1877F2] disabled:text-[#65676B] disabled:cursor-not-allowed hover:underline"
                    >
                      {forgotResendTimer > 0
                        ? tx(
                            language,
                            `Resend OTP in ${forgotResendTimer}s`,
                            `${fmtDigits(forgotResendTimer, 'bn')} সেকেন্ড পর আবার পাঠান`
                          )
                        : tx(language, 'Resend 6-Digit OTP', 'আবার OTP পাঠান')}
                    </button>
                  </div>
                </form>
              )}

              {forgotStep === 3 && (
                <form onSubmit={(e) => void handleForgotStep3Reset(e)} className="space-y-3.5">
                  <div>
                    <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                      <KeyRound className="w-3.5 h-3.5" />
                      {tx(language, 'New Password', 'নতুন পাসওয়ার্ড')}
                    </label>
                    <div className="mt-1 relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        maxLength={128}
                        value={forgotNewPassword}
                        onChange={(e) => setForgotNewPassword(e.target.value)}
                        placeholder=""
                        className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg hover:bg-[#E4E6EB] flex items-center justify-center text-[#65676B]"
                        aria-label={
                          showPassword
                            ? tx(language, 'Hide password', 'পাসওয়ার্ড লুকান')
                            : tx(language, 'Show password', 'পাসওয়ার্ড দেখুন')
                        }
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Confirm New Password', 'নতুন পাসওয়ার্ড নিশ্চিত করুন')}
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      maxLength={128}
                      value={forgotConfirmPassword}
                      onChange={(e) => setForgotConfirmPassword(e.target.value)}
                      placeholder=""
                      className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={forgotBusy}
                    className="w-full min-h-[46px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
                  >
                    {forgotBusy
                      ? tx(language, 'Saving Password...', 'পাসওয়ার্ড সংরক্ষণ হচ্ছে...')
                      : tx(language, 'Reset & Save Password', 'পাসওয়ার্ড রিসেট ও সংরক্ষণ করুন')}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={(e) => void handleMobileSubmit(e)} className="space-y-3.5">
              {authMode === 'register' && (
                <>
                  <div>
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Account Role *', 'অ্যাকাউন্টের ভূমিকা *')}
                    </label>
                      <select
                        value={registerAccountType}
                        onChange={(e) => {
                          setRegisterAccountType(e.target.value as 'student' | 'teacher');
                          setAuthError('');
                        }}
                        className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      >
                        <option value="student">{tx(language, 'Student', 'শিক্ষার্থী')}</option>
                        <option value="teacher">{tx(language, 'Teacher', 'শিক্ষক')}</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(language, 'Full Name (English Only) *', 'পূর্ণ নাম (শুধুমাত্র ইংরেজিতে) *')}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={fullName}
                        onChange={(e) => {
                          setFullName(toTitleCase(e.target.value, { preserveTrailingSpace: true }));
                          if (authError) setAuthError('');
                        }}
                        onBlur={() => setFullName((prev) => toTitleCase(prev))}
                        placeholder=""
                        className={`mt-1 w-full h-11 px-3.5 rounded-xl text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 ${
                          hasNonEnglishNameChars(fullName)
                            ? 'bg-red-50 border border-red-400 focus:ring-red-500'
                            : 'bg-[#F0F2F5] focus:ring-[#1877F2]'
                        }`}
                      />
                      {hasNonEnglishNameChars(fullName) ? (
                        <p className="text-[11px] font-semibold text-red-600 mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {tx(
                              language,
                              'Only English letters (A-Z), spaces, dots, and hyphens are allowed. Do not type Bangla or numbers.',
                              'শুধুমাত্র ইংরেজি অক্ষর (A-Z), স্পেস, ডট ও হাইফেন ব্যবহার করুন। বাংলা বা সংখ্যা লিখবেন না।'
                            )}
                          </span>
                        </p>
                      ) : (
                        <p className="text-[11px] text-[#65676B] mt-1">
                          {tx(
                            language,
                            'Use English letters only (you can add additional profile details later in Settings → Profile).',
                            'শুধুমাত্র ইংরেজি অক্ষরে নাম লিখুন (বাকি তথ্য পরে প্রোফাইল এডিট থেকে যুক্ত করা যাবে)।'
                          )}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-[#65676B]">
                        {tx(
                          language,
                          'নাম (বাংলায়) / Full Name (Bangla)',
                          'নাম (বাংলায়)'
                        )}
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={fullNameBn}
                        onChange={(e) => {
                          setFullNameBn(e.target.value);
                          if (authError) setAuthError('');
                        }}
                        placeholder=""
                        className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      />
                    </div>

                    {registerAccountType === 'student' && (
                      <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E6EB] p-3 space-y-2.5">
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="text-[11px] font-semibold text-[#65676B]">
                              {tx(language, 'Class', 'শ্রেণি')}
                            </label>
                            <select
                              value={registerStudentClass}
                              onChange={(e) => {
                                setRegisterStudentClass(e.target.value);
                                if (authError) setAuthError('');
                              }}
                              className="mt-1 w-full h-10 px-2 rounded-xl bg-white border border-[#E4E6EB] text-xs font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                            >
                              {CLASS_LIST.map((c) => (
                                <option key={c} value={c}>
                                  {localizeClassName(c, language)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] font-semibold text-[#65676B]">
                              {tx(language, 'Session', 'সেশন')}
                            </label>
                            <select
                              value={registerStudentSession}
                              onChange={(e) => {
                                setRegisterStudentSession(e.target.value);
                                if (authError) setAuthError('');
                              }}
                              className="mt-1 w-full h-10 px-2 rounded-xl bg-white border border-[#E4E6EB] text-xs font-semibold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                            >
                              {registerSessionOptions.map((yr) => (
                                <option key={yr} value={yr}>
                                  {fmtDigits(yr, language)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] font-semibold text-[#65676B]">
                              {tx(language, 'Roll No.', 'রোল নম্বর')}
                            </label>
                            <input
                              type="text"
                              maxLength={20}
                              value={registerStudentRoll}
                              onChange={(e) => {
                                setRegisterStudentRoll(e.target.value);
                                if (authError) setAuthError('');
                              }}
                              placeholder={tx(language, 'e.g. 01', 'যেমন ০১')}
                              className={`mt-1 w-full h-10 px-2.5 rounded-xl text-xs font-mono-num focus:outline-none focus:ring-2 ${
                                registerDuplicateRollStudent
                                  ? 'bg-rose-50 border-2 border-rose-500 text-rose-900 font-bold focus:ring-rose-500'
                                  : 'bg-white border border-[#E4E6EB] text-[#050505] focus:ring-[#1877F2]'
                              }`}
                            />
                          </div>
                        </div>
                        {registerDuplicateRollStudent && (
                          <div
                            role="alert"
                            className="rounded-lg bg-rose-50 border border-rose-300 px-2.5 py-2 text-[11px] font-bold text-rose-700 flex items-start gap-1.5"
                          >
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
                            <span>
                              {formatDuplicateClassSessionRollError(
                                registerStudentRoll.trim(),
                                registerStudentClass,
                                extractEducationYear(registerStudentSession || settings.academicSession),
                                language
                              )}
                            </span>
                          </div>
                        )}
                        <p className="text-[11px] text-[#65676B]">
                          {tx(
                            language,
                            'Siblings can share the same guardian mobile number—each student gets a separate profile.',
                            'ভাই-বোন একই অভিভাবকের মোবাইল নম্বর ব্যবহার করতে পারবে—প্রত্যেকের আলাদা প্রোফাইল তৈরি হবে।'
                          )}
                        </p>
                      </div>
                    )}

                    {registerAccountType === 'teacher' && (
                      <AssignedClassSubjectsEditor
                        rows={registerClassSubjects}
                        onChange={setRegisterClassSubjects}
                        markSystem={markSystem}
                        language={language}
                        compact
                      />
                    )}

                    {/* Optional Profile Photo Upload (Strict 300x300 px, Max 100 KB) */}
                    <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E6EB] p-3 space-y-2">
                      <label className="text-xs font-semibold text-[#65676B] block">
                        {tx(language, 'Profile Photo (Optional)', 'প্রোফাইল ছবি (ঐচ্ছিক)')}
                      </label>
                      <div className="flex items-center gap-3 flex-wrap">
                        {registerAvatarUrl ? (
                          <img
                            src={registerAvatarUrl}
                            alt={fullName || 'Profile preview'}
                            className="w-12 h-12 rounded-xl object-cover border border-[#CBD5E1] shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center text-base font-extrabold shrink-0">
                            {(fullName || 'U').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="relative min-h-[36px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                            {registerPhotoProcessing ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            ) : (
                              <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>
                              {registerPhotoProcessing
                                ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ...')
                                : registerAvatarUrl
                                  ? tx(language, 'Change Photo', 'ছবি পরিবর্তন')
                                  : tx(language, 'Upload Photo', 'ছবি আপলোড')}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/*"
                              disabled={registerPhotoProcessing}
                              onChange={handleRegisterPhotoUpload}
                              className="sr-only"
                            />
                          </label>
                          <label className="relative min-h-[36px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                            <Camera className="w-3.5 h-3.5 text-[#65676B] shrink-0" />
                            <span>{tx(language, 'Camera', 'ক্যামেরা')}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/*"
                              capture="user"
                              disabled={registerPhotoProcessing}
                              onChange={handleRegisterPhotoUpload}
                              className="sr-only"
                            />
                          </label>
                          {registerAvatarUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setRegisterAvatarUrl('');
                                setRegisterPhotoError('');
                              }}
                              className="min-h-[36px] px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-xs font-bold text-[#E41E3F] inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              {tx(language, 'Remove', 'মুছুন')}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-[11px] font-semibold text-[#65676B]">
                        {tx(language, PROFILE_PHOTO_HELPER_NOTE_EN, PROFILE_PHOTO_HELPER_NOTE_BN)}
                      </p>
                      {registerPhotoError && (
                        <div
                          role="alert"
                          className="rounded-lg bg-rose-50 border border-rose-200 text-[#E41E3F] px-2.5 py-2 text-[11px] font-semibold flex items-start gap-1.5"
                        >
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{registerPhotoError}</span>
                        </div>
                      )}
                    </div>
                  </>
                )}

              <div>
                <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5" />
                  {tx(language, 'Phone Number (11-digit BD Mobile) *', 'মোবাইল নম্বর (১১ ডিজিট) *')}
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <select
                    value={phoneCode}
                    onChange={(e) => setPhoneCode(e.target.value)}
                    aria-label={tx(language, 'Country Code', 'কান্ট্রি কোড')}
                    className="h-11 px-2.5 rounded-xl bg-[#F0F2F5] text-xs font-bold font-mono-num text-[#050505] shrink-0"
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    required
                    autoComplete="tel"
                    maxLength={24}
                    value={phoneNumber}
                    onChange={(e) => handleSmartPhoneChange(e.target.value)}
                    onPaste={handleSmartPhonePaste}
                    placeholder=""
                    className={`flex-1 h-11 px-3.5 rounded-xl text-sm font-mono-num font-medium text-[#050505] focus:outline-none focus:ring-2 ${
                      authMode === 'register' &&
                      phoneNumber.trim().length > 0 &&
                      !isValidBangladeshMobile(phoneCode, phoneNumber)
                        ? 'bg-red-50 border border-red-400 focus:ring-red-500'
                        : 'bg-[#F0F2F5] focus:ring-[#1877F2]'
                    }`}
                  />
                </div>
                {authMode === 'register' &&
                phoneNumber.trim().length > 0 &&
                !isValidBangladeshMobile(phoneCode, phoneNumber) ? (
                  <p className="text-[11px] font-semibold text-red-600 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {tx(
                        language,
                        'Enter a valid 11-digit Bangladeshi mobile number starting with 013–019.',
                        '০১৩–০১৯ দিয়ে শুরু হওয়া সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন।'
                      )}
                    </span>
                  </p>
                ) : authMode === 'register' && registerAccountType === 'student' ? (
                  <p className="text-[11px] text-[#65676B] mt-1">
                    {tx(
                      language,
                      'Siblings (brothers/sisters) can share the exact same guardian mobile number.',
                      'একই অভিভাবকের মোবাইল নম্বর দিয়ে একাধিক ভাই-বোনের শিক্ষার্থী অ্যাকাউন্ট খোলা যাবে।'
                    )}
                  </p>
                ) : null}
              </div>

              <div>
                <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5" />
                  {authMode === 'register'
                    ? tx(language, 'Password (optional — default 123456)', 'পাসওয়ার্ড (ঐচ্ছিক — ডিফল্ট ১২৩৪৫৬)')
                    : tx(language, 'Password', 'পাসওয়ার্ড')}
                </label>
                <div className="mt-1 relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required={authMode === 'login'}
                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder=""
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg hover:bg-[#E4E6EB] flex items-center justify-center text-[#65676B]"
                    aria-label={
                      showPassword
                        ? tx(language, 'Hide password', 'পাসওয়ার্ড লুকান')
                        : tx(language, 'Show password', 'পাসওয়ার্ড দেখুন')
                    }
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {authMode === 'login' && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={openForgotPasswordFlow}
                      className="text-xs font-bold text-[#1877F2] hover:underline"
                    >
                      {tx(language, 'Forgot Password?', 'পাসওয়ার্ড ভুলে গেছেন?')}
                    </button>
                  </div>
                )}
              </div>

              {authMode === 'register' && password.trim().length > 0 && (
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Confirm Password', 'পাসওয়ার্ড নিশ্চিত করুন')}
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authSigningIn}
                className="w-full min-h-[46px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
              >
                <LogIn className="w-4 h-4" />
                {authSigningIn
                  ? authMode === 'login'
                    ? tx(language, 'Logging in...', 'লগইন হচ্ছে...')
                    : tx(language, 'Submitting Registration...', 'নিবন্ধন জমা হচ্ছে...')
                  : authMode === 'login'
                    ? tx(language, 'Log In', 'লগইন')
                    : tx(language, 'Create Account', 'অ্যাকাউন্ট তৈরি করুন')}
              </button>

              {authMode === 'register' && (
                <p className="text-[11px] text-center text-[#65676B] leading-snug">
                  {tx(
                    language,
                    'New accounts are sent to the Headteacher / Admin approval queue before activation.',
                    'নতুন অ্যাকাউন্ট সক্রিয় হওয়ার আগে প্রধান শিক্ষক / অ্যাডমিনের অনুমোদনের জন্য পাঠানো হয়।'
                  )}
                </p>
              )}
            </form>
          )}

          {/* One-Click Google Drive Cloud Restore for New Phone / Reinstall / Fresh Setup */}
          {authMode !== 'forgot' && (
            <div className="pt-3 border-t border-[#E4E6EB] space-y-2.5">
              {!showCloudRestoreBox && !canInitialRestore && !needsInitialSetup ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowCloudRestoreBox(true);
                    setAuthError('');
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-emerald-700 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Cloud className="w-3.5 h-3.5 shrink-0" />
                  <span>Restore from Google Drive (গুগল ড্রাইভ থেকে ডাটা ফিরিয়ে আনুন)</span>
                </button>
              ) : (
                <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                      <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        {tx(
                          language,
                          'New Phone or Reinstall? Restore Cloud Backup',
                          'নতুন ফোন বা রি-ইনস্টল? গুগল ড্রাইভ থেকে ডাটা ফিরিয়ে আনুন'
                        )}
                      </span>
                    </div>
                    {!canInitialRestore && !needsInitialSetup && (
                      <button
                        type="button"
                        onClick={() => setShowCloudRestoreBox(false)}
                        className="text-emerald-700 hover:text-emerald-900"
                        aria-label="Close"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    value={cloudRestoreUrlInput}
                    onChange={(e) => setCloudRestoreUrlInput(e.target.value)}
                    placeholder=""
                    className="w-full h-10 px-3 rounded-lg bg-white border border-emerald-200 text-xs font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    disabled={cloudRestoring || !isValidGoogleDriveWebhookUrl(cloudRestoreUrlInput)}
                    onClick={async () => {
                      setCloudRestoring(true);
                      setAuthError('');
                      setAuthSuccess('');
                      try {
                        await restoreFromGoogleDrive(cloudRestoreUrlInput);
                        setAuthSuccess(
                          tx(
                            language,
                            'All school data restored from Google Drive! Please log in with your mobile number & password.',
                            'গুগল ড্রাইভ থেকে বিদ্যালয়ের সকল ডাটা সফলভাবে ফিরে এসেছে! এখন আপনার মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে লগইন করুন।'
                          )
                        );
                        setShowCloudRestoreBox(false);
                      } catch (err) {
                        setAuthError(
                          err instanceof Error
                            ? err.message
                            : tx(
                                language,
                                'Unable to restore backup from Google Drive URL.',
                                'গুগল ড্রাইভ URL থেকে ডাটা পুনরুদ্ধার করা যায়নি।'
                              )
                        );
                      } finally {
                        setCloudRestoring(false);
                      }
                    }}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Cloud className="w-3.5 h-3.5 shrink-0" />
                    {cloudRestoring
                      ? tx(language, 'Restoring Data...', 'ডাটা পুনরুদ্ধার হচ্ছে...')
                      : 'Restore from Google Drive (গুগল ড্রাইভ থেকে ডাটা ফিরিয়ে আনুন)'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Compact Official School Information Card at Bottom of Login Screen */}
        <OfficialSchoolProfileCard variant="compact" />

        {/* Non-intrusive Toast Feedback Stack (visible on logout redirect too) */}
        <div
          className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-xl shadow-lg px-4 py-3 text-sm font-semibold flex items-start justify-between gap-2.5 text-white ${
                toast.type === 'error'
                  ? 'bg-[#E41E3F]'
                  : toast.type === 'success'
                    ? 'bg-[#050505]'
                    : 'bg-[#1877F2]'
              }`}
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-snug">{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-white/80 hover:text-white shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: TabId; label: string }> = [
    { id: 'home', label: t.home },
    { id: 'profile', label: tx(language, 'My Profile', 'আমার প্রোফাইল') },
    { id: 'attendance', label: t.attendance },
    { id: 'notifications', label: t.notifications },
    { id: 'menu', label: t.menu },
  ];

  const renderTabIcon = (tabId: TabId, active: boolean) => {
    if (tabId === 'home') {
      return (
        <span className="relative inline-flex items-center justify-center">
          <span
            className={`w-6 h-6 rounded-full bg-white overflow-hidden inline-flex items-center justify-center transition-all ${
              active
                ? 'ring-2 ring-[#1877F2] scale-105'
                : 'ring-1 ring-[#CED0D4] opacity-90'
            }`}
          >
            <img
              src={schoolLogoUrl}
              alt="Home"
              referrerPolicy="no-referrer"
              className="w-full h-full rounded-full object-contain"
            />
          </span>
          {homeSyncStatus === 'syncing' && (
            <span className="absolute -bottom-1 -right-1.5 w-4 h-4 rounded-full bg-[#1877F2] text-white flex items-center justify-center shadow-xs ring-2 ring-white">
              <RefreshCw className="w-2.5 h-2.5 animate-spin" />
            </span>
          )}
          {homeSyncStatus === 'synced' && (
            <span className="absolute -bottom-1 -right-1.5 w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-xs ring-2 ring-white">
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </span>
          )}
        </span>
      );
    }
    if (tabId === 'profile') {
      if (currentProfile?.avatarUrl) {
        return (
          <span
            className={`w-6 h-6 rounded-full overflow-hidden inline-flex items-center justify-center transition-all ${
              active
                ? 'ring-2 ring-[#1877F2] scale-105'
                : 'ring-1 ring-[#CED0D4] opacity-90'
            }`}
          >
            <img
              src={currentProfile.avatarUrl}
              alt={tx(language, 'My Profile', 'আমার প্রোফাইল')}
              referrerPolicy="no-referrer"
              className="w-full h-full rounded-full object-cover"
            />
          </span>
        );
      }
      return <UserCircle className={`w-5 h-5 ${active ? 'text-[#1877F2]' : 'text-[#65676B]'}`} />;
    }
    if (tabId === 'attendance') {
      return <CalendarCheck className={`w-5 h-5 ${active ? 'text-[#1877F2]' : 'text-[#65676B]'}`} />;
    }
    if (tabId === 'qr_scanner') {
      return <QrCode className={`w-5 h-5 ${active ? 'text-[#1877F2]' : 'text-[#65676B]'}`} />;
    }
    if (tabId === 'notifications') {
      return (
        <span className="relative inline-flex">
          <Bell className={`w-5 h-5 ${active ? 'text-[#1877F2]' : 'text-[#65676B]'}`} />
          {unreadCount > 0 && (
            <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E41E3F] text-white text-[10px] font-bold font-mono-num flex items-center justify-center leading-none">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </span>
      );
    }
    return <MenuIcon className={`w-5 h-5 ${active ? 'text-[#1877F2]' : 'text-[#65676B]'}`} />;
  };

  const handleOpenPersonalSettings = () => {
    setActiveSubPage(null);
    setActiveTab('menu');
    setOpenPersonalInfoNonce((n) => n + 1);
  };

  const renderSubPage = (page: SubPageId) => {
    switch (page) {
      case 'profile':
        return <ProfilePage onOpenPersonalSettings={handleOpenPersonalSettings} />;
      case 'notices':
        return <NoticesTab />;
      case 'students':
        return (
          <StudentsPage
            initialClassFilter={studentsInitialClass}
            initialClassNonce={studentsClassNonce}
          />
        );
      case 'staff':
        return <StaffPage />;
      case 'admission':
        return <AdmissionPage />;
      case 'admit_card':
        return <AdmitCardPage />;
      case 'exam_routine':
        return <ExamRoutinePage />;
      case 'results':
        return <ResultsPage />;
      case 'economic_account':
        return canAccessShortcut(effectiveRole, 'economic_account') ? <EconomicAccountPage /> : null;
      case 'qr_scanner':
        return effectiveRole === 'student' ? null : <QrScannerPage defaultMode="scanner" />;
      case 'certificates':
        return <CertificatesPage />;
      case 'leaves':
        return <LeavesPage />;
      case 'govt_holidays':
        return <GovernmentLeaveListSection />;
    }
  };

  const allDesktopRailItems: Array<{ id: SubPageId; label: string; icon: React.ReactNode }> = [
    { id: 'notices', label: tx(language, 'Notice Board', 'নোটিশ বোর্ড'), icon: <Megaphone className="w-5 h-5 text-amber-600" /> },
    { id: 'students', label: tx(language, 'Students', 'শিক্ষার্থী'), icon: <GraduationCap className="w-5 h-5 text-[#1877F2]" /> },
    { id: 'staff', label: tx(language, 'Teachers & Staff', 'শিক্ষক ও কর্মচারী'), icon: <Users className="w-5 h-5 text-emerald-600" /> },
    { id: 'admission', label: tx(language, 'Admission', 'ভর্তি'), icon: <UserPlus className="w-5 h-5 text-rose-600" /> },
    {
      id: 'admit_card',
      label:
        effectiveRole === 'student'
          ? tx(language, 'My Admit Card', 'আমার প্রবেশপত্র')
          : tx(language, 'Admit Card', 'প্রবেশপত্র'),
      icon: <FileBadge className="w-5 h-5 text-indigo-600" />,
    },
    { id: 'exam_routine', label: tx(language, 'Exam Routine', 'পরীক্ষার রুটিন'), icon: <CalendarDays className="w-5 h-5 text-violet-600" /> },
    {
      id: 'results',
      label:
        effectiveRole === 'student'
          ? tx(language, 'My Results', 'আমার ফলাফল')
          : tx(language, 'Results & MarkSheet', 'ফলাফল ও নম্বরপত্র'),
      icon: <FileSpreadsheet className="w-5 h-5 text-amber-600" />,
    },
    {
      id: 'qr_scanner',
      label: tx(language, 'QR Scanner & ID', 'QR স্ক্যানার ও আইডি'),
      icon: <QrCode className="w-5 h-5 text-sky-600" />,
    },
    { id: 'certificates', label: tx(language, 'Certificates', 'সনদপত্র'), icon: <Award className="w-5 h-5 text-orange-600" /> },
    { id: 'leaves', label: tx(language, 'Leave Management', 'ছুটি ব্যবস্থাপনা'), icon: <CalendarClock className="w-5 h-5 text-pink-600" /> },
    { id: 'govt_holidays', label: tx(language, 'Gov. Holidays', 'সরকারি ছুটি'), icon: <CalendarDays className="w-5 h-5 text-emerald-600" /> },
    {
      id: 'economic_account',
      label: tx(language, 'Economic Account', 'অর্থনৈতিক হিসাব'),
      icon: <Calculator className="w-5 h-5 text-[#0B3B8C]" />,
    },
  ];
  const desktopRailItems = allDesktopRailItems.filter((item) =>
    canAccessShortcut(effectiveRole, item.id)
  );

  const getSubPageTitle = (page: SubPageId): string => {
    if (effectiveRole === 'student') {
      if (page === 'admit_card') return tx(language, 'My Admit Card', 'আমার প্রবেশপত্র');
      if (page === 'results') return tx(language, 'My Results & MarkSheet', 'আমার ফলাফল ও নম্বরপত্র');
      if (page === 'profile') return tx(language, 'My Profile (Read-Only)', 'আমার প্রোফাইল (শুধুমাত্র দেখার জন্য)');
    }
    return language === 'bn' ? SUBPAGE_TITLES_BN[page] : SUBPAGE_TITLES_EN[page];
  };

  const isFullPageSettings = !activeSubPage && activeTab === 'menu' && menuSettingsOpen;

  return (
    <div className="min-h-screen w-full bg-[#F0F2F5] flex flex-col overflow-x-clip">
      {isFullPageSettings ? null : activeSubPage ? (
        <header className="no-print sticky top-0 z-40 w-full max-w-full bg-white border-b border-[#E4E6EB] pt-[env(safe-area-inset-top)] px-3 sm:px-5">
          <div className="max-w-7xl w-full mx-auto h-14 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setActiveSubPage(null)}
                className="w-10 h-10 rounded-full hover:bg-[#F0F2F5] flex items-center justify-center text-[#050505] shrink-0 transition-colors"
                aria-label={tx(language, 'Back', 'ফিরে যান')}
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-base sm:text-lg font-bold text-[#050505] leading-none truncate">
                {getSubPageTitle(activeSubPage)}
              </h1>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {siblingAccounts.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setSiblingSwitcherOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-full bg-[#E7F3FF] hover:bg-[#D8ECFF] text-[#1877F2] text-xs font-bold border border-blue-200 transition-colors"
                    title={tx(
                      language,
                      'Switch Sibling / Linked Account',
                      'ভাই-বোন / যুক্ত অ্যাকাউন্ট পরিবর্তন'
                    )}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline whitespace-nowrap">
                      {tx(language, 'Switch Profile', 'প্রোফাইল পরিবর্তন')}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  </button>
                  {siblingSwitcherOpen && (
                    <div className="absolute right-0 mt-1.5 w-72 rounded-2xl bg-white shadow-xl border border-[#E4E6EB] p-2 z-50 space-y-1">
                      <p className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#65676B]">
                        {tx(
                          language,
                          'Switch Sibling / Linked Account',
                          'ভাই-বোন / যুক্ত অ্যাকাউন্ট পরিবর্তন'
                        )}
                      </p>
                      {siblingAccounts.map((sib) => {
                        const isActive = sib.uid === currentProfile?.uid;
                        const isNonStudent = Boolean(sib.role && sib.role !== 'student');
                        const roleTag =
                          sib.role === 'headteacher'
                            ? tx(language, 'Headteacher', 'প্রধান শিক্ষক')
                            : sib.role === 'assistant_headteacher'
                              ? tx(language, 'Asst. Headteacher', 'সহকারী প্রধান শিক্ষক')
                              : sib.role === 'admin'
                                ? tx(language, 'Admin', 'অ্যাডমিন')
                                : sib.role === 'accountant'
                                  ? tx(language, 'Accountant', 'হিসাবরক্ষক')
                                  : sib.role === 'staff'
                                    ? tx(language, 'Staff', 'কর্মচারী')
                                    : sib.role === 'teacher'
                                      ? tx(language, 'Teacher', 'শিক্ষক')
                                      : tx(language, 'Student', 'শিক্ষার্থী');
                        const subtitle = isNonStudent
                          ? sib.designation || roleTag
                          : [
                              sib.className ? `${tx(language, 'Class', 'শ্রেণি')} ${sib.className}` : '',
                              sib.rollNumber
                                ? `${tx(language, 'Roll', 'রোল')} ${fmtDigits(sib.rollNumber, language)}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || roleTag;
                        return (
                          <button
                            key={sib.uid}
                            type="button"
                            disabled={authSigningIn || isActive}
                            onClick={() => {
                              setSiblingSwitcherOpen(false);
                              if (!isActive) void switchSiblingAccount(sib.uid);
                            }}
                            className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors ${
                              isActive
                                ? 'bg-[#E7F3FF] text-[#1877F2]'
                                : 'hover:bg-[#F0F2F5] text-[#050505]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {sib.avatarUrl ? (
                                <img
                                  src={sib.avatarUrl}
                                  alt={sib.fullName}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-full object-cover border border-[#CBD5E1] shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                                  {sib.fullName.charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="text-xs font-bold truncate">{sib.fullName}</p>
                                  <span
                                    className={`px-1 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                                      isNonStudent
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-blue-100 text-[#0B3B8C]'
                                    }`}
                                  >
                                    {roleTag}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#65676B] truncate">{subtitle}</p>
                              </div>
                            </div>
                            {isActive && <Check className="w-4 h-4 text-[#1877F2] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                disabled={appUpdateStatus === 'checking'}
                onClick={() => void checkAndApplyAppUpdate()}
                className={`inline-flex items-center gap-1.5 px-2.5 h-9 rounded-full border text-xs font-bold shrink-0 transition-colors ${
                  appUpdateStatus === 'updated'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : appUpdateStatus === 'checking'
                      ? 'bg-[#E7F3FF] border-blue-200 text-[#1877F2]'
                      : 'bg-[#F0F2F5] hover:bg-[#E7F3FF] hover:text-[#1877F2] border-[#E4E6EB] text-[#050505]'
                }`}
                aria-label={tx(language, 'Update app & sync latest changes', 'অ্যাপ আপডেট ও সর্বশেষ তথ্য সিঙ্ক')}
                title={
                  appUpdateStatus === 'checking'
                    ? tx(language, 'Checking for updates...', 'আপডেট খোঁজা হচ্ছে...')
                    : appUpdateStatus === 'updated'
                      ? tx(language, 'Updated to latest version', 'সর্বশেষ সংস্করণে আপডেট হয়েছে')
                      : tx(language, 'Update', 'আপডেট')
                }
              >
                {appUpdateStatus === 'updated' ? (
                  <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                ) : (
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${appUpdateStatus === 'checking' ? 'animate-spin' : ''}`}
                  />
                )}
                <span className="hidden sm:inline whitespace-nowrap">
                  {appUpdateStatus === 'checking'
                    ? tx(language, 'Checking...', 'খোঁজা হচ্ছে...')
                    : appUpdateStatus === 'updated'
                      ? tx(language, 'Updated', 'আপডেট সম্পন্ন')
                      : tx(language, 'Update', 'আপডেট')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="w-9 h-9 rounded-full bg-[#F0F2F5] hover:bg-[#E7F3FF] hover:text-[#1877F2] flex items-center justify-center text-[#050505] shrink-0 transition-colors border border-[#E4E6EB]"
                aria-label={tx(language, 'Search', 'অনুসন্ধান')}
                title={t.searchPlaceholder}
              >
                <Search className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>
      ) : (
        <div className="no-print sticky top-0 z-40 w-full max-w-full bg-white border-b border-[#E4E6EB] pt-[env(safe-area-inset-top)]">
          <div className="max-w-7xl mx-auto px-3 sm:px-5 min-h-[58px] py-1.5 flex items-center justify-between gap-2 sm:gap-4">
            {/* Left: School Logo + School Name + ESTD-2024 & School Codes */}
            <div className="flex items-center gap-2 min-w-0 flex-1 lg:flex-initial">
              <button
                type="button"
                onClick={() => handleSelectTab('home')}
                className="flex items-center gap-2 min-w-0 text-left"
              >
                <span className="w-9 h-9 rounded-full bg-white p-[1px] border border-[#D4A017] shadow-xs overflow-hidden inline-flex items-center justify-center shrink-0">
                  <img
                    src={schoolLogoUrl}
                    alt={localizedSchoolTitle}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-contain"
                  />
                </span>
                <div className="min-w-0">
                  <span className="block font-display font-extrabold text-[13px] sm:text-[15px] text-[#1877F2] tracking-tight leading-tight truncate">
                    {localizedSchoolTitle}
                  </span>
                  <span className="block text-[11px] font-medium text-[#475569] font-mono-num leading-tight truncate mt-0.5">
                    {getOfficialPrintableMeta(settings).compactHeaderMetaLine}
                  </span>
                </div>
              </button>
            </div>

            <nav
              aria-label={tx(language, 'Primary Navigation', 'মূল নেভিগেশন')}
              className="hidden lg:grid grid-cols-5 h-14 w-full max-w-[560px]"
            >
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectTab(tab.id)}
                    className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors hover:bg-[#F0F2F5] rounded-lg my-1 ${
                      active ? 'text-[#1877F2]' : 'text-[#65676B]'
                    }`}
                  >
                    {renderTabIcon(tab.id, active)}
                    <span className="text-[11px] font-semibold leading-none whitespace-nowrap">
                      {tab.id === 'home' && homeSyncStatus === 'syncing'
                        ? tx(language, 'Syncing...', 'সিঙ্ক হচ্ছে...')
                        : tab.id === 'home' && homeSyncStatus === 'synced'
                          ? tx(language, 'Synced', 'সিঙ্ক হয়েছে')
                          : tab.label}
                    </span>
                    {active && (
                      <span className="absolute -bottom-1 left-2 right-2 h-[3px] rounded-t-full bg-[#1877F2]" />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Right: Drive Sync Status Pill + Clean Search Icon */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {Boolean(resolveEffectiveGdriveUrl(settings.googleDriveBackupUrl)) && (
                <button
                  type="button"
                  onClick={() => {
                    if (cloudSyncStatus === 'error' || cloudSyncStatus === 'offline') {
                      void syncNowToGoogleDrive();
                    } else {
                      handleSelectTab('menu');
                    }
                  }}
                  title={
                    cloudSyncStatus === 'synced'
                      ? `Drive Synced ✓${cloudLastSyncAt ? ` (${formatSyncTimestampDMYHM(cloudLastSyncAt, language)})` : ''}`
                      : cloudSyncStatus === 'syncing'
                        ? tx(language, 'Syncing to Google Drive...', 'গুগল ড্রাইভে সিঙ্ক হচ্ছে...')
                        : cloudSyncStatus === 'offline'
                          ? tx(
                              language,
                              'Offline - Will Sync Automatically',
                              'অফলাইন - ইন্টারনেট এলে স্বয়ংক্রিয়ভাবে সিঙ্ক হবে'
                            )
                          : cloudSyncError || tx(language, 'Sync Error — Click to retry', 'সিঙ্ক ত্রুটি — আবার চেষ্টা করুন')
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                    cloudSyncStatus === 'synced'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                      : cloudSyncStatus === 'syncing'
                        ? 'bg-blue-50 border-blue-200 text-[#1877F2]'
                        : cloudSyncStatus === 'offline'
                          ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                          : cloudSyncStatus === 'error'
                            ? 'bg-rose-50 border-rose-200 text-[#E41E3F] hover:bg-rose-100'
                            : 'bg-[#F0F2F5] border-[#E4E6EB] text-[#65676B]'
                  }`}
                >
                  {cloudSyncStatus === 'offline' ? (
                    <CloudOff className="w-3.5 h-3.5 shrink-0" />
                  ) : cloudSyncStatus === 'syncing' ? (
                    <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="hidden sm:inline whitespace-nowrap">
                    {cloudSyncStatus === 'synced'
                      ? `Drive Synced ✓${cloudLastSyncAt ? ` (${formatSyncTimestampDMYHM(cloudLastSyncAt, language)})` : ''}`
                      : cloudSyncStatus === 'syncing'
                        ? tx(language, 'Syncing...', 'সিঙ্ক হচ্ছে...')
                        : cloudSyncStatus === 'offline'
                          ? tx(language, 'Offline - Will Sync Automatically', 'অফলাইন - স্বয়ংক্রিয় সিঙ্ক')
                          : cloudSyncStatus === 'error'
                            ? tx(language, 'Sync Retry', 'পুনরায় সিঙ্ক')
                            : 'Drive Ready'}
                  </span>
                  <span className="sm:hidden whitespace-nowrap">
                    {cloudSyncStatus === 'synced'
                      ? '✓'
                      : cloudSyncStatus === 'offline'
                        ? tx(language, 'Offline', 'অফলাইন')
                        : cloudSyncStatus === 'error'
                          ? '!'
                          : ''}
                  </span>
                </button>
              )}
              {siblingAccounts.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setSiblingSwitcherOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-full bg-[#E7F3FF] hover:bg-[#D8ECFF] text-[#1877F2] text-xs font-bold border border-blue-200 transition-colors"
                    title={tx(
                      language,
                      'Switch Sibling / Linked Account',
                      'ভাই-বোন / যুক্ত অ্যাকাউন্ট পরিবর্তন'
                    )}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline whitespace-nowrap">
                      {tx(language, 'Switch Profile', 'প্রোফাইল পরিবর্তন')}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  </button>
                  {siblingSwitcherOpen && (
                    <div className="absolute right-0 mt-1.5 w-72 rounded-2xl bg-white shadow-xl border border-[#E4E6EB] p-2 z-50 space-y-1">
                      <p className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#65676B]">
                        {tx(
                          language,
                          'Switch Sibling / Linked Account',
                          'ভাই-বোন / যুক্ত অ্যাকাউন্ট পরিবর্তন'
                        )}
                      </p>
                      {siblingAccounts.map((sib) => {
                        const isActive = sib.uid === currentProfile?.uid;
                        const isNonStudent = Boolean(sib.role && sib.role !== 'student');
                        const roleTag =
                          sib.role === 'headteacher'
                            ? tx(language, 'Headteacher', 'প্রধান শিক্ষক')
                            : sib.role === 'assistant_headteacher'
                              ? tx(language, 'Asst. Headteacher', 'সহকারী প্রধান শিক্ষক')
                              : sib.role === 'admin'
                                ? tx(language, 'Admin', 'অ্যাডমিন')
                                : sib.role === 'accountant'
                                  ? tx(language, 'Accountant', 'হিসাবরক্ষক')
                                  : sib.role === 'staff'
                                    ? tx(language, 'Staff', 'কর্মচারী')
                                    : sib.role === 'teacher'
                                      ? tx(language, 'Teacher', 'শিক্ষক')
                                      : tx(language, 'Student', 'শিক্ষার্থী');
                        const subtitle = isNonStudent
                          ? sib.designation || roleTag
                          : [
                              sib.className ? `${tx(language, 'Class', 'শ্রেণি')} ${sib.className}` : '',
                              sib.rollNumber
                                ? `${tx(language, 'Roll', 'রোল')} ${fmtDigits(sib.rollNumber, language)}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || roleTag;
                        return (
                          <button
                            key={sib.uid}
                            type="button"
                            disabled={authSigningIn || isActive}
                            onClick={() => {
                              setSiblingSwitcherOpen(false);
                              if (!isActive) void switchSiblingAccount(sib.uid);
                            }}
                            className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors ${
                              isActive
                                ? 'bg-[#E7F3FF] text-[#1877F2]'
                                : 'hover:bg-[#F0F2F5] text-[#050505]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {sib.avatarUrl ? (
                                <img
                                  src={sib.avatarUrl}
                                  alt={sib.fullName}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-full object-cover border border-[#CBD5E1] shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                                  {sib.fullName.charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="text-xs font-bold truncate">{sib.fullName}</p>
                                  <span
                                    className={`px-1 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                                      isNonStudent
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-blue-100 text-[#0B3B8C]'
                                    }`}
                                  >
                                    {roleTag}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#65676B] truncate">{subtitle}</p>
                              </div>
                            </div>
                            {isActive && <Check className="w-4 h-4 text-[#1877F2] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                disabled={appUpdateStatus === 'checking'}
                onClick={() => void checkAndApplyAppUpdate()}
                className={`inline-flex items-center gap-1.5 px-2.5 h-9 rounded-full border text-xs font-bold shrink-0 transition-colors ${
                  appUpdateStatus === 'updated'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : appUpdateStatus === 'checking'
                      ? 'bg-[#E7F3FF] border-blue-200 text-[#1877F2]'
                      : 'bg-[#F0F2F5] hover:bg-[#E7F3FF] hover:text-[#1877F2] border-[#E4E6EB] text-[#050505]'
                }`}
                aria-label={tx(language, 'Update app & sync latest changes', 'অ্যাপ আপডেট ও সর্বশেষ তথ্য সিঙ্ক')}
                title={
                  appUpdateStatus === 'checking'
                    ? tx(language, 'Checking for updates...', 'আপডেট খোঁজা হচ্ছে...')
                    : appUpdateStatus === 'updated'
                      ? tx(language, 'Updated to latest version', 'সর্বশেষ সংস্করণে আপডেট হয়েছে')
                      : tx(language, 'Update', 'আপডেট')
                }
              >
                {appUpdateStatus === 'updated' ? (
                  <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                ) : (
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${appUpdateStatus === 'checking' ? 'animate-spin' : ''}`}
                  />
                )}
                <span className="whitespace-nowrap">
                  {appUpdateStatus === 'checking'
                    ? tx(language, 'Checking...', 'খোঁজা হচ্ছে...')
                    : appUpdateStatus === 'updated'
                      ? tx(language, 'Updated', 'আপডেট')
                      : tx(language, 'Update', 'আপডেট')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="w-9 h-9 rounded-full bg-[#F0F2F5] hover:bg-[#E7F3FF] hover:text-[#1877F2] flex items-center justify-center text-[#050505] shrink-0 transition-colors border border-[#E4E6EB]"
                aria-label={tx(language, 'Search students, teachers, classes', 'শিক্ষার্থী, শিক্ষক ও শ্রেণি খুঁজুন')}
                title={tx(
                  language,
                  'Search Student, Roll, Teacher, Guardian, Mobile, or Class',
                  'শিক্ষার্থী, রোল, শিক্ষক, অভিভাবক, মোবাইল বা শ্রেণি খুঁজুন'
                )}
              >
                <Search className="w-4 h-4" />
              </button>
            </div>
          </div>

          <nav
            aria-label={tx(language, 'Mobile Primary Navigation', 'মোবাইল নেভিগেশন')}
            className="lg:hidden bg-white border-t border-[#E4E6EB] grid grid-cols-5 h-14 w-full max-w-full"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTab(tab.id)}
                  className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-0.5 transition-colors ${
                    active ? 'text-[#1877F2]' : 'text-[#65676B]'
                  }`}
                >
                  {renderTabIcon(tab.id, active)}
                  <span className="text-[10px] sm:text-[11px] font-semibold leading-none whitespace-nowrap truncate max-w-full">
                    {tab.id === 'home' && homeSyncStatus === 'syncing'
                      ? tx(language, 'Syncing...', 'সিঙ্ক হচ্ছে...')
                      : tab.id === 'home' && homeSyncStatus === 'synced'
                        ? tx(language, 'Synced', 'সিঙ্ক হয়েছে')
                        : tab.label}
                  </span>
                  {active && (
                    <span className="absolute bottom-0 left-1.5 right-1.5 h-[3px] rounded-t-full bg-[#1877F2]" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      )}

      {rolePreview && (
        <div className="no-print bg-[#1877F2] text-white px-4 py-2 text-xs font-semibold flex items-center justify-center gap-3">
          <span>
            {tx(language, 'Previewing portal as', 'প্রিভিউ মোড:')}{' '}
            <strong>{getRoleLabel(rolePreview, language)}</strong>
          </span>
          <button
            type="button"
            onClick={() => setRolePreview(null)}
            className="underline font-bold"
          >
            {tx(language, 'Return to Headteacher', 'প্রধান শিক্ষক মোডে ফিরুন')}
          </button>
        </div>
      )}

      {currentProfile?.usingDefaultPassword && (
        <div className="no-print bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs font-semibold flex items-center justify-center gap-3 flex-wrap text-center">
          <span>
            {tx(
              language,
              'You are signed in with the initial default password. Set your personal password to secure your account permanently.',
              'আপনি প্রাথমিক ডিফল্ট পাসওয়ার্ড দিয়ে লগইন করেছেন। আপনার অ্যাকাউন্ট সুরক্ষিত রাখতে ব্যক্তিগত পাসওয়ার্ড সেট করুন।'
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setActiveSubPage(null);
              setActiveTab('menu');
              setOpenPasswordSettingsNonce((n) => n + 1);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="underline font-bold text-[#1877F2]"
          >
            {tx(language, 'Change in Menu → Settings', 'মেনু → সেটিংসে পরিবর্তন করুন')}
          </button>
        </div>
      )}

      {/* ====================================================================
          MAIN CONTENT WORKSPACE (Mobile-first + Full 1440px Desktop Presence)
         ==================================================================== */}
      <main
        className={
          isFullPageSettings
            ? 'flex-1 w-full min-w-0 pb-28'
            : 'flex-1 w-full max-w-7xl mx-auto px-3 sm:px-5 pt-4 pb-28'
        }
      >
        <div
          className={
            isFullPageSettings
              ? 'w-full min-w-0'
              : activeSubPage
                ? 'max-w-4xl mx-auto w-full min-w-0'
                : 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start w-full min-w-0'
          }
        >
          {/* Left Desktop Rail (Facebook-style left sidebar on >= 1024px for primary tabs) */}
          {!activeSubPage && !isFullPageSettings && (
            <aside className="no-print hidden lg:block lg:col-span-3 sticky top-[72px] space-y-1">
              <button
                type="button"
                onClick={() => handleOpenSubPage('profile')}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-[#E4E6EB]/70 flex items-center gap-3 text-left transition-colors"
              >
                {currentProfile?.avatarUrl ? (
                  <img
                    src={currentProfile.avatarUrl}
                    alt={currentProfile.fullName}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-sm font-bold shrink-0">
                    {(currentProfile?.fullName || 'C').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#050505] leading-snug">
                    {currentProfile?.fullName || authUser.displayName}
                  </p>
                  <p className="text-xs text-[#65676B]">
                    {getRoleLabel(effectiveRole, language)}
                  </p>
                </div>
              </button>

              <div className="pt-1 border-t border-[#CED0D4]/60 space-y-0.5">
                {desktopRailItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOpenSubPage(item.id)}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-[#E4E6EB]/70 flex items-center gap-3 text-left transition-colors"
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span className="text-sm font-semibold text-[#050505] leading-snug">
                      {item.label}
                    </span>
                  </button>
                ))}
              </div>
            </aside>
          )}

          {/* Primary Center Column */}
          <div
            className={
              activeSubPage || isFullPageSettings
                ? 'w-full min-w-0'
                : 'lg:col-span-6 w-full min-w-0'
            }
          >
            <Suspense
              fallback={
                <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-10 flex flex-col items-center justify-center gap-2.5 text-[#65676B]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#1877F2]" />
                  <p className="text-xs font-semibold">
                    {tx(language, 'Loading section...', 'লোড হচ্ছে...')}
                  </p>
                </div>
              }
            >
              {activeSubPage ? (
                renderSubPage(activeSubPage)
              ) : activeTab === 'home' ? (
                <HomeTab
                  onNavigateTab={handleSelectTab}
                  onOpenSubPage={handleOpenSubPage}
                />
              ) : activeTab === 'profile' ? (
                <ProfilePage onOpenPersonalSettings={handleOpenPersonalSettings} />
              ) : activeTab === 'attendance' || activeTab === 'qr_scanner' ? (
                <AttendanceTab
                  initialView={
                    activeTab === 'qr_scanner' && effectiveRole !== 'student' ? 'qr' : attendanceView
                  }
                  viewNonce={attendanceViewNonce}
                />
              ) : activeTab === 'notifications' ? (
                <NotificationsTab
                  onNavigateTab={handleSelectTab}
                  onOpenSubPage={handleOpenSubPage}
                />
              ) : (
                <MenuTab
                  onNavigateTab={handleSelectTab}
                  onOpenSubPage={handleOpenSubPage}
                  openChangePasswordNonce={openPasswordSettingsNonce}
                  openPersonalInfoNonce={openPersonalInfoNonce}
                  onConsumeSettingsJump={handleConsumeSettingsJump}
                  onSettingsActiveChange={setMenuSettingsOpen}
                />
              )}
            </Suspense>
          </div>

          {/* Right Desktop Rail (Institutional Quick Glance on >= 1024px) */}
          {!activeSubPage && !isFullPageSettings && (
            <aside className="no-print hidden lg:block lg:col-span-3 sticky top-[72px] space-y-3">
              <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-10 h-10 rounded-full bg-white p-[1px] border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
                    <img
                      src={schoolLogoUrl}
                      alt="CCS Emblem"
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-contain"
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#050505] leading-snug">
                      {localizedSchoolTitle}
                    </p>
                    <p className="text-[11px] font-medium text-[#475569] leading-snug mt-0.5">
                      {getOfficialPrintableMeta(settings).locationLine}
                    </p>
                    <p className="text-[11px] font-medium text-[#65676B] font-mono-num leading-snug mt-0.5">
                      {getOfficialPrintableMeta(settings).codesLine}
                    </p>
                  </div>
                </div>
                <div className="pt-2 border-t border-[#E4E6EB] space-y-2 text-xs text-[#65676B]">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#1877F2]" />
                      {tx(language, 'GPS Geofence', 'GPS সীমানা')}
                    </span>
                    <span className="font-mono-num font-bold text-[#050505]">
                      {fmtDigits(settings.geofenceRadiusMeters, language)}
                      {tx(language, 'm', ' মি.')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{tx(language, 'School Hours', 'বিদ্যালয় সময়')}</span>
                    <span className="font-mono-num font-bold text-[#050505]">
                      {fmtDigits(settings.attendanceStartTime, language)} –{' '}
                      {fmtDigits(settings.standardOutTime, language)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{tx(language, 'SMS Sender ID', 'SMS প্রেরক আইডি')}</span>
                    <span className="font-mono-num font-bold text-[#050505]">
                      {settings.smsSenderId}
                    </span>
                  </div>
                </div>
              </div>

              {['headteacher', 'admin'].includes(effectiveRole) &&
                (pendingAdmissionsCount > 0 || pendingLeavesCount > 0) && (
                <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-2.5">
                  <p className="text-xs font-bold text-[#65676B]">
                    {tx(language, 'Pending Approvals', 'অপেক্ষমাণ অনুমোদন')}
                  </p>
                  {pendingAdmissionsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenSubPage('admission')}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-between text-xs font-bold text-[#050505]"
                    >
                      <span>{tx(language, 'Admissions', 'ভর্তি আবেদন')}</span>
                      <span className="font-mono-num text-[#1877F2]">
                        {fmtDigits(pendingAdmissionsCount, language)}
                      </span>
                    </button>
                  )}
                  {pendingLeavesCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenSubPage('leaves')}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-between text-xs font-bold text-[#050505]"
                    >
                      <span>{tx(language, 'Leave Requests', 'ছুটির আবেদন')}</span>
                      <span className="font-mono-num text-amber-700">
                        {fmtDigits(pendingLeavesCount, language)}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </aside>
          )}
        </div>
      </main>

      {/* Global Search Modal — Mounted ONLY when opened */}
      {searchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal
            open={searchOpen}
            onClose={handleCloseGlobalSearch}
            onOpenClassList={(cls) => {
              setStudentsInitialClass(cls);
              setStudentsClassNonce((n) => n + 1);
              setActiveSubPage('students');
            }}
          />
        </Suspense>
      )}

      {/* Non-intrusive Toast Feedback Stack */}
      <div
        className="no-print pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-xl shadow-lg px-4 py-3 text-sm font-semibold flex items-start justify-between gap-2.5 text-white ${
              toast.type === 'error'
                ? 'bg-[#E41E3F]'
                : toast.type === 'success'
                  ? 'bg-[#050505]'
                  : 'bg-[#1877F2]'
            }`}
          >
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-snug">{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="text-white/80 hover:text-white shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
      {/* Global Full Profile View Modal — Mounted ONLY when an entity profile is opened */}
      {activeEntityProfile && (
        <Suspense fallback={null}>
          <EntityProfileModal />
        </Suspense>
      )}
      {/* Global Headteacher Duplicate / Match Review Modal — Manual Decision Only */}
      {activeAccountMatchPairKey && (
        <Suspense fallback={null}>
          <AccountMatchReviewModal />
        </Suspense>
      )}
    </div>
  );
};

export default function App() {
  const [printDocRoute] = useState<ParsedPrintDocRoute | null>(() => {
    if (typeof window === 'undefined') return null;
    return parsePrintDocRouteFromSearch(window.location.search);
  });

  const [verifyMarksheetParam] = useState<{
    active: boolean;
    id: string;
    query: MarksheetVerifyQuery | null;
  }>(() => {
    if (typeof window === 'undefined') return { active: false, id: '', query: null };
    const parsed = buildMarksheetVerifyQueryFromSearch(window.location.search);
    if (!parsed) return { active: false, id: '', query: null };
    return {
      active: true,
      id: parsed.resultId || parsed.studentId || '',
      query: parsed,
    };
  });

  const standaloneLanguage = useMemo<'en' | 'bn'>(() => {
    try {
      const saved = window.localStorage.getItem('ccs_language');
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  }, []);

  if (printDocRoute) {
    return (
      <ErrorBoundary>
        <Suspense
          fallback={
            <div className="min-h-dvh w-full bg-white flex flex-col items-center justify-center p-6 gap-2.5">
              <Loader2 className="w-8 h-8 animate-spin text-[#1877F2]" />
              <p className="text-xs font-bold text-[#65676B]">Preparing document...</p>
            </div>
          }
        >
          <StandalonePrintDocView route={printDocRoute} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (verifyMarksheetParam.active) {
    return (
      <ErrorBoundary>
        <Suspense
          fallback={
            <div className="min-h-dvh w-full bg-white flex flex-col items-center justify-center p-6 gap-2.5">
              <Loader2 className="w-8 h-8 animate-spin text-[#1877F2]" />
              <p className="text-xs font-bold text-[#65676B]">Loading verification...</p>
            </div>
          }
        >
          <MarksheetVerifyView
            resultId={verifyMarksheetParam.id}
            verifyQuery={verifyMarksheetParam.query}
            language={standaloneLanguage}
            isStandalone
          />
        </Suspense>
        <PdfPrintPreviewModal />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <SchoolProvider>
        <PortalShell />
        <PdfPrintPreviewModal />
      </SchoolProvider>
    </ErrorBoundary>
  );
}
