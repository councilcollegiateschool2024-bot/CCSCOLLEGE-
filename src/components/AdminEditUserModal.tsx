import React, { useEffect, useMemo, useState } from 'react';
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
import { localizeClassName, localizeRole, tx } from '../lib/i18n';
import { findLinkedStaffForUser } from '../lib/performance';
import {
  extractEducationYear,
  findLinkedStudentsForProfile,
  formatTitleCaseName,
  hasNonEnglishNameChars,
  isImageFileCandidate,
  isValidEnglishName,
  optimizeProfilePhotoFile,
  parseSmartPhoneInput,
  toTitleCase,
} from '../lib/utils';
import {
  CLASS_LIST,
  COUNTRY_CODES,
  type StaffMember,
  type StudentRecord,
  type UserProfile,
  type UserRole,
} from '../types';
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
    settings,
    language,
    users,
    students,
    staff,
    updateUserAccount,
    updateStudent,
    updateStaff,
    pushToast,
  } = useSchool();

  const canManageDueFee = ['headteacher', 'admin', 'accountant'].includes(effectiveRole);

  const resolvedLinkedStudent = useMemo(() => {
    if (student) return student;
    if (user && user.role === 'student') {
      return findLinkedStudentsForProfile(user, students)[0] || null;
    }
    return null;
  }, [student, students, user]);

  const resolvedLinkedStaff = useMemo(() => {
    if (staffMember) return staffMember;
    if (user && user.role !== 'student') {
      return findLinkedStaffForUser(user, staff);
    }
    return null;
  }, [staff, staffMember, user]);

  const approvedHeadteacherCount = useMemo(
    () => users.filter((u) => u.role === 'headteacher' && u.status === 'approved').length,
    [users]
  );

  const isProtectedAdmin = Boolean(
    user && (user.isProtected || user.id === 'core_admin_main' || user.uid === 'core_admin_main')
  );
  const isSoleHeadteacher = Boolean(
    user &&
      user.role === 'headteacher' &&
      user.status === 'approved' &&
      approvedHeadteacherCount <= 1
  );

  // Shared fields
  const [fullName, setFullName] = useState('');
  const [phoneCode, setPhoneCode] = useState('+880');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [address, setAddress] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [status, setStatus] = useState<'approved' | 'pending'>('approved');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Student-only fields
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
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
  const [subjectsText, setSubjectsText] = useState('');
  const [nidNumber, setNidNumber] = useState('');
  const [joiningDate, setJoiningDate] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState('');

  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');

  useEffect(() => {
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

    setFullName(
      user?.fullName || resolvedLinkedStudent?.fullName || resolvedLinkedStaff?.fullName || ''
    );
    setPhoneCode(
      user?.phoneCode || resolvedLinkedStudent?.phoneCode || resolvedLinkedStaff?.phoneCode || '+880'
    );
    setPhoneNumber(
      user?.phoneNumber ||
        resolvedLinkedStudent?.phoneNumber ||
        resolvedLinkedStaff?.phoneNumber ||
        ''
    );
    setBloodGroup(
      user?.bloodGroup || resolvedLinkedStudent?.bloodGroup || resolvedLinkedStaff?.bloodGroup || ''
    );
    setAddress(
      user?.address ||
        resolvedLinkedStudent?.address ||
        resolvedLinkedStaff?.address ||
        DEFAULT_SCHOOL_ADDRESS
    );
    setAvatarUrl(
      user?.avatarUrl || resolvedLinkedStudent?.avatarUrl || resolvedLinkedStaff?.avatarUrl || ''
    );
    setRole(inferredRole);
    setStatus(user?.status || 'approved');

    // Student fields
    setFatherName(user?.fatherName || resolvedLinkedStudent?.fatherName || '');
    setMotherName(user?.motherName || resolvedLinkedStudent?.motherName || '');
    setDateOfBirth(user?.dateOfBirth || resolvedLinkedStudent?.dateOfBirth || '');
    setGender(user?.gender || resolvedLinkedStudent?.gender || '');
    setStudentClass(user?.studentClass || resolvedLinkedStudent?.className || CLASS_LIST[0]);
    setStudentSection(resolvedLinkedStudent?.section || 'A');
    setStudentRoll(user?.studentRoll || resolvedLinkedStudent?.rollNumber || '');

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
    setSubjectsText(
      (user?.subjects?.length ? user.subjects : resolvedLinkedStaff?.subjects || []).join(', ')
    );
    setNidNumber(user?.nidNumber || resolvedLinkedStaff?.nidNumber || '');
    setJoiningDate(user?.joiningDate || resolvedLinkedStaff?.joiningDate || '');
    setSignatureDataUrl(user?.signatureDataUrl || resolvedLinkedStaff?.signatureDataUrl || '');

    setNewPassword('');
    setShowPassword(false);
    setPhotoFeedback(null);
    setSaveError('');
    setSaveSuccess('');
  }, [resolvedLinkedStaff, resolvedLinkedStudent, settings.academicSession, user]);

  const isStudentMode = role === 'student' || (!user && Boolean(resolvedLinkedStudent));

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isImageFileCandidate(file)) {
      const msg = tx(
        language,
        'Please select a valid image file (JPG, PNG, or WebP).',
        'অনুগ্রহ করে সঠিক ছবি নির্বাচন করুন (JPG, PNG বা WebP)।'
      );
      setPhotoFeedback({ type: 'error', text: msg });
      pushToast('error', msg);
      return;
    }
    setPhotoFeedback(null);
    setSaveError('');
    setSaveSuccess('');
    setProcessingPhoto(true);
    try {
      const optimized = await optimizeProfilePhotoFile(file);
      setAvatarUrl(optimized);
      setPhotoFeedback({
        type: 'success',
        text: tx(
          language,
          'Photo compressed & ready. Click "Save Changes" to apply permanently.',
          'ছবি প্রস্তুত হয়েছে। স্থায়ীভাবে সংরক্ষণ করতে "Save Changes" ক্লিক করুন।'
        ),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to read or compress the selected photo.', 'ছবিটি পড়া বা প্রক্রিয়াকরণ করা যায়নি।');
      setPhotoFeedback({ type: 'error', text: msg });
      pushToast('error', msg);
    } finally {
      setProcessingPhoto(false);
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

    const subjects = subjectsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    const normalizedFather = toTitleCase(fatherName);
    const normalizedMother = toTitleCase(motherName);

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

    setSaving(true);
    try {
      if (user) {
        if (isStudentMode) {
          await updateUserAccount(user.uid || user.id, {
            fullName: trimmedName,
            fatherName: normalizedFather,
            motherName: normalizedMother,
            dateOfBirth: dateOfBirth.trim(),
            gender: gender.trim(),
            phoneCode,
            phoneNumber: phoneNumber.trim(),
            bloodGroup: bloodGroup.trim(),
            role: isProtectedAdmin || isSoleHeadteacher ? user.role : role,
            status: isProtectedAdmin || isSoleHeadteacher ? 'approved' : status,
            studentClass: studentClass.trim(),
            studentRoll: studentRoll.trim(),
            address: address.trim() || DEFAULT_SCHOOL_ADDRESS,
            avatarUrl,
            ...(trimmedPassword ? { newPassword: trimmedPassword } : {}),
          });
          const sectionChanged =
            resolvedLinkedStudent &&
            studentSection.trim() &&
            studentSection.trim() !== (resolvedLinkedStudent.section || 'A');
          if (resolvedLinkedStudent && (sectionChanged || dueFeeChanged)) {
            await updateStudent(resolvedLinkedStudent.id, {
              ...(sectionChanged ? { section: studentSection.trim(), avatarUrl } : {}),
              ...(dueFeeChanged ? { extraDues: buildUpdatedExtraDues() } : {}),
            });
          }
        } else {
          await updateUserAccount(user.uid || user.id, {
            fullName: trimmedName,
            phoneCode,
            phoneNumber: phoneNumber.trim(),
            ...(trimmedEmail ? { email: trimmedEmail } : {}),
            bloodGroup: bloodGroup.trim(),
            role: isProtectedAdmin || isSoleHeadteacher ? user.role : role,
            status: isProtectedAdmin || isSoleHeadteacher ? 'approved' : status,
            designation: '',
            qualification: qualification.trim(),
            subjects,
            nidNumber: nidNumber.trim(),
            joiningDate: joiningDate.trim(),
            address: address.trim() || DEFAULT_SCHOOL_ADDRESS,
            avatarUrl,
            signatureDataUrl,
            ...(trimmedPassword ? { newPassword: trimmedPassword } : {}),
          });
        }
      } else if (resolvedLinkedStudent) {
        await updateStudent(resolvedLinkedStudent.id, {
          fullName: trimmedName,
          fatherName: normalizedFather,
          motherName: normalizedMother,
          dateOfBirth: dateOfBirth.trim(),
          gender: gender.trim(),
          className: studentClass.trim() || resolvedLinkedStudent.className,
          section: studentSection.trim() || resolvedLinkedStudent.section || 'A',
          rollNumber: studentRoll.trim() || resolvedLinkedStudent.rollNumber,
          phoneCode,
          phoneNumber: phoneNumber.trim(),
          bloodGroup: bloodGroup.trim(),
          address: address.trim() || DEFAULT_SCHOOL_ADDRESS,
          avatarUrl,
          ...(dueFeeChanged ? { extraDues: buildUpdatedExtraDues() } : {}),
        });
      } else if (resolvedLinkedStaff) {
        await updateStaff(resolvedLinkedStaff.id, {
          fullName: trimmedName,
          designation: '',
          qualification: qualification.trim(),
          subjects,
          nidNumber: nidNumber.trim(),
          joiningDate: joiningDate.trim(),
          phoneCode,
          phoneNumber: phoneNumber.trim(),
          email: trimmedEmail,
          bloodGroup: bloodGroup.trim(),
          address: address.trim() || DEFAULT_SCHOOL_ADDRESS,
          avatarUrl,
          signatureDataUrl,
        });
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
      className="fixed inset-0 z-[70] bg-slate-900/65 backdrop-blur-[2px] flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-[#F0F2F5] rounded-2xl w-full max-w-2xl max-h-[96dvh] flex flex-col shadow-2xl my-auto overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-white border-b border-[#E4E6EB] px-4 py-3 flex items-center justify-between gap-2 shrink-0">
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
          className="flex-1 min-h-0 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain p-3.5 sm:p-5 space-y-3.5"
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
                <label className="relative min-h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1.5 cursor-pointer transition-colors">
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
                  <input
                    type="file"
                    accept="image/*"
                    disabled={processingPhoto}
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </label>

                <label className="relative min-h-[38px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                  <Camera className="w-4 h-4 text-[#65676B] shrink-0" />
                  <span>{tx(language, 'Camera', 'ক্যামেরা')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="user"
                    disabled={processingPhoto}
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </label>

                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarUrl('');
                      setPhotoFeedback(null);
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-bold text-[#E41E3F] inline-flex items-center gap-1 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    {tx(language, 'Remove', 'মুছুন')}
                  </button>
                )}
              </div>
            </div>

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

          {/* Role & Account Status (when editing a User Account) */}
          {user && (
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
                    disabled={isProtectedAdmin || isSoleHeadteacher}
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="student">{localizeRole('student', language)}</option>
                    <option value="teacher">{localizeRole('teacher', language)}</option>
                    <option value="headteacher">{localizeRole('headteacher', language)}</option>
                    <option value="admin">{localizeRole('admin', language)}</option>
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
                    disabled={isProtectedAdmin || isSoleHeadteacher}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'approved' | 'pending')}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="approved">{tx(language, 'Approved (Active)', 'অনুমোদিত (সক্রিয়)')}</option>
                    <option value="pending">{tx(language, 'Pending Approval', 'অনুমোদন অপেক্ষমাণ')}</option>
                  </select>
                </div>
              </div>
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
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Full Name (English Only) *', 'পূর্ণ নাম (শুধুমাত্র ইংরেজিতে) *')}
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
                    placeholder="e.g., Md. Tanvir Ahmed"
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
                    {tx(language, "Father's Name", 'পিতার নাম')}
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
                    {tx(language, "Mother's Name", 'মাতার নাম')}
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
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder="A"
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
                    onChange={(e) => setStudentRoll(e.target.value)}
                    placeholder="01"
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </div>

              {/* Previous / Custom Due Fee (৳) Input for Authorized Roles */}
              {canManageDueFee && resolvedLinkedStudent && (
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
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        value={previousDueAmount}
                        onChange={(e) => setPreviousDueAmount(e.target.value)}
                        placeholder={tx(language, '0 (No custom due)', '0 (কোনো বকেয়া নেই)')}
                        className="w-full h-10 px-3 rounded-xl bg-white border border-amber-300 text-sm font-bold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <div>
                      <input
                        type="text"
                        maxLength={160}
                        value={previousDueNote}
                        onChange={(e) => setPreviousDueNote(e.target.value)}
                        placeholder={tx(
                          language,
                          'Reason / Note (e.g. Previous Year Due)',
                          'কারণ / বিবরণ (যেমন: পূর্ববর্তী বছরের বকেয়া)'
                        )}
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
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Full Name (English Only) *', 'পূর্ণ নাম (শুধুমাত্র ইংরেজিতে) *')}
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
                    placeholder="e.g., Md. Sohel Rana"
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
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-[#1877F2]" />
                    {tx(language, 'Email Address', 'ইমেইল ঠিকানা')}
                  </label>
                  <input
                    type="email"
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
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
                    placeholder={tx(language, 'e.g., M.A., B.Ed.', 'যেমন: এম.এ., বি.এড.')}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5 text-[#1877F2]" />
                    {tx(language, 'Subject Specialty (optional)', 'বিষয় দক্ষতা (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    value={subjectsText}
                    onChange={(e) => setSubjectsText(e.target.value)}
                    placeholder={tx(language, 'e.g., English, Mathematics', 'যেমন: ইংরেজি, গণিত')}
                    className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder="19901234567890123"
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
                  placeholder="01712345678"
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#1877F2]" />
                {isStudentMode
                  ? tx(language, 'Present / Permanent Address', 'বর্তমান / স্থায়ী ঠিকানা')
                  : tx(language, 'Address', 'ঠিকানা')}
              </label>
              <input
                type="text"
                maxLength={320}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={DEFAULT_SCHOOL_ADDRESS}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
            </div>

            {user && (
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
                    placeholder={tx(language, 'Min. 6 characters', 'কমপক্ষে ৬ অক্ষর')}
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
                ? tx(language, 'Saving Changes...', 'সংরক্ষণ হচ্ছে...')
                : tx(language, 'Save Changes', 'পরিবর্তন সংরক্ষণ করুন')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
