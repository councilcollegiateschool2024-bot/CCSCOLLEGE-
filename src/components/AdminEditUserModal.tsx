import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  CreditCard,
  Droplets,
  Eye,
  EyeOff,
  GraduationCap,
  ImagePlus,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Save,
  ShieldCheck,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasAddressData,
  normalizeStructuredAddress,
} from '../lib/bdLocations';
import { localizeClassName, localizeRole, tx } from '../lib/i18n';
import { buildStudentProfileEditDiff, canClassTeacherEditClass } from '../lib/adminApproval';
import { findLinkedStaffForUser } from '../lib/performance';
import {
  extractEducationYear,
  findDuplicateClassSessionRollStudent,
  findLinkedStudentsForProfile,
  formatDuplicateClassSessionRollError,
  formatTitleCaseName,
  hasNonEnglishNameChars,
  isImageFileCandidate,
  isValidEnglishName,
  optimizeProfilePhotoFile,
  parseSmartPhoneInput,
  PROFILE_PHOTO_HELPER_NOTE_BN,
  PROFILE_PHOTO_HELPER_NOTE_EN,
  toTitleCase,
} from '../lib/utils';
import {
  CLASS_LIST,
  COUNTRY_CODES,
  type StaffMember,
  type StructuredAddress,
  type StudentRecord,
  type TeacherClassSubjectAssignment,
  type UserProfile,
  type UserRole,
} from '../types';
import { AddressFieldsGroup } from './AddressFieldsGroup';
import {
  AssignedClassSubjectsEditor,
  deriveClassesAndSubjects,
  hydrateClassSubjectRows,
  sanitizeClassSubjectAssignments,
} from './AssignedClassSubjectsEditor';
import { detectHasOtherGuardian, OtherGuardianFields } from './OtherGuardianFields';
import { SignaturePad } from './SignaturePad';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const GENDER_OPTIONS = ['Male', 'Female', 'Other'] as const;
const DEFAULT_SCHOOL_ADDRESS = 'Council Bazar, Ranishankail, Thakurgaon';

interface AdminEditUserModalProps {
  user?: UserProfile | null;
  student?: StudentRecord | null;
  staffMember?: StaffMember | null;
  onClose: () => void;
}

