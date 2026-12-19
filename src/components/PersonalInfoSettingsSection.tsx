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
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  PenTool,
  Phone,
  Save,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasAddressData,
  normalizeStructuredAddress,
} from '../lib/bdLocations';
import { fmtDigits, localizeClassName, localizeRole, tx } from '../lib/i18n';
import {
  formatTitleCaseName,
  hasNonEnglishNameChars,
  isImageFileCandidate,
  isSamePhoneNumber,
  isValidEnglishName,
  optimizeProfilePhotoFile,
  parseSmartPhoneInput,
  PROFILE_PHOTO_HELPER_NOTE_BN,
  PROFILE_PHOTO_HELPER_NOTE_EN,
} from '../lib/utils';
import {
  COUNTRY_CODES,
  type StructuredAddress,
  type TeacherClassSubjectAssignment,
} from '../types';
import { AddressFieldsGroup } from './AddressFieldsGroup';
import {
  AssignedClassSubjectsEditor,
  deriveClassesAndSubjects,
  hydrateClassSubjectRows,
  sanitizeClassSubjectAssignments,
} from './AssignedClassSubjectsEditor';
import { ChangePasswordSection } from './ChangePasswordSection';
import { detectHasOtherGuardian, OtherGuardianFields } from './OtherGuardianFields';
import { SignaturePad } from './SignaturePad';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const GENDER_OPTIONS = ['Male', 'Female', 'Other'] as const;
const DEFAULT_SCHOOL_ADDRESS = 'Council Bazar, Ranishankail, Thakurgaon';

interface PersonalInfoSettingsSectionProps {
  initialTab?: 'profile' | 'password';
  tabNonce?: number;
  mode?: 'profile' | 'both';
  onSaved?: () => void;
  onCancel?: () => void;
}