export const AdminEditUserModal: React.FC<AdminEditUserModalProps> = ({
  user = null,
  student = null,
  staffMember = null,
  onClose,
}) => {
  const {
    effectiveRole,
    currentProfile,
    settings,
    markSystem,
    language,
    students,
    staff,
    updateUserAccount,
    updateStudent,
    updateStaff,
    saveSettings,
    submitAdminApprovalRequest,
    pushToast,
  } = useSchool();

  const canAssignClassTeacher = effectiveRole === 'headteacher' || effectiveRole === 'admin';

  const canManageDueFee = ['headteacher', 'admin', 'accountant'].includes(effectiveRole);

  const resolvedLinkedStudent = useMemo(() => {
    if (student) return { ...student };
    if (user && user.role === 'student') {
      const matched = findLinkedStudentsForProfile(user, students)[0] || null;
      return matched ? { ...matched } : null;
    }
    return null;
  }, [student, students, user]);

  const resolvedLinkedStaff = useMemo(() => {
    if (staffMember) return { ...staffMember };
    if (user && user.role !== 'student') {
      const matched = findLinkedStaffForUser(user, staff);
      return matched ? { ...matched } : null;
    }
    return null;
  }, [staff, staffMember, user]);

  const isTeacherStudentApprovalMode =
    effectiveRole === 'teacher' && Boolean(resolvedLinkedStudent) && !resolvedLinkedStaff;

  const isProtectedAdmin = Boolean(
    user &&
      (user.role === 'admin' ||
        user.isProtected ||
        user.id === 'core_admin_main' ||
        user.uid === 'core_admin_main')
  );
  const isResignedHeadteacher = Boolean(
    resolvedLinkedStaff &&
      (Boolean(resolvedLinkedStaff.resignationDate) || resolvedLinkedStaff.status === 'inactive')
  );
  const isProtectedHeadteacher = Boolean(
    user && user.role === 'headteacher' && user.status === 'approved' && !isResignedHeadteacher
  );
  const isRoleLocked = isProtectedAdmin || isProtectedHeadteacher;

  // Shared fields
  const [fullName, setFullName] = useState('');
  const [fullNameBn, setFullNameBn] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [fatherNameBn, setFatherNameBn] = useState('');
  const [motherName, setMotherName] = useState('');
  const [motherNameBn, setMotherNameBn] = useState('');
  const [hasOtherGuardian, setHasOtherGuardian] = useState(false);
  const [guardianName, setGuardianName] = useState('');
  const [guardianNameBn, setGuardianNameBn] = useState('');
  const [guardianRelation, setGuardianRelation] = useState('');
  const [guardianError, setGuardianError] = useState('');
  const [phoneCode, setPhoneCode] = useState('+880');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [presentAddress, setPresentAddress] = useState<StructuredAddress>(createEmptyAddress());
  const [permanentAddress, setPermanentAddress] = useState<StructuredAddress>(createEmptyAddress());
  const [sameAsPresentAddress, setSameAsPresentAddress] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [status, setStatus] = useState<'approved' | 'pending'>('approved');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Student-only fields
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [studentClass, setStudentClass] = useState<string>(CLASS_LIST[0]);
  const [studentSection, setStudentSection] = useState('A');
  const [studentRoll, setStudentRoll] = useState('');
  const [previousDueAmount, setPreviousDueAmount] = useState('');
  const [previousDueNote, setPreviousDueNote] = useState('');
  const [initialDueAmount, setInitialDueAmount] = useState(0);
  const [initialDueNote, setInitialDueNote] = useState('');

  // Teacher / Headteacher / Admin fields (NO Designation!)
  const [email, setEmail] = useState('');
  const [qualification, setQualification] = useState('');
  const [assignedClassSubjects, setAssignedClassSubjects] = useState<TeacherClassSubjectAssignment[]>([
    { className: '', subjectName: '' },
  ]);
  const [nidNumber, setNidNumber] = useState('');
  const [joiningDate, setJoiningDate] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [classTeacherDraft, setClassTeacherDraft] = useState<Record<string, string>>({});

  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const hydratedTargetKeyRef = useRef<string>('');

  const studentTargetSession = extractEducationYear(
    resolvedLinkedStudent?.session || settings.academicSession
  );

  const duplicateStudentRoll = useMemo(() => {
    const activeStudentMode =
      role === 'student' || (!user && Boolean(resolvedLinkedStudent));
    if (!activeStudentMode) return null;
    return findDuplicateClassSessionRollStudent(students, {
      className: studentClass,
      session: studentTargetSession,
      rollNumber: studentRoll,
      excludeStudentId: resolvedLinkedStudent?.id,
      defaultSession: settings.academicSession,
    });
  }, [
    resolvedLinkedStudent,
    role,
    settings.academicSession,
    studentClass,
    studentRoll,
    studentTargetSession,
    students,
    user,
  ]);

  useEffect(() => {
    const targetKey = `${user?.uid || user?.id || ''}::${resolvedLinkedStudent?.id || ''}::${resolvedLinkedStaff?.id || ''}`;
    if (hydratedTargetKeyRef.current === targetKey) {
      return;
    }
    hydratedTargetKeyRef.current = targetKey;

    const rawEmail =
      user?.email && !user.email.endsWith('@ccs.school')
        ? user.email
        : resolvedLinkedStaff?.email && !resolvedLinkedStaff.email.endsWith('@ccs.school')
          ? resolvedLinkedStaff.email
          : '';

    const inferredRole: UserRole =
      user?.role ||
      (resolvedLinkedStudent
        ? 'student'
        : (resolvedLinkedStaff?.roleType as UserRole) || 'teacher');

    // Prioritize the specific target record's own fields first so linked account fallbacks never bleed another person's identity
    const preferStudent = Boolean(resolvedLinkedStudent) && (Boolean(student) || inferredRole === 'student');
    const preferStaff = Boolean(resolvedLinkedStaff) && !preferStudent && (Boolean(staffMember) || inferredRole !== 'student');

    setFullName(
      preferStudent
        ? resolvedLinkedStudent?.fullName || user?.fullName || ''
        : preferStaff
          ? resolvedLinkedStaff?.fullName || user?.fullName || ''
          : user?.fullName || resolvedLinkedStudent?.fullName || resolvedLinkedStaff?.fullName || ''
    );
    setFullNameBn(
      preferStudent
        ? resolvedLinkedStudent?.fullNameBn || user?.fullNameBn || ''
        : preferStaff
          ? resolvedLinkedStaff?.fullNameBn || user?.fullNameBn || ''
          : user?.fullNameBn || resolvedLinkedStudent?.fullNameBn || resolvedLinkedStaff?.fullNameBn || ''
    );
    const initFather = preferStudent
      ? resolvedLinkedStudent?.fatherName || user?.fatherName || ''
      : user?.fatherName || resolvedLinkedStudent?.fatherName || resolvedLinkedStaff?.fatherName || '';
    const initFatherBn = preferStudent
      ? resolvedLinkedStudent?.fatherNameBn || user?.fatherNameBn || ''
      : user?.fatherNameBn ||
        resolvedLinkedStudent?.fatherNameBn ||
        resolvedLinkedStaff?.fatherNameBn ||
        '';
    const initMother = preferStudent
      ? resolvedLinkedStudent?.motherName || user?.motherName || ''
      : user?.motherName || resolvedLinkedStudent?.motherName || resolvedLinkedStaff?.motherName || '';
    const initMotherBn = preferStudent
      ? resolvedLinkedStudent?.motherNameBn || user?.motherNameBn || ''
      : user?.motherNameBn ||
        resolvedLinkedStudent?.motherNameBn ||
        resolvedLinkedStaff?.motherNameBn ||
        '';
    const initGuardianName = preferStudent
      ? resolvedLinkedStudent?.guardianName || user?.guardianName || ''
      : user?.guardianName ||
        resolvedLinkedStudent?.guardianName ||
        resolvedLinkedStaff?.guardianName ||
        '';
    const initGuardianNameBn = preferStudent
      ? resolvedLinkedStudent?.guardianNameBn || user?.guardianNameBn || ''
      : user?.guardianNameBn ||
        resolvedLinkedStudent?.guardianNameBn ||
        resolvedLinkedStaff?.guardianNameBn ||
        '';
    const initGuardianType = preferStudent
      ? resolvedLinkedStudent?.guardianType || user?.guardianType || ''
      : user?.guardianType ||
        resolvedLinkedStudent?.guardianType ||
        resolvedLinkedStaff?.guardianType ||
        '';
    const initGuardianRelation = preferStudent
      ? resolvedLinkedStudent?.guardianRelation || user?.guardianRelation || ''
      : user?.guardianRelation ||
        resolvedLinkedStudent?.guardianRelation ||
        resolvedLinkedStaff?.guardianRelation ||
        '';
    const initialHasOther = detectHasOtherGuardian({
      guardianType: initGuardianType,
      guardianName: initGuardianName,
      guardianNameBn: initGuardianNameBn,
      fatherName: initFather,
    });

    setFatherName(initFather);
    setFatherNameBn(initFatherBn);
    setMotherName(initMother);
    setMotherNameBn(initMotherBn);
    setHasOtherGuardian(initialHasOther);
    setGuardianName(initialHasOther ? initGuardianName : '');
    setGuardianNameBn(initialHasOther ? initGuardianNameBn : '');
    setGuardianRelation(initialHasOther ? initGuardianRelation : '');
    setGuardianError('');

    setPhoneCode(
      preferStudent
        ? resolvedLinkedStudent?.phoneCode || user?.phoneCode || '+880'
        : preferStaff
          ? resolvedLinkedStaff?.phoneCode || user?.phoneCode || '+880'
          : user?.phoneCode || resolvedLinkedStudent?.phoneCode || resolvedLinkedStaff?.phoneCode || '+880'
    );
    setPhoneNumber(
      preferStudent
        ? resolvedLinkedStudent?.phoneNumber || user?.phoneNumber || ''
        : preferStaff
          ? resolvedLinkedStaff?.phoneNumber || user?.phoneNumber || ''
          : user?.phoneNumber ||
            resolvedLinkedStudent?.phoneNumber ||
            resolvedLinkedStaff?.phoneNumber ||
            ''
    );
    setBloodGroup(
      preferStudent
        ? resolvedLinkedStudent?.bloodGroup || user?.bloodGroup || ''
        : user?.bloodGroup || resolvedLinkedStudent?.bloodGroup || resolvedLinkedStaff?.bloodGroup || ''
    );
    const sourcePresent = preferStudent
      ? resolvedLinkedStudent?.presentAddress || user?.presentAddress
      : user?.presentAddress ||
        resolvedLinkedStudent?.presentAddress ||
        resolvedLinkedStaff?.presentAddress;
    const sourcePermanent = preferStudent
      ? resolvedLinkedStudent?.permanentAddress || user?.permanentAddress
      : user?.permanentAddress ||
        resolvedLinkedStudent?.permanentAddress ||
        resolvedLinkedStaff?.permanentAddress;
    const nextPresent = normalizeStructuredAddress(sourcePresent);
    const nextSame = Boolean(
      preferStudent
        ? resolvedLinkedStudent?.sameAsPresentAddress ?? user?.sameAsPresentAddress ?? false
        : user?.sameAsPresentAddress ??
          resolvedLinkedStudent?.sameAsPresentAddress ??
          resolvedLinkedStaff?.sameAsPresentAddress ??
          false
    );
    setPresentAddress(nextPresent);
    setSameAsPresentAddress(nextSame);
    setPermanentAddress(nextSame ? nextPresent : normalizeStructuredAddress(sourcePermanent));
    setAvatarUrl(
      preferStudent
        ? resolvedLinkedStudent?.avatarUrl || user?.avatarUrl || ''
        : user?.avatarUrl || resolvedLinkedStudent?.avatarUrl || resolvedLinkedStaff?.avatarUrl || ''
    );
    setRole(inferredRole);
    setStatus(user?.status || 'approved');

    // Student fields
    setDateOfBirth(
      preferStudent
        ? resolvedLinkedStudent?.dateOfBirth || user?.dateOfBirth || ''
        : user?.dateOfBirth || resolvedLinkedStudent?.dateOfBirth || ''
    );
    setGender(
      preferStudent
        ? resolvedLinkedStudent?.gender || user?.gender || ''
        : user?.gender || resolvedLinkedStudent?.gender || ''
    );
    setStudentClass(
      preferStudent
        ? resolvedLinkedStudent?.className || user?.studentClass || CLASS_LIST[0]
        : user?.studentClass || resolvedLinkedStudent?.className || CLASS_LIST[0]
    );
    setStudentSection(resolvedLinkedStudent?.section || 'A');
    setStudentRoll(
      preferStudent
        ? resolvedLinkedStudent?.rollNumber || user?.studentRoll || ''
        : user?.studentRoll || resolvedLinkedStudent?.rollNumber || ''
    );

    const targetEduYear = extractEducationYear(
      resolvedLinkedStudent?.session || settings.academicSession
    );
    const activeYearDues = (resolvedLinkedStudent?.extraDues || []).filter(
      (d) => !d.educationYear || extractEducationYear(d.educationYear) === targetEduYear
    );
    const existingDueTotal = activeYearDues.reduce(
      (sum, d) => sum + Math.max(0, Number(d.amount) || 0),
      0
    );
    const existingDueNote =
      activeYearDues.length === 1
        ? String(activeYearDues[0].note || '')
        : activeYearDues.length > 1
          ? activeYearDues.map((d) => d.note).filter(Boolean).join('; ').slice(0, 160)
          : '';
    setPreviousDueAmount(existingDueTotal > 0 ? String(existingDueTotal) : '');
    setPreviousDueNote(existingDueNote);
    setInitialDueAmount(existingDueTotal);
    setInitialDueNote(existingDueNote);

    // Teacher / Headteacher / Admin fields
    setEmail(rawEmail);
    setQualification(user?.qualification || resolvedLinkedStaff?.qualification || '');
    setAssignedClassSubjects(
      hydrateClassSubjectRows(
        user?.assignedClassSubjects,
        resolvedLinkedStaff?.assignedClassSubjects
      )
    );
    setNidNumber(resolvedLinkedStaff?.nidNumber || user?.nidNumber || '');
    setJoiningDate(resolvedLinkedStaff?.joiningDate || user?.joiningDate || '');
    setSignatureDataUrl(resolvedLinkedStaff?.signatureDataUrl || user?.signatureDataUrl || '');

    // Hydrate current Class Teacher assignments for this teacher
    const initCt: Record<string, string> = {};
    if (settings.classTeachers && (resolvedLinkedStaff?.id || user?.uid)) {
      for (const [cls, ct] of Object.entries(settings.classTeachers)) {
        if (!ct) continue;
        if (
          (resolvedLinkedStaff?.id && ct.staffId === resolvedLinkedStaff.id) ||
          (user?.uid && ct.userId === user.uid)
        ) {
          initCt[cls] = ct.section || '';
        }
      }
    }
    setClassTeacherDraft(initCt);

    setNewPassword('');
    setShowPassword(false);
    setPhotoFeedback(null);
    setSaveError('');
    setSaveSuccess('');
  }, [resolvedLinkedStaff, resolvedLinkedStudent, settings.academicSession, settings.classTeachers, user]);

  const isStudentMode = role === 'student' || (!user && Boolean(resolvedLinkedStudent));

  const photoGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const photoCameraInputRef = useRef<HTMLInputElement | null>(null);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    if (!isImageFileCandidate(file)) {
      const msg = tx(
        language,
        'Photo rejected: Unsupported file format. Please choose an image from your gallery or camera.',
        'ছবি গৃহীত হয়নি: ফরম্যাট সমর্থিত নয়। অনুগ্রহ করে গ্যালারি বা ক্যামেরা থেকে সঠিক ছবি নির্বাচন করুন।'
      );
      setPhotoFeedback({ type: 'error', text: msg });
      pushToast('error', msg);
      inputEl.value = '';
      return;
    }
    setPhotoFeedback(null);
    setSaveError('');
    setSaveSuccess('');
    const targetStudentId = resolvedLinkedStudent?.id || '';
    const targetStaffId = resolvedLinkedStaff?.id || '';
    const targetUserId = user?.uid || user?.id || '';
    setProcessingPhoto(true);
    try {
      const optimized = await optimizeProfilePhotoFile(file);
      // Immediate preview
      setAvatarUrl(optimized);
      const isDirectEditor = effectiveRole === 'headteacher' || effectiveRole === 'admin';
      if (isDirectEditor && isStudentMode && targetStudentId) {
        // Strictly update ONLY this single student record by unique student.id
        await updateStudent(targetStudentId, { avatarUrl: optimized, photoDataUrl: optimized });
      } else if (isDirectEditor && !isStudentMode && targetStaffId) {
        // Strictly update ONLY this single staff record by unique staff.id
        await updateStaff(targetStaffId, { avatarUrl: optimized, photoDataUrl: optimized });
      } else if (isDirectEditor && targetUserId) {
        await updateUserAccount(targetUserId, { avatarUrl: optimized, photoDataUrl: optimized });
        pushToast('success', tx(language, 'Profile photo updated', 'প্রোফাইল ছবি আপডেট হয়েছে'));
      } else {
        pushToast(
          'success',
          tx(language, 'Profile photo updated', 'প্রোফাইল ছবি আপডেট হয়েছে')
        );
      }
      setPhotoFeedback({
        type: 'success',
        text: tx(
          language,
          'Profile photo updated (300×300 px JPEG, under 60 KB).',
          'প্রোফাইল ছবি আপডেট হয়েছে (৩০০×৩০০ পিক্সেল JPEG, ৬০ KB-এর নিচে)।'
        ),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(
              language,
              'Unable to process or save photo. Please choose another image.',
              'ছবি প্রক্রিয়াকরণ বা সংরক্ষণ করা যায়নি। অনুগ্রহ করে অন্য ছবি নির্বাচন করুন।'
            );
      setPhotoFeedback({ type: 'error', text: msg });
      pushToast('error', msg);
    } finally {
      setProcessingPhoto(false);
      inputEl.value = '';
    }
  };

  const handlePhoneChange = (rawVal: string) => {
    const parsed = parseSmartPhoneInput(rawVal, phoneCode);
    setPhoneCode(parsed.phoneCode);
    setPhoneNumber(parsed.phoneNumber);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError('');
    setSaveSuccess('');
    setGuardianError('');

    const trimmedName = toTitleCase(fullName);
    if (!isValidEnglishName(trimmedName)) {
      setSaveError(
        tx(
          language,
          'Full Name must be written in English letters only (A-Z, spaces, dots, or hyphens).',
          'পূর্ণ নাম শুধুমাত্র ইংরেজি অক্ষরে (A-Z) লিখতে হবে।'
        )
      );
      return;
    }

    const normalizedFather = toTitleCase(fatherName);
    const normalizedMother = toTitleCase(motherName);
    const normalizedGuardian = hasOtherGuardian ? formatTitleCaseName(guardianName) : '';
    const cleanedGuardianBn = hasOtherGuardian ? guardianNameBn.trim() : '';
    const cleanedGuardianRelation = hasOtherGuardian ? guardianRelation.trim() : '';

    if (hasOtherGuardian && !normalizedGuardian) {
      const msg = "Please enter the Other Guardian's name";
      setGuardianError(msg);
      setSaveError(msg);
      pushToast('error', msg);
      return;
    }

    const trimmedEmail = email.trim();
    if (!isStudentMode && trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setSaveError(
        tx(language, 'Please enter a valid email address.', 'অনুগ্রহ করে সঠিক ইমেইল ঠিকানা দিন।')
      );
      return;
    }

    const trimmedPassword = newPassword.trim();
    if (trimmedPassword && trimmedPassword.length < 6) {
      setSaveError(
        tx(
          language,
          'New password must be at least 6 characters long.',
          'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
        )
      );
      return;
    }

    const cleanedAssignments = sanitizeClassSubjectAssignments(assignedClassSubjects);
    const { assignedClasses: derivedClasses, subjects: derivedSubjects } =
      deriveClassesAndSubjects(cleanedAssignments);
    const resolvedPermanent = sameAsPresentAddress ? presentAddress : permanentAddress;
    const resolvedAddressString =
      formatStructuredAddress(presentAddress) ||
      user?.address ||
      resolvedLinkedStudent?.address ||
      resolvedLinkedStaff?.address ||
      DEFAULT_SCHOOL_ADDRESS;
    const structuredAddressPayload = {
      address: resolvedAddressString,
      presentAddress: hasAddressData(presentAddress) ? presentAddress : undefined,
      permanentAddress: hasAddressData(resolvedPermanent) ? resolvedPermanent : undefined,
      sameAsPresentAddress,
    };

    const parsedCustomDue = Math.max(
      0,
      Math.min(1000000, Math.round(Number(String(previousDueAmount).trim()) || 0))
    );
    const cleanedDueNote =
      previousDueNote.trim().slice(0, 160) || 'Previous / Custom Due Fee';
    const dueFeeChanged =
      canManageDueFee &&
      Boolean(resolvedLinkedStudent) &&
      (parsedCustomDue !== initialDueAmount ||
        (parsedCustomDue > 0 && previousDueNote.trim() !== initialDueNote.trim()));

    const buildUpdatedExtraDues = () => {
      if (!resolvedLinkedStudent) return undefined;
      const targetEduYear = extractEducationYear(
        resolvedLinkedStudent.session || settings.academicSession
      );
      const otherYearDues = (resolvedLinkedStudent.extraDues || []).filter(
        (d) => d.educationYear && extractEducationYear(d.educationYear) !== targetEduYear
      );
      if (parsedCustomDue <= 0) {
        return otherYearDues;
      }
      const existingPrimary = (resolvedLinkedStudent.extraDues || []).find(
        (d) => !d.educationYear || extractEducationYear(d.educationYear) === targetEduYear
      );
      return [
        ...otherYearDues,
        {
          id: existingPrimary?.id || `due_${Date.now().toString(36)}`,
          amount: parsedCustomDue,
          note: cleanedDueNote,
          educationYear: targetEduYear,
          addedAt: existingPrimary?.addedAt || new Date().toISOString(),
          ...(existingPrimary?.addedBy ? { addedBy: existingPrimary.addedBy } : {}),
          ...(existingPrimary?.addedByName ? { addedByName: existingPrimary.addedByName } : {}),
        },
      ];
    };

    const resolvedGuardianPayload = hasOtherGuardian
      ? {
          guardianType: 'other' as const,
          guardianName: normalizedGuardian,
          guardianNameBn: cleanedGuardianBn,
          guardianRelation: cleanedGuardianRelation,
        }
      : {
          guardianType: '' as const,
          guardianName: isStudentMode ? normalizedFather || trimmedName : '',
          guardianNameBn: '',
          guardianRelation: '',
        };

    if (isStudentMode && duplicateStudentRoll) {
      setSaveError(
        formatDuplicateClassSessionRollError(
          studentRoll.trim(),
          studentClass.trim(),
          studentTargetSession,
          language
        )
      );
      return;
    }

    setSaving(true);
    try {
      if (isTeacherStudentApprovalMode && resolvedLinkedStudent) {
        if (!canClassTeacherEditClass(resolvedLinkedStudent.className, currentProfile, staff, settings)) {
          throw new Error(
            tx(
              language,
              'Only the assigned Class Teacher can request edits for students in this class.',
              'শুধুমাত্র নির্ধারিত শ্রেণি শিক্ষক তাঁর শ্রেণির শিক্ষার্থীদের প্রোফাইল পরিবর্তনের অনুরোধ পাঠাতে পারবেন।'
            )
          );
        }
        const proposedPatch: Partial<StudentRecord> = {
          fullName: trimmedName,
          fullNameBn: fullNameBn.trim(),
          fatherName: normalizedFather,
          fatherNameBn: fatherNameBn.trim(),
          motherName: normalizedMother,
          motherNameBn: motherNameBn.trim(),
          ...resolvedGuardianPayload,
          dateOfBirth: dateOfBirth.trim(),
          gender: gender.trim(),
          className: resolvedLinkedStudent.className,
          section: studentSection.trim() || resolvedLinkedStudent.section || 'A',
          rollNumber: studentRoll.trim() || resolvedLinkedStudent.rollNumber,
          phoneCode,
          phoneNumber: phoneNumber.trim(),
          bloodGroup: bloodGroup.trim(),
          ...structuredAddressPayload,
          avatarUrl,
        };
        const { changedFields, previousSnapshot, proposedPatch: cleanPatch } =
          buildStudentProfileEditDiff(resolvedLinkedStudent, proposedPatch);
        if (changedFields.length === 0) {
          setSaveError(
            tx(language, 'No changes detected on this student profile.', 'প্রোফাইলে কোনো পরিবর্তন পাওয়া যায়নি।')
          );
          setSaving(false);
          return;
        }
        const fieldSummary = changedFields
          .slice(0, 4)
          .map((c) => (language === 'bn' ? c.labelBn : c.label))
          .join(', ');
        const details =
          language === 'bn'
            ? `শিক্ষার্থী: ${resolvedLinkedStudent.fullNameBn || resolvedLinkedStudent.fullName} · ${localizeClassName(resolvedLinkedStudent.className, 'bn')} · রোল ${resolvedLinkedStudent.rollNumber} — পরিবর্তিত তথ্য (${changedFields.length}টি): ${fieldSummary}${changedFields.length > 4 ? '...' : ''}`
            : `Student: ${resolvedLinkedStudent.fullName} · ${resolvedLinkedStudent.className} · Roll ${resolvedLinkedStudent.rollNumber} — ${changedFields.length} field(s) requested: ${fieldSummary}${changedFields.length > 4 ? '...' : ''}`;
        await submitAdminApprovalRequest({
          actionType: 'EDIT_STUDENT_PROFILE',
          targetId: resolvedLinkedStudent.id,
          details,
          payload: {
            kind: 'EDIT_STUDENT_PROFILE',
            studentId: resolvedLinkedStudent.id,
            studentName: resolvedLinkedStudent.fullName,
            studentNameBn: resolvedLinkedStudent.fullNameBn,
            className: resolvedLinkedStudent.className,
            rollNumber: resolvedLinkedStudent.rollNumber,
            previousSnapshot,
            proposedPatch: cleanPatch,
            changedFields,
          },
        });
        setSaveSuccess(
          tx(
            language,
            'Edit request sent to Headteacher for approval. Student profile will update once approved.',
            'পরিবর্তনের অনুরোধ প্রধান শিক্ষকের অনুমোদনের জন্য পাঠানো হয়েছে। অনুমোদনের পর তথ্য আপডেট হবে।'
          )
        );
        setTimeout(() => {
          onClose();
        }, 900);
        return;
      }

      if (isStudentMode && resolvedLinkedStudent) {
        // Always update student records strictly by unique student.id first (never by phone number)
        await updateStudent(resolvedLinkedStudent.id, {
          fullName: trimmedName,
          fullNameBn: fullNameBn.trim(),
          fatherName: normalizedFather,
          fatherNameBn: fatherNameBn.trim(),
          motherName: normalizedMother,
          motherNameBn: motherNameBn.trim(),
          ...resolvedGuardianPayload,
          dateOfBirth: dateOfBirth.trim(),
          gender: gender.trim(),
          className: studentClass.trim() || resolvedLinkedStudent.className,
          section: studentSection.trim() || resolvedLinkedStudent.section || 'A',
          rollNumber: studentRoll.trim() || resolvedLinkedStudent.rollNumber,
          phoneCode,
          phoneNumber: phoneNumber.trim(),
          bloodGroup: bloodGroup.trim(),
          ...structuredAddressPayload,
          avatarUrl,
          photoDataUrl: avatarUrl,
          ...(dueFeeChanged ? { extraDues: buildUpdatedExtraDues() } : {}),
        });
        // If a strictly 1:1 linked login account also has role/status/password changes, update ONLY that uid
        const expectedStuUid = `usr_stu_${String(resolvedLinkedStudent.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
        const isStrict1to1User = Boolean(
          user &&
            user.role === 'student' &&
            (user.linkedStudentId === resolvedLinkedStudent.id ||
              user.uid === expectedStuUid ||
              user.id === expectedStuUid)
        );
        const nextRole = isRoleLocked && user ? user.role : role;
        const nextStatus = isRoleLocked ? 'approved' : status;
        const needsAccountUpdate =
          isStrict1to1User &&
          user &&
          (Boolean(trimmedPassword) || nextRole !== user.role || nextStatus !== user.status);
        if (needsAccountUpdate && user) {
          await updateUserAccount(user.uid || user.id, {
            linkedStudentId: resolvedLinkedStudent.id,
            role: nextRole,
            status: nextStatus,
            ...(trimmedPassword ? { newPassword: trimmedPassword } : {}),
          });
        }
      } else if (!isStudentMode && resolvedLinkedStaff) {
        // Always update teacher/staff records strictly by unique staff.id first
        const selectedCtClasses = canAssignClassTeacher ? Object.keys(classTeacherDraft) : [];
        const mergedAssignedClasses = Array.from(new Set([...derivedClasses, ...selectedCtClasses]));
        await updateStaff(resolvedLinkedStaff.id, {
          fullName: trimmedName,
          fullNameBn: fullNameBn.trim(),
          fatherName: normalizedFather,
          fatherNameBn: fatherNameBn.trim(),
          motherName: normalizedMother,
          motherNameBn: motherNameBn.trim(),
          ...resolvedGuardianPayload,
          designation: '',
          qualification: qualification.trim(),
          assignedClassSubjects: cleanedAssignments,
          assignedClasses: mergedAssignedClasses,
          subjects: derivedSubjects,
          nidNumber: nidNumber.trim(),
          joiningDate: joiningDate.trim(),
          phoneCode,
          phoneNumber: phoneNumber.trim(),
          email: trimmedEmail,
          bloodGroup: bloodGroup.trim(),
          ...structuredAddressPayload,
          avatarUrl,
          photoDataUrl: avatarUrl,
          signatureDataUrl,
        });

        // Update linked user account role/status/password if present and changed
        if (user) {
          const nextRole = isRoleLocked ? user.role : role;
          const nextStatus = isRoleLocked ? 'approved' : status;
          if (Boolean(trimmedPassword) || nextRole !== user.role || nextStatus !== user.status) {
            await updateUserAccount(user.uid || user.id, {
              role: nextRole,
              status: nextStatus,
              ...(trimmedPassword ? { newPassword: trimmedPassword } : {}),
            });
          }
        }

        // Sync Class Teacher assignments if Headteacher / Admin
        if (canAssignClassTeacher) {
          const nextCt = { ...(settings.classTeachers || {}) };
          for (const [cls, ct] of Object.entries(nextCt)) {
            if (!ct) continue;
            const belongs =
              ct.staffId === resolvedLinkedStaff.id || (user?.uid && ct.userId === user.uid);
            if (belongs && !(cls in classTeacherDraft)) {
              delete nextCt[cls];
            }
          }
          for (const [cls, sec] of Object.entries(classTeacherDraft)) {
            nextCt[cls] = {
              staffId: resolvedLinkedStaff.id,
              userId: user?.uid || '',
              name: trimmedName,
              nameBn: fullNameBn.trim(),
              phone: phoneNumber.trim()
                ? `${phoneCode}${phoneNumber.trim().replace(/^0+/, '')}`
                : resolvedLinkedStaff.normalizedPhone || '',
              ...(sec.trim() ? { section: sec.trim() } : {}),
            };
          }
          await saveSettings({ classTeachers: nextCt });
        }
      } else if (user) {
        if (isStudentMode) {
          await updateUserAccount(user.uid || user.id, {
            ...(user.linkedStudentId ? { linkedStudentId: user.linkedStudentId } : {}),
            fullName: trimmedName,
            fullNameBn: fullNameBn.trim(),
            fatherName: normalizedFather,
            fatherNameBn: fatherNameBn.trim(),
            motherName: normalizedMother,
            motherNameBn: motherNameBn.trim(),
            ...resolvedGuardianPayload,
            dateOfBirth: dateOfBirth.trim(),
            gender: gender.trim(),
            phoneCode,
            phoneNumber: phoneNumber.trim(),
            bloodGroup: bloodGroup.trim(),
            role: isRoleLocked ? user.role : role,
            status: isRoleLocked ? 'approved' : status,
            studentClass: studentClass.trim(),
            studentRoll: studentRoll.trim(),
            ...structuredAddressPayload,
            avatarUrl,
            ...(trimmedPassword ? { newPassword: trimmedPassword } : {}),
          });
        } else {
          await updateUserAccount(user.uid || user.id, {
            fullName: trimmedName,
            fullNameBn: fullNameBn.trim(),
            fatherName: normalizedFather,
            fatherNameBn: fatherNameBn.trim(),
            motherName: normalizedMother,
            motherNameBn: motherNameBn.trim(),
            ...resolvedGuardianPayload,
            phoneCode,
            phoneNumber: phoneNumber.trim(),
            ...(trimmedEmail ? { email: trimmedEmail } : {}),
            bloodGroup: bloodGroup.trim(),
            role: isRoleLocked ? user.role : role,
            status: isRoleLocked ? 'approved' : status,
            designation: '',
            qualification: qualification.trim(),
            assignedClassSubjects: cleanedAssignments,
            assignedClasses: derivedClasses,
            subjects: derivedSubjects,
            nidNumber: nidNumber.trim(),
            joiningDate: joiningDate.trim(),
            ...structuredAddressPayload,
            avatarUrl,
            signatureDataUrl,
            ...(trimmedPassword ? { newPassword: trimmedPassword } : {}),
          });
        }
      }

      setSaveSuccess(
        tx(
          language,
          'Photo/Signature & Profile saved!',
          'ছবি/স্বাক্ষর ও প্রোফাইল সফলভাবে সংরক্ষিত হয়েছে!'
        )
      );
      setNewPassword('');
      setTimeout(() => {
        onClose();
      }, 650);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to save profile changes.', 'প্রোফাইল সংরক্ষণ করা যায়নি।');
      setSaveError(msg);
      pushToast('error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/65 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-[#F0F2F5] rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-white border-b border-[#E4E6EB] rounded-t-2xl px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                {isStudentMode
                  ? tx(language, 'Edit Student Profile', 'শিক্ষার্থীর প্রোফাইল সম্পাদনা')
                  : tx(language, 'Edit Faculty / Admin Profile', 'শিক্ষক / অ্যাডমিন প্রোফাইল সম্পাদনা')}
              </h2>
              <p className="text-[11px] text-[#65676B] truncate">
                {fullName || localizeRole(role, language)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1 shrink-0"
          >
            <X className="w-4 h-4" />
            {tx(language, 'Close', 'বন্ধ করুন')}
          </button>
        </div>

        {/* Scrollable Edit Form */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-contain p-3.5 sm:p-5 pb-[110px] space-y-3.5 rounded-b-2xl"
        >
          {/* Profile Photo Picker (Web + Capacitor Android WebView Safe) */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#050505]">
                {tx(language, 'Profile Photo', 'প্রোফাইল ছবি')}
              </p>
              <span className="text-[11px] text-[#65676B]">
                {tx(language, 'Syncs to Directory, ID Card & MarkSheet', 'তালিকা, আইডি কার্ড ও মার্কশিটে যুক্ত হবে')}
              </span>
            </div>

            <div className="flex items-center gap-3.5 flex-wrap">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={fullName || 'Profile'}
                  referrerPolicy="no-referrer"
                  className="w-18 h-18 rounded-2xl object-cover border-2 border-[#1877F2]/30 shrink-0"
                />
              ) : (
                <div className="w-18 h-18 rounded-2xl bg-[#1877F2] text-white flex items-center justify-center text-2xl font-extrabold shrink-0">
                  {(fullName || 'U').charAt(0).toUpperCase()}
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                <input
                  ref={photoGalleryInputRef}
                  type="file"
                  accept="image/*"
                  disabled={processingPhoto}
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
                <input
                  ref={photoCameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  disabled={processingPhoto}
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={processingPhoto}
                  onClick={() => photoGalleryInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                >
                  {processingPhoto ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <ImagePlus className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {processingPhoto
                      ? tx(language, 'Compressing...', 'প্রক্রিয়াকরণ হচ্ছে...')
                      : avatarUrl
                        ? tx(language, 'Change Photo', 'ছবি পরিবর্তন')
                        : tx(language, 'Upload Photo', 'ছবি আপলোড')}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={processingPhoto}
                  onClick={() => photoCameraInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                >
                  <Camera className="w-4 h-4 text-[#65676B] shrink-0" />
                  <span>{tx(language, 'Camera', 'ক্যামেরা')}</span>
                </button>

                {avatarUrl && (
                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={async () => {
                      setAvatarUrl('');
                      setPhotoFeedback(null);
                      const isDirectEditor =
                        effectiveRole === 'headteacher' || effectiveRole === 'admin';
                      if (isDirectEditor && isStudentMode && resolvedLinkedStudent?.id) {
                        await updateStudent(resolvedLinkedStudent.id, { avatarUrl: '' }).catch(() => {});
                      } else if (isDirectEditor && user?.uid) {
                        await updateUserAccount(user.uid || user.id, { avatarUrl: '' }).catch(() => {});
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-bold text-[#E41E3F] inline-flex items-center gap-1 transition-colors disabled:opacity-60"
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

            {photoFeedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-semibold flex items-center gap-2 ${
                  photoFeedback.type === 'success'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border border-rose-200 text-rose-700'
                }`}
              >
                {photoFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{photoFeedback.text}</span>
              </div>
            )}
          </div>

          {/* Class Teacher Approval Notice Banner */}
          {isTeacherStudentApprovalMode && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-950">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <p className="font-semibold leading-relaxed">
                {tx(
                  language,
                  `Class Teacher Edit Mode: Any additions, updates, or removals you submit will be sent to Headteacher (${settings.headteacherName || 'Md. Sohel Rana'}) for approval and will not apply until approved.`,
                  `শ্রেণি শিক্ষক সম্পাদনা মোড: আপনার করা কোনো পরিবর্তন, সংযোজন বা মুছে ফেলা সরাসরি কার্যকর হবে না। এটি প্রধান শিক্ষক (${settings.headteacherNameBn || settings.headteacherName || 'মোঃ সোহেল রানা'})-এর অনুমোদনের জন্য পাঠানো হবে।`
                )}
              </p>
            </div>
          )}

          {/* Role & Account Status (when editing a User Account by Admin/Headteacher) */}
          {user && !isTeacherStudentApprovalMode && (
            <div className="bg-white rounded-xl border border-[#E4E6EB] p-3.5 space-y-3">
              <h3 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Account Role & Status', 'অ্যাকাউন্ট ভূমিকা ও স্ট্যাটাস')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Account Role', 'অ্যাকাউন্ট ভূমিকা')}
                  </label>
                  <select
                    disabled={isRoleLocked}
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="student">{localizeRole('student', language)}</option>
                    <option value="teacher">{localizeRole('teacher', language)}</option>
                    {(isProtectedHeadteacher || user.role === 'headteacher') && (
                      <option value="headteacher">{localizeRole('headteacher', language)}</option>
                    )}
                    {(isProtectedAdmin || user.role === 'admin') && (
                      <option value="admin">{localizeRole('admin', language)}</option>
                    )}
                    <option value="assistant_headteacher">
                      {localizeRole('assistant_headteacher', language)}
                    </option>
                    <option value="staff">{localizeRole('staff', language)}</option>
                    <option value="accountant">{localizeRole('accountant', language)}</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Account Status', 'অ্যাকাউন্ট স্ট্যাটাস')}
                  </label>
                  <select
                    disabled={isRoleLocked}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'approved' | 'pending')}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="approved">{tx(language, 'Approved (Active)', 'অনুমোদিত (সক্রিয়)')}</option>
                    <option value="pending">{tx(language, 'Pending Approval', 'অনুমোদন অপেক্ষমাণ')}</option>
                  </select>
                </div>
              </div>
              {isRoleLocked && (
                <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  {isProtectedAdmin
                    ? tx(language, 'Admin role is permanent and locked against modification.', 'অ্যাডমিন ভূমিকা স্থায়ী এবং পরিবর্তন থেকে সুরক্ষিত।')
                    : tx(language, 'Active Headteacher role is protected. Use Settings -> Roles & Account Approvals if a Headteacher resigns.', 'সক্রিয় প্রধান শিক্ষকের ভূমিকা সুরক্ষিত। পদত্যাগের ক্ষেত্রে Settings -> Roles & Account Approvals ব্যবহার করুন।')}
                </p>
              )}
            </div>
          )}

          {/* STRICTLY ROLE-SPECIFIC PROFILE FIELDS */}
          {isStudentMode ? (
            <div className="bg-white rounded-xl border border-[#E4E6EB] p-3.5 space-y-3">
              <h3 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                <User className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Student Profile Details', 'শিক্ষার্থীর প্রোফাইল তথ্য')}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    Name (English) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={fullName}
                    onChange={(e) =>
                      setFullName(formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }))
                    }
                    onBlur={() => setFullName((prev) => formatTitleCaseName(prev))}
                    className={`mt-1 w-full h-10 px-3 rounded-xl text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 ${
                      hasNonEnglishNameChars(fullName)
                        ? 'bg-red-50 border border-red-400 focus:ring-red-500'
                        : 'bg-[#F0F2F5] focus:ring-[#1877F2]'
                    }`}
                  />
                  {hasNonEnglishNameChars(fullName) && (
                    <p className="text-[11px] font-semibold text-red-600 mt-1">
                      {tx(language, 'Use English letters (A-Z) only.', 'শুধুমাত্র ইংরেজি অক্ষর (A-Z) ব্যবহার করুন।')}
                    </p>
                  )}
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    নাম (বাংলায় / Bangla Name)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={fullNameBn}
                    onChange={(e) => setFullNameBn(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    Father&apos;s Name (English)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={fatherName}
                    onChange={(e) =>
                      setFatherName(formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }))
                    }
                    onBlur={() => setFatherName((prev) => formatTitleCaseName(prev))}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    পিতার নাম (বাংলায় / Father&apos;s Name in Bangla)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={fatherNameBn}
                    onChange={(e) => setFatherNameBn(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <OtherGuardianFields
                  idPrefix="admin-student-guardian"
                  compact
                  checked={hasOtherGuardian}
                  onCheckedChange={(next) => {
                    setHasOtherGuardian(next);
                    if (!next) setGuardianError('');
                  }}
                  guardianName={guardianName}
                  onGuardianNameChange={(val) => {
                    setGuardianName(val);
                    if (guardianError) setGuardianError('');
                  }}
                  guardianNameBn={guardianNameBn}
                  onGuardianNameBnChange={setGuardianNameBn}
                  guardianRelation={guardianRelation}
                  onGuardianRelationChange={setGuardianRelation}
                  error={guardianError}
                />

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    Mother&apos;s Name (English)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={motherName}
                    onChange={(e) =>
                      setMotherName(formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }))
                    }
                    onBlur={() => setMotherName((prev) => formatTitleCaseName(prev))}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    মাতার নাম (বাংলায় / Mother&apos;s Name in Bangla)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={motherNameBn}
                    onChange={(e) => setMotherNameBn(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-[#1877F2]" />
                    {tx(language, 'Date of Birth', 'জন্ম তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Gender', 'লিঙ্গ')}
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="">{tx(language, 'Select Gender', 'নির্বাচন করুন')}</option>
                    {GENDER_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-rose-600" />
                    {tx(language, 'Blood Group', 'রক্তের গ্রুপ')}
                  </label>
                  <select
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="">{tx(language, 'Select Blood Group', 'নির্বাচন করুন')}</option>
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Class (Play to Five), Section & Roll Number */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Class (Play–Five)', 'শ্রেণি (প্লে–পঞ্চম)')}
                  </label>
                  <select
                    disabled={isTeacherStudentApprovalMode}
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    {CLASS_LIST.map((cls) => (
                      <option key={cls} value={cls}>
                        {localizeClassName(cls, language)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Section', 'শাখা')}
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={studentSection}
                    onChange={(e) => setStudentSection(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Roll Number', 'রোল নম্বর')}
                  </label>
                  <input
                    type="text"
                    maxLength={30}
                    value={studentRoll}
                    onChange={(e) => {
                      setStudentRoll(e.target.value);
                      if (saveError) setSaveError('');
                    }}
                    className={`mt-1 w-full h-10 px-3 rounded-xl text-sm font-mono-num focus:outline-none focus:ring-2 ${
                      duplicateStudentRoll
                        ? 'bg-rose-50 border-2 border-rose-500 text-rose-900 font-bold focus:ring-rose-500'
                        : 'bg-[#F0F2F5] text-[#050505] focus:ring-[#1877F2]'
                    }`}
                  />
                </div>
              </div>
              {duplicateStudentRoll && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 border border-rose-300 px-3 py-2 text-xs font-bold text-rose-700 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>
                    {formatDuplicateClassSessionRollError(
                      studentRoll.trim(),
                      studentClass.trim(),
                      studentTargetSession,
                      language
                    )}
                  </span>
                </div>
              )}

              {/* Previous / Custom Due Fee (৳) Input for Authorized Roles */}
              {canManageDueFee && !isTeacherStudentApprovalMode && resolvedLinkedStudent && (
                <div className="mt-2 rounded-xl bg-amber-50/80 border border-amber-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-amber-700" />
                      {tx(
                        language,
                        'Previous / Custom Due Fee (৳)',
                        'পূর্ববর্তী / কাস্টম বকেয়া ফি (৳)'
                      )}
                    </label>
                    <span className="text-[10.5px] font-semibold text-amber-800">
                      {tx(
                        language,
                        'Added to total payable & due calculation',
                        'মোট প্রদেয় ও বকেয়া হিসাবে স্বয়ংক্রিয়ভাবে যুক্ত হবে'
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-amber-900 mb-1">
                        {tx(language, 'Due Amount (৳)', 'বকেয়া পরিমাণ (৳)')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        value={previousDueAmount}
                        onChange={(e) => setPreviousDueAmount(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-white border border-amber-300 text-sm font-bold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-amber-900 mb-1">
                        {tx(language, 'Reason / Note', 'কারণ / বিবরণ')}
                      </label>
                      <input
                        type="text"
                        maxLength={160}
                        value={previousDueNote}
                        onChange={(e) => setPreviousDueNote(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-white border border-amber-300 text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-[#E4E6EB] p-3.5 space-y-3">
              <h3 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                <User className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Faculty & Admin Profile Details', 'শিক্ষক ও অ্যাডমিন প্রোফাইল তথ্য')}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    Name (English) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={fullName}
                    onChange={(e) =>
                      setFullName(formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }))
                    }
                    onBlur={() => setFullName((prev) => formatTitleCaseName(prev))}
                    className={`mt-1 w-full h-10 px-3 rounded-xl text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 ${
                      hasNonEnglishNameChars(fullName)
                        ? 'bg-red-50 border border-red-400 focus:ring-red-500'
                        : 'bg-[#F0F2F5] focus:ring-[#1877F2]'
                    }`}
                  />
                  {hasNonEnglishNameChars(fullName) && (
                    <p className="text-[11px] font-semibold text-red-600 mt-1">
                      {tx(language, 'Use English letters (A-Z) only.', 'শুধুমাত্র ইংরেজি অক্ষর (A-Z) ব্যবহার করুন।')}
                    </p>
                  )}
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    নাম (বাংলায় / Bangla Name)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={fullNameBn}
                    onChange={(e) => setFullNameBn(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    Father&apos;s Name (English)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={fatherName}
                    onChange={(e) =>
                      setFatherName(formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }))
                    }
                    onBlur={() => setFatherName((prev) => formatTitleCaseName(prev))}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    পিতার নাম (বাংলায় / Father&apos;s Name in Bangla)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={fatherNameBn}
                    onChange={(e) => setFatherNameBn(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <OtherGuardianFields
                  idPrefix="admin-faculty-guardian"
                  compact
                  checked={hasOtherGuardian}
                  onCheckedChange={(next) => {
                    setHasOtherGuardian(next);
                    if (!next) setGuardianError('');
                  }}
                  guardianName={guardianName}
                  onGuardianNameChange={(val) => {
                    setGuardianName(val);
                    if (guardianError) setGuardianError('');
                  }}
                  guardianNameBn={guardianNameBn}
                  onGuardianNameBnChange={setGuardianNameBn}
                  guardianRelation={guardianRelation}
                  onGuardianRelationChange={setGuardianRelation}
                  error={guardianError}
                />

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    Mother&apos;s Name (English)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={motherName}
                    onChange={(e) =>
                      setMotherName(formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }))
                    }
                    onBlur={() => setMotherName((prev) => formatTitleCaseName(prev))}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    মাতার নাম (বাংলায় / Mother&apos;s Name in Bangla)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={motherNameBn}
                    onChange={(e) => setMotherNameBn(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-[#1877F2]" />
                    {tx(language, 'Email Address', 'ইমেইল ঠিকানা')}
                  </label>
                  <input
                    type="email"
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-rose-600" />
                    {tx(language, 'Blood Group', 'রক্তের গ্রুপ')}
                  </label>
                  <select
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="">{tx(language, 'Select Blood Group', 'নির্বাচন করুন')}</option>
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Award className="w-3.5 h-3.5 text-[#1877F2]" />
                    {tx(language, 'Educational Qualification (optional)', 'শিক্ষাগত যোগ্যতা (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={qualification}
                    onChange={(e) => setQualification(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <AssignedClassSubjectsEditor
                    rows={assignedClassSubjects}
                    onChange={setAssignedClassSubjects}
                    markSystem={markSystem}
                    language={language}
                    compact
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5 text-[#1877F2]" />
                    {tx(language, 'National ID (NID)', 'জাতীয় পরিচয়পত্র (NID)')}
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={nidNumber}
                    onChange={(e) => setNidNumber(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-[#1877F2]" />
                    {tx(language, 'Joining Date', 'যোগদানের তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={joiningDate}
                    onChange={(e) => setJoiningDate(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </div>

              {canAssignClassTeacher && resolvedLinkedStaff && (
                <div className="pt-3 border-t border-[#E4E6EB] space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-700" />
                      {tx(language, 'Assign Class Teacher', 'শ্রেণি শিক্ষক নির্ধারণ')}
                    </p>
                    <span className="text-[11px] font-semibold text-[#65676B]">
                      {tx(language, 'Select class(es) & section', 'শ্রেণি ও শাখা নির্বাচন করুন')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {CLASS_LIST.map((clsName) => {
                      const isSelected = clsName in classTeacherDraft;
                      const currentAssign = settings.classTeachers?.[clsName];
                      const heldByOther =
                        currentAssign &&
                        currentAssign.staffId &&
                        currentAssign.staffId !== resolvedLinkedStaff.id;
                      return (
                        <div
                          key={clsName}
                          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-emerald-50/70 border-emerald-400'
                              : 'bg-[#F7F8FA] border-[#E4E6EB]'
                          }`}
                        >
                          <label className="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setClassTeacherDraft((prev) => {
                                  const next = { ...prev };
                                  if (checked) next[clsName] = prev[clsName] ?? '';
                                  else delete next[clsName];
                                  return next;
                                });
                              }}
                              className="w-4 h-4 accent-emerald-600 rounded shrink-0"
                            />
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-[#050505] block">
                                {tx(language, `Class ${clsName}`, `${localizeClassName(clsName, 'bn')} শ্রেণি`)}
                              </span>
                              {heldByOther && !isSelected && (
                                <span className="text-[10px] text-[#65676B] truncate block">
                                  {currentAssign.name}
                                </span>
                              )}
                            </div>
                          </label>
                          {isSelected && (
                            <select
                              value={classTeacherDraft[clsName] || ''}
                              onChange={(e) =>
                                setClassTeacherDraft((prev) => ({
                                  ...prev,
                                  [clsName]: e.target.value,
                                }))
                              }
                              aria-label={`Section for ${clsName}`}
                              className="h-7 px-2 rounded-lg bg-white border border-emerald-300 text-[11px] font-bold text-emerald-900"
                            >
                              <option value="">{tx(language, 'All Sec', 'সকল শাখা')}</option>
                              <option value="A">{tx(language, 'Sec A', 'শাখা ক')}</option>
                              <option value="B">{tx(language, 'Sec B', 'শাখা খ')}</option>
                              <option value="C">{tx(language, 'Sec C', 'শাখা গ')}</option>
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-[#E4E6EB] space-y-2">
                <p className="text-xs font-bold text-[#050505]">
                  {tx(
                    language,
                    'Digital Signature (for MarkSheets & Certificates)',
                    'ডিজিটাল স্বাক্ষর (মার্কশিট ও সনদপত্রের জন্য)'
                  )}
                </p>
                <SignaturePad value={signatureDataUrl} onChange={setSignatureDataUrl} />
              </div>
            </div>
          )}

          {/* Contact, Address & Password Reset */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-3.5 space-y-3">
            <div>
              <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-emerald-600" />
                {tx(language, 'Phone Number', 'মোবাইল নম্বর')}
              </label>
              <div className="mt-1 flex items-center gap-2 min-w-0">
                <select
                  value={phoneCode}
                  onChange={(e) => setPhoneCode(e.target.value)}
                  className="h-10 px-2.5 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505] shrink-0"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  maxLength={24}
                  value={phoneNumber}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#1877F2]" />
                {tx(language, 'Present & Permanent Address', 'বর্তমান ও স্থায়ী ঠিকানা')}
              </label>
              <AddressFieldsGroup
                presentAddress={presentAddress}
                permanentAddress={permanentAddress}
                sameAsPresent={sameAsPresentAddress}
                onChangePresent={setPresentAddress}
                onChangePermanent={setPermanentAddress}
                onToggleSameAsPresent={setSameAsPresentAddress}
                compact
              />
            </div>

            {user && !isTeacherStudentApprovalMode && (
              <div>
                <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  {tx(
                    language,
                    'Change Password (leave blank to keep unchanged)',
                    'পাসওয়ার্ড পরিবর্তন (অপরিবর্তিত রাখতে খালি রাখুন)'
                  )}
                </label>
                <div className="mt-1 relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    minLength={6}
                    maxLength={72}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full h-10 pl-3 pr-10 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#65676B] hover:text-[#050505]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Inline Success / Error Feedback */}
          {saveSuccess && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccess}</span>
            </div>
          )}
          {saveError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-rose-700">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}

          {/* Footer Action Buttons */}
          <div className="flex items-center gap-2.5 pt-1 pb-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-xl bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] text-sm font-bold transition-colors disabled:opacity-60"
            >
              {tx(language, 'Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              disabled={saving || processingPhoto}
              className="flex-1 min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving
                ? tx(language, 'Submitting...', 'জমা হচ্ছে...')
                : isTeacherStudentApprovalMode
                  ? tx(language, 'Submit for Headteacher Approval', 'প্রধান শিক্ষকের অনুমোদনে পাঠান')
                  : tx(language, 'Save Changes', 'পরিবর্তন সংরক্ষণ করুন')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