export const PersonalInfoSettingsSection: React.FC<PersonalInfoSettingsSectionProps> = ({
  initialTab = 'profile',
  tabNonce = 0,
  mode = 'both',
  onSaved,
  onCancel,
}) => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    language,
    linkedStudent,
    staff,
    settings,
    markSystem,
    updateOwnProfile,
    pushToast,
  } = useSchool();

  const isHeadteacher =
    currentProfile?.role === 'headteacher' && currentProfile?.status === 'approved';
  const isStudentAccount =
    effectiveRole === 'student' || currentProfile?.role === 'student';
  const canHaveSignature = Boolean(currentProfile && !isStudentAccount);

  const linkedStaff = useMemo(() => {
    if (!currentProfile || isStudentAccount) return null;
    return (
      staff.find(
        (m) =>
          (currentProfile.normalizedPhone &&
            isSamePhoneNumber(m.normalizedPhone, currentProfile.normalizedPhone)) ||
          m.ownerId === currentProfile.uid ||
          m.fullName.trim().toLowerCase() === currentProfile.fullName.trim().toLowerCase()
      ) || null
    );
  }, [currentProfile, isStudentAccount, staff]);

  const [activeSubTab, setActiveSubTab] = useState<'profile' | 'password'>(initialTab);

  useEffect(() => {
    if (tabNonce > 0) {
      setActiveSubTab(initialTab);
    }
  }, [initialTab, tabNonce]);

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
  const [avatarUrl, setAvatarUrl] = useState('');
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [presentAddress, setPresentAddress] = useState<StructuredAddress>(createEmptyAddress());
  const [permanentAddress, setPermanentAddress] = useState<StructuredAddress>(createEmptyAddress());
  const [sameAsPresentAddress, setSameAsPresentAddress] = useState(false);

  // Student-only fields
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');

  // Teacher / Headteacher / Admin fields (NO Designation!)
  const [email, setEmail] = useState('');
  const [qualification, setQualification] = useState('');
  const [assignedClassSubjects, setAssignedClassSubjects] = useState<TeacherClassSubjectAssignment[]>([
    { className: '', subjectName: '' },
  ]);
  const [nidNumber, setNidNumber] = useState('');
  const [joiningDate, setJoiningDate] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');
  const [photoError, setPhotoError] = useState('');
  const hydratedProfileKeyRef = useRef<string>('');

  useEffect(() => {
    if (!currentProfile) return;
    const profileKey = `${currentProfile.uid || currentProfile.id || ''}`;
    if (!profileKey || hydratedProfileKeyRef.current === profileKey) {
      return;
    }
    hydratedProfileKeyRef.current = profileKey;
    const rawEmail =
      currentProfile.email && !currentProfile.email.endsWith('@ccs.school')
        ? currentProfile.email
        : linkedStaff?.email && !linkedStaff.email.endsWith('@ccs.school')
          ? linkedStaff.email
          : '';

    setFullName(currentProfile.fullName || linkedStudent?.fullName || authUser?.displayName || '');
    setFullNameBn(currentProfile.fullNameBn || linkedStudent?.fullNameBn || linkedStaff?.fullNameBn || '');
    const initFather = currentProfile.fatherName || linkedStudent?.fatherName || linkedStaff?.fatherName || '';
    const initFatherBn = currentProfile.fatherNameBn || linkedStudent?.fatherNameBn || linkedStaff?.fatherNameBn || '';
    const initMother = currentProfile.motherName || linkedStudent?.motherName || linkedStaff?.motherName || '';
    const initMotherBn = currentProfile.motherNameBn || linkedStudent?.motherNameBn || linkedStaff?.motherNameBn || '';
    const initGuardianName =
      currentProfile.guardianName || linkedStudent?.guardianName || linkedStaff?.guardianName || '';
    const initGuardianNameBn =
      currentProfile.guardianNameBn || linkedStudent?.guardianNameBn || linkedStaff?.guardianNameBn || '';
    const initGuardianType =
      currentProfile.guardianType || linkedStudent?.guardianType || linkedStaff?.guardianType || '';
    const initGuardianRelation =
      currentProfile.guardianRelation || linkedStudent?.guardianRelation || linkedStaff?.guardianRelation || '';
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

    setPhoneCode(currentProfile.phoneCode || linkedStudent?.phoneCode || linkedStaff?.phoneCode || '+880');
    setPhoneNumber(currentProfile.phoneNumber || linkedStudent?.phoneNumber || linkedStaff?.phoneNumber || '');
    setBloodGroup(currentProfile.bloodGroup || linkedStudent?.bloodGroup || linkedStaff?.bloodGroup || '');
    setAvatarUrl(currentProfile.avatarUrl || linkedStudent?.avatarUrl || linkedStaff?.avatarUrl || '');

    // Student fields
    setDateOfBirth(currentProfile.dateOfBirth || linkedStudent?.dateOfBirth || '');
    setGender(currentProfile.gender || linkedStudent?.gender || '');

    // Teacher / Headteacher / Admin fields
    setEmail(rawEmail);
    setQualification(currentProfile.qualification || linkedStaff?.qualification || '');
    setAssignedClassSubjects(
      hydrateClassSubjectRows(
        currentProfile.assignedClassSubjects,
        linkedStaff?.assignedClassSubjects
      )
    );
    setNidNumber(currentProfile.nidNumber || linkedStaff?.nidNumber || '');
    setJoiningDate(currentProfile.joiningDate || linkedStaff?.joiningDate || '');
    setSignatureDataUrl(
      currentProfile.signatureDataUrl ||
        linkedStaff?.signatureDataUrl ||
        (currentProfile.role === 'headteacher' && currentProfile.status === 'approved'
          ? settings.headteacherSignature || ''
          : '')
    );

    const sourcePresent =
      currentProfile.presentAddress || linkedStudent?.presentAddress || linkedStaff?.presentAddress;
    const sourcePermanent =
      currentProfile.permanentAddress || linkedStudent?.permanentAddress || linkedStaff?.permanentAddress;
    const nextPresent = normalizeStructuredAddress(sourcePresent);
    const nextSame = Boolean(
      currentProfile.sameAsPresentAddress ??
        linkedStudent?.sameAsPresentAddress ??
        linkedStaff?.sameAsPresentAddress ??
        false
    );
    setPresentAddress(nextPresent);
    setSameAsPresentAddress(nextSame);
    setPermanentAddress(nextSame ? nextPresent : normalizeStructuredAddress(sourcePermanent));
  }, [authUser?.displayName, currentProfile, linkedStaff, linkedStudent, settings.headteacherSignature]);

  const photoGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const photoCameraInputRef = useRef<HTMLInputElement | null>(null);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    setPhotoError('');
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
    if (!isImageFileCandidate(file)) {
      const msg = tx(
        language,
        'Photo rejected: Unsupported file format. Please choose an image from your gallery or camera.',
        'ছবি গৃহীত হয়নি: ফরম্যাট সমর্থিত নয়। অনুগ্রহ করে গ্যালারি বা ক্যামেরা থেকে সঠিক ছবি নির্বাচন করুন।'
      );
      setPhotoError(msg);
      setSaveErrorMsg(msg);
      pushToast('error', msg);
      inputEl.value = '';
      return;
    }
    setProcessingPhoto(true);
    try {
      const optimized = await optimizeProfilePhotoFile(file);
      // Show immediate preview
      setAvatarUrl(optimized);
      // Immediately persist compressed 300x300 JPEG (<60 KB) with localStorage + IndexedDB fallback
      await updateOwnProfile({ avatarUrl: optimized });
      setSaveSuccessMsg(
        tx(language, 'Profile photo updated', 'প্রোফাইল ছবি আপডেট হয়েছে')
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(
              language,
              'Unable to process or save photo. Please choose another image.',
              'ছবি প্রক্রিয়াকরণ বা সংরক্ষণ করা যায়নি। অনুগ্রহ করে অন্য ছবি নির্বাচন করুন।'
            );
      setPhotoError(msg);
      setSaveErrorMsg(msg);
      pushToast('error', msg);
    } finally {
      setProcessingPhoto(false);
      inputEl.value = '';
    }
  };

  const handleRemovePhoto = async () => {
    setPhotoError('');
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
    setProcessingPhoto(true);
    try {
      setAvatarUrl('');
      await updateOwnProfile({ avatarUrl: '' });
      setSaveSuccessMsg(
        tx(language, 'Profile photo removed.', 'প্রোফাইল ছবি মুছে ফেলা হয়েছে।')
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to remove photo', 'ছবি মুছে ফেলা যায়নি');
      setPhotoError(msg);
      setSaveErrorMsg(msg);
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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
    setGuardianError('');

    const trimmedName = formatTitleCaseName(fullName);
    if (!isValidEnglishName(trimmedName)) {
      const msg = tx(
        language,
        'Full Name must be written in English letters only (A-Z, spaces, dots, or hyphens).',
        'পূর্ণ নাম শুধুমাত্র ইংরেজি অক্ষরে (A-Z) লিখতে হবে।'
      );
      setSaveErrorMsg(msg);
      return;
    }

    const normalizedFather = formatTitleCaseName(fatherName);
    const normalizedMother = formatTitleCaseName(motherName);
    const normalizedGuardian = hasOtherGuardian ? formatTitleCaseName(guardianName) : '';
    const cleanedGuardianBn = hasOtherGuardian ? guardianNameBn.trim() : '';
    const cleanedGuardianRelation = hasOtherGuardian ? guardianRelation.trim() : '';

    if (hasOtherGuardian && !normalizedGuardian) {
      const msg = "Please enter the Other Guardian's name";
      setGuardianError(msg);
      setSaveErrorMsg(msg);
      pushToast('error', msg);
      return;
    }

    const trimmedEmail = email.trim();
    if (!isStudentAccount && trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      const msg = tx(language, 'Please enter a valid email address.', 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।');
      setSaveErrorMsg(msg);
      return;
    }

    setSaving(true);
    const cleanedAssignments = sanitizeClassSubjectAssignments(assignedClassSubjects);
    const { assignedClasses: derivedClasses, subjects: derivedSubjects } =
      deriveClassesAndSubjects(cleanedAssignments);
    const resolvedPermanent = sameAsPresentAddress ? presentAddress : permanentAddress;
    const resolvedAddressString =
      formatStructuredAddress(presentAddress) ||
      currentProfile?.address ||
      linkedStudent?.address ||
      linkedStaff?.address ||
      DEFAULT_SCHOOL_ADDRESS;

    const resolvedGuardianPayload = hasOtherGuardian
      ? {
          guardianType: 'other' as const,
          guardianName: normalizedGuardian,
          guardianNameBn: cleanedGuardianBn,
          guardianRelation: cleanedGuardianRelation,
        }
      : {
          guardianType: '' as const,
          guardianName: isStudentAccount ? normalizedFather || trimmedName : '',
          guardianNameBn: '',
          guardianRelation: '',
        };

    try {
      if (isStudentAccount) {
        await updateOwnProfile({
          fullName: trimmedName,
          fullNameBn: fullNameBn.trim(),
          fatherName: normalizedFather,
          fatherNameBn: fatherNameBn.trim(),
          motherName: normalizedMother,
          motherNameBn: motherNameBn.trim(),
          ...resolvedGuardianPayload,
          dateOfBirth: dateOfBirth.trim(),
          gender: gender.trim(),
          bloodGroup: bloodGroup.trim(),
          address: resolvedAddressString,
          avatarUrl,
          phoneCode,
          phoneNumber,
          presentAddress: hasAddressData(presentAddress) ? presentAddress : undefined,
          permanentAddress: hasAddressData(resolvedPermanent) ? resolvedPermanent : undefined,
          sameAsPresentAddress,
        });
      } else {
        await updateOwnProfile({
          fullName: trimmedName,
          fullNameBn: fullNameBn.trim(),
          fatherName: normalizedFather,
          fatherNameBn: fatherNameBn.trim(),
          motherName: normalizedMother,
          motherNameBn: motherNameBn.trim(),
          ...resolvedGuardianPayload,
          ...(trimmedEmail ? { email: trimmedEmail } : {}),
          qualification: qualification.trim(),
          assignedClassSubjects: cleanedAssignments,
          assignedClasses: derivedClasses,
          subjects: derivedSubjects,
          nidNumber: nidNumber.trim(),
          joiningDate: joiningDate.trim(),
          bloodGroup: bloodGroup.trim(),
          address: resolvedAddressString,
          avatarUrl,
          phoneCode,
          phoneNumber,
          presentAddress: hasAddressData(presentAddress) ? presentAddress : undefined,
          permanentAddress: hasAddressData(resolvedPermanent) ? resolvedPermanent : undefined,
          sameAsPresentAddress,
          ...(canHaveSignature ? { signatureDataUrl } : {}),
        });
      }
      const okMsg = tx(
        language,
        'Profile & Photo Saved Successfully!',
        'প্রোফাইল ও ছবি সফলভাবে সংরক্ষিত হয়েছে!'
      );
      setSaveSuccessMsg(okMsg);
      if (onSaved) {
        onSaved();
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to update profile', 'প্রোফাইল হালনাগাদ করা যায়নি');
      setSaveErrorMsg(msg);
      pushToast('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const displayRoleLabel = localizeRole(effectiveRole, language);
  const institutionalSchoolCode = settings.schoolCode || '491957';
  const studentDisplayClass = localizeClassName(
    linkedStudent?.className || currentProfile?.studentClass || '—',
    language
  );
  const studentDisplayRoll = fmtDigits(
    linkedStudent?.rollNumber || currentProfile?.studentRoll || '—',
    language
  );
  const studentDisplayId = linkedStudent?.id || currentProfile?.uid || '—';

  return (
    <div className="bg-[#F7F8FA] border-t border-[#E4E6EB]">
      {/* Segmented Switcher: Edit Profile | Change Password */}
      {mode !== 'profile' && (
        <div className="px-4 pt-3.5 pb-2">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#E4E6EB]/70">
            <button
              type="button"
              onClick={() => setActiveSubTab('profile')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                activeSubTab === 'profile'
                  ? 'bg-white text-[#1877F2] shadow-xs'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <User className="w-3.5 h-3.5 shrink-0" />
              {tx(language, 'Edit Profile', 'প্রোফাইল সম্পাদনা')}
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('password')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                activeSubTab === 'password'
                  ? 'bg-white text-[#1877F2] shadow-xs'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              {tx(language, 'Change Password', 'পাসওয়ার্ড পরিবর্তন')}
            </button>
          </div>
        </div>
      )}

      {mode !== 'profile' && activeSubTab === 'password' ? (
        <ChangePasswordSection />
      ) : (
        <form onSubmit={handleSaveProfile} className="px-4 pb-10 pt-3.5 space-y-4">
          {/* Role-Protected Institutional Info (Read-Only for self-edit) */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#65676B]" />
                {tx(language, 'Official Institutional Info (Protected)', 'প্রাতিষ্ঠানিক তথ্য (সংরক্ষিত)')}
              </h4>
              <span className="text-[11px] font-semibold text-[#65676B]">
                {tx(language, 'Admin Managed', 'অ্যাডমিন নিয়ন্ত্রিত')}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2">
                <p className="text-[10px] font-semibold text-[#65676B]">
                  {tx(language, 'Role', 'ভূমিকা')}
                </p>
                <p className="font-bold text-[#050505] mt-0.5">{displayRoleLabel}</p>
              </div>
              <div className="rounded-lg bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2">
                <p className="text-[10px] font-semibold text-[#65676B]">
                  {tx(language, 'School Code', 'প্রতিষ্ঠান কোড')}
                </p>
                <p className="font-bold font-mono-num text-[#050505] mt-0.5">
                  {fmtDigits(institutionalSchoolCode, language)}
                </p>
              </div>
              {isStudentAccount ? (
                <>
                  <div className="rounded-lg bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2">
                    <p className="text-[10px] font-semibold text-[#65676B]">
                      {tx(language, 'Class (Play–Five)', 'শ্রেণি (প্লে–পঞ্চম)')}
                    </p>
                    <p className="font-bold text-[#050505] mt-0.5">
                      {studentDisplayClass} ({linkedStudent?.section || 'A'})
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2">
                    <p className="text-[10px] font-semibold text-[#65676B]">
                      {tx(language, 'Roll Number', 'রোল নম্বর')}
                    </p>
                    <p className="font-bold font-mono-num text-[#050505] mt-0.5">
                      {studentDisplayRoll}
                    </p>
                  </div>
                  <div className="col-span-2 rounded-lg bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2">
                    <p className="text-[10px] font-semibold text-[#65676B]">
                      {tx(language, 'Student ID', 'শিক্ষার্থী আইডি')}
                    </p>
                    <p className="font-bold font-mono-num text-[#050505] mt-0.5 truncate">
                      {studentDisplayId}
                    </p>
                  </div>
                </>
              ) : (
                <div className="col-span-2 sm:col-span-1 rounded-lg bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2">
                  <p className="text-[10px] font-semibold text-[#65676B]">
                    {tx(language, 'Account ID', 'অ্যাকাউন্ট আইডি')}
                  </p>
                  <p className="font-bold font-mono-num text-[#050505] mt-0.5 truncate">
                    {currentProfile?.uid || '—'}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Profile Photo (Android/Web Gallery & Camera Support with Preview) */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#050505]">
                {tx(language, 'Profile Photo', 'প্রোফাইল ছবি')}
              </p>
              <span className="text-[11px] text-[#65676B]">
                {tx(language, 'Syncs to Navbar, ID Card & Marksheets', 'নেভবার, আইডি কার্ড ও মার্কশিটে যুক্ত হবে')}
              </span>
            </div>
            <div className="flex items-center gap-3.5 flex-wrap">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={fullName}
                  referrerPolicy="no-referrer"
                  className="w-18 h-18 rounded-2xl object-cover border border-[#E4E6EB] shrink-0"
                />
              ) : (
                <div className="w-18 h-18 rounded-2xl bg-[#1877F2] text-white flex items-center justify-center text-2xl font-bold shrink-0">
                  {(fullName || 'C').charAt(0).toUpperCase()}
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
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                >
                  {processingPhoto ? (
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                  ) : (
                    <ImagePlus className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {processingPhoto
                      ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ হচ্ছে...')
                      : avatarUrl
                        ? tx(language, 'Choose Photo', 'গ্যালারি থেকে ছবি')
                        : tx(language, 'Upload Photo', 'ছবি আপলোড')}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={processingPhoto}
                  onClick={() => photoCameraInputRef.current?.click()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                >
                  <Camera className="w-4 h-4 shrink-0 text-[#65676B]" />
                  <span>{tx(language, 'Camera', 'ক্যামেরা')}</span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={handleRemovePhoto}
                    className="min-h-[40px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-bold text-[#E41E3F] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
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
            {photoError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-200 text-[#E41E3F] px-3 py-2 text-xs font-semibold flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{photoError}</span>
              </div>
            )}
          </div>

          {/* ROLE-SPECIFIC DETAILS CARD */}
          {isStudentAccount ? (
            <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3.5">
              <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                <User className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Student Profile Details', 'শিক্ষার্থীর প্রোফাইল তথ্য')}
              </h4>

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
                    placeholder=""
                    className={`mt-1 w-full h-11 px-3.5 rounded-xl text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 ${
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <OtherGuardianFields
                  idPrefix="settings-student-guardian"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Gender', 'লিঙ্গ')}
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="">{tx(language, 'Select Gender', 'লিঙ্গ নির্বাচন করুন')}</option>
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
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="">{tx(language, 'Select Blood Group', 'রক্তের গ্রুপ নির্বাচন করুন')}</option>
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3.5">
              <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                <User className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Faculty & Admin Profile Details', 'শিক্ষক ও অ্যাডমিন প্রোফাইল তথ্য')}
              </h4>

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
                    placeholder=""
                    className={`mt-1 w-full h-11 px-3.5 rounded-xl text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 ${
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <OtherGuardianFields
                  idPrefix="settings-faculty-guardian"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="">{tx(language, 'Select Blood Group', 'রক্তের গ্রুপ নির্বাচন করুন')}</option>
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <AssignedClassSubjectsEditor
                    rows={assignedClassSubjects}
                    onChange={setAssignedClassSubjects}
                    markSystem={markSystem}
                    language={language}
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
                    placeholder=""
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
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
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Phone Number */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-2.5">
            <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
              <Phone className="w-4 h-4 text-emerald-600" />
              {tx(language, 'Phone Number', 'মোবাইল নম্বর')}
            </h4>
            <div className="flex items-center gap-2 min-w-0">
              <select
                value={phoneCode}
                onChange={(e) => setPhoneCode(e.target.value)}
                className="h-11 px-2.5 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505] shrink-0"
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
                placeholder=""
                className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
            </div>
            <p className="text-[11px] text-[#65676B]">
              {tx(
                language,
                'Duplicate mobile numbers are automatically blocked across all records.',
                'সকল রেকর্ডে একই মোবাইল নম্বর দ্বিতীয়বার ব্যবহার স্বয়ংক্রিয়ভাবে প্রতিরোধ করা হয়।'
              )}
            </p>
          </div>

          {/* Present & Permanent Address */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3">
            <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#1877F2]" />
              {tx(language, 'Present & Permanent Address', 'বর্তমান ও স্থায়ী ঠিকানা')}
            </h4>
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

          {/* Digital Signature (Teacher / Headteacher / Admin only) */}
          {canHaveSignature && (
            <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
                {isHeadteacher ? (
                  <ShieldCheck className="w-4 h-4 text-[#1877F2]" />
                ) : (
                  <PenTool className="w-4 h-4 text-[#1877F2]" />
                )}
                {isHeadteacher
                  ? tx(language, 'Head Teacher Digital Signature', 'প্রধান শিক্ষকের ডিজিটাল স্বাক্ষর')
                  : tx(language, 'Digital Signature (optional)', 'ডিজিটাল স্বাক্ষর (ঐচ্ছিক)')}
              </h4>
              <p className="text-[11px] text-[#65676B]">
                {isHeadteacher
                  ? tx(
                      language,
                      'This official signature appears automatically on Admit Cards, Marksheets, Fee Receipts, and Certificates.',
                      'এই অফিসিয়াল স্বাক্ষরটি স্বয়ংক্রিয়ভাবে প্রবেশপত্র, মার্কশিট, ফি রসিদ ও সনদপত্রে প্রদর্শিত হবে।'
                    )
                  : tx(
                      language,
                      'Draw or upload your personal digital signature. Saved permanently in your profile.',
                      'আপনার ব্যক্তিগত ডিজিটাল স্বাক্ষর আঁকুন অথবা আপলোড করুন। এটি প্রোফাইলে স্থায়ীভাবে সংরক্ষিত থাকবে।'
                    )}
              </p>
              <SignaturePad value={signatureDataUrl} onChange={setSignatureDataUrl} />
            </div>
          )}

          {/* Inline Confirmation & Error Feedback */}
          {saveSuccessMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}
          {saveErrorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-rose-700">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{saveErrorMsg}</span>
            </div>
          )}

          {/* Save / Cancel Action Row */}
          <div className="flex items-center gap-2.5 pt-1">
            {onCancel && (
              <button
                type="button"
                disabled={saving}
                onClick={onCancel}
                className="min-h-[46px] px-5 rounded-xl bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] text-sm font-bold transition-colors disabled:opacity-60"
              >
                {tx(language, 'Cancel', 'বাতিল')}
              </button>
            )}
            <button
              type="submit"
              disabled={saving || processingPhoto}
              className="flex-1 min-h-[46px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {saving
                ? tx(language, 'Saving Profile...', 'প্রোফাইল সংরক্ষণ হচ্ছে...')
                : tx(language, 'Save Profile', 'প্রোফাইল সংরক্ষণ করুন')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
