import React, { useEffect, useState } from 'react';
import {
  Award,
  Camera,
  FileText,
  KeyRound,
  Lock,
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
  hasAddressData,
  normalizeStructuredAddress,
} from '../lib/bdLocations';
import { tx } from '../lib/i18n';
import { optimizeProfilePhotoFile, parseSmartPhoneInput } from '../lib/utils';
import {
  COUNTRY_CODES,
  type IdentityDocType,
  type StructuredAddress,
  type UploadedDocumentFile,
} from '../types';
import { AddressFieldsGroup } from './AddressFieldsGroup';
import { ChangePasswordSection } from './ChangePasswordSection';
import { DocumentUploadSection } from './DocumentUploadSection';
import { SignaturePad } from './SignaturePad';

interface PersonalInfoSettingsSectionProps {
  initialTab?: 'profile' | 'password';
  tabNonce?: number;
  mode?: 'profile' | 'both';
}

export const PersonalInfoSettingsSection: React.FC<PersonalInfoSettingsSectionProps> = ({
  initialTab = 'profile',
  tabNonce = 0,
  mode = 'both',
}) => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    language,
    settings,
    updateOwnProfile,
    pushToast,
  } = useSchool();

  const isHeadteacher =
    currentProfile?.role === 'headteacher' && currentProfile?.status === 'approved';
  const isStudentAccount =
    effectiveRole === 'student' || currentProfile?.role === 'student';
  const isAcademicFaculty =
    currentProfile?.role === 'headteacher' ||
    currentProfile?.role === 'assistant_headteacher' ||
    currentProfile?.role === 'teacher';
  const canHaveSignature = Boolean(currentProfile && !isStudentAccount);

  const [activeSubTab, setActiveSubTab] = useState<'profile' | 'password'>(
    isStudentAccount ? 'password' : initialTab
  );

  useEffect(() => {
    if (isStudentAccount) {
      setActiveSubTab('password');
    } else if (tabNonce > 0) {
      setActiveSubTab(initialTab);
    }
  }, [initialTab, isStudentAccount, tabNonce]);

  const [fullName, setFullName] = useState('');
  const [fullNameBn, setFullNameBn] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [fatherNameBn, setFatherNameBn] = useState('');
  const [motherName, setMotherName] = useState('');
  const [motherNameBn, setMotherNameBn] = useState('');
  const [designation, setDesignation] = useState('');
  const [qualification, setQualification] = useState('');
  const [assignedClassesText, setAssignedClassesText] = useState('');
  const [subjectsText, setSubjectsText] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [phoneCode, setPhoneCode] = useState('+880');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [presentAddress, setPresentAddress] = useState<StructuredAddress>(createEmptyAddress());
  const [permanentAddress, setPermanentAddress] = useState<StructuredAddress>(createEmptyAddress());
  const [sameAsPresentAddress, setSameAsPresentAddress] = useState(false);
  const [identityDocType, setIdentityDocType] = useState<IdentityDocType>('nid');
  const [identityDoc, setIdentityDoc] = useState<UploadedDocumentFile | null>(null);
  const [fatherNidDoc, setFatherNidDoc] = useState<UploadedDocumentFile | null>(null);
  const [motherNidDoc, setMotherNidDoc] = useState<UploadedDocumentFile | null>(null);
  const [nidDocuments, setNidDocuments] = useState<UploadedDocumentFile[]>([]);
  const [academicCertificates, setAcademicCertificates] = useState<UploadedDocumentFile[]>([]);
  const [trainingCertificates, setTrainingCertificates] = useState<UploadedDocumentFile[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!currentProfile) return;
    setFullName(currentProfile.fullName || authUser?.displayName || '');
    setFullNameBn(currentProfile.fullNameBn || '');
    setFatherName(currentProfile.fatherName || '');
    setFatherNameBn(currentProfile.fatherNameBn || '');
    setMotherName(currentProfile.motherName || '');
    setMotherNameBn(currentProfile.motherNameBn || '');
    setDesignation(currentProfile.designation || '');
    setQualification(currentProfile.qualification || '');
    setAssignedClassesText((currentProfile.assignedClasses || []).join(', '));
    setSubjectsText((currentProfile.subjects || []).join(', '));
    setBio(currentProfile.bio || '');
    setAvatarUrl(currentProfile.avatarUrl || '');
    setPhoneCode(currentProfile.phoneCode || '+880');
    setPhoneNumber(currentProfile.phoneNumber || '');
    setSignatureDataUrl(
      currentProfile.signatureDataUrl ||
        (currentProfile.role === 'headteacher' && currentProfile.status === 'approved'
          ? settings.headteacherSignature || ''
          : '')
    );
    const nextPresent = normalizeStructuredAddress(currentProfile.presentAddress);
    const nextSame = Boolean(currentProfile.sameAsPresentAddress);
    setPresentAddress(nextPresent);
    setSameAsPresentAddress(nextSame);
    setPermanentAddress(
      nextSame ? nextPresent : normalizeStructuredAddress(currentProfile.permanentAddress)
    );
    setIdentityDocType(
      currentProfile.identityDocType ||
        (currentProfile.role === 'student' ? 'birth_certificate' : 'nid')
    );
    setIdentityDoc(currentProfile.identityDoc || null);
    setFatherNidDoc(currentProfile.fatherNidDoc || null);
    setMotherNidDoc(currentProfile.motherNidDoc || null);
    setNidDocuments(currentProfile.nidDocuments || []);
    setAcademicCertificates(currentProfile.academicCertificates || []);
    setTrainingCertificates(currentProfile.trainingCertificates || []);
  }, [authUser?.displayName, currentProfile, settings.headteacherSignature]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast(
        'error',
        tx(language, 'Please select a valid image file.', 'অনুগ্রহ করে সঠিক ছবির ফাইল নির্বাচন করুন।')
      );
      return;
    }
    setProcessingPhoto(true);
    try {
      const optimized = await optimizeProfilePhotoFile(file);
      setAvatarUrl(optimized);
      pushToast(
        'info',
        tx(
          language,
          'Profile photo updated. Tap "Save Profile Changes" to apply.',
          'প্রোফাইল ছবি নির্বাচিত হয়েছে। সংরক্ষণ করতে "প্রোফাইল সংরক্ষণ করুন" বাটনে ক্লিক করুন।'
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to process photo', 'ছবি প্রক্রিয়াকরণ করা যায়নি')
      );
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
    setSaving(true);
    const assignedClasses = assignedClassesText
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 15);
    const subjects = subjectsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    const resolvedPermanent = sameAsPresentAddress ? presentAddress : permanentAddress;
    try {
      await updateOwnProfile({
        fullName,
        fullNameBn: fullNameBn.trim(),
        fatherName: fatherName.trim(),
        fatherNameBn: fatherNameBn.trim(),
        motherName: motherName.trim(),
        motherNameBn: motherNameBn.trim(),
        designation,
        qualification,
        avatarUrl,
        bio: bio.trim().slice(0, 500),
        ...(isAcademicFaculty ? { assignedClasses, subjects } : {}),
        phoneCode,
        phoneNumber,
        presentAddress: hasAddressData(presentAddress) ? presentAddress : undefined,
        permanentAddress: hasAddressData(resolvedPermanent) ? resolvedPermanent : undefined,
        sameAsPresentAddress,
        identityDocType,
        identityDoc,
        nidDocuments,
        ...(isStudentAccount
          ? { fatherNidDoc, motherNidDoc }
          : { academicCertificates, trainingCertificates }),
        ...(canHaveSignature ? { signatureDataUrl } : {}),
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to update profile', 'প্রোফাইল হালনাগাদ করা যায়নি')
      );
    } finally {
      setSaving(false);
    }
  };

  // Student accounts: profile fields are strictly read-only
  if (isStudentAccount) {
    return (
      <div className="bg-[#F7F8FA] border-t border-[#E4E6EB]">
        <div className="px-4 py-3.5">
          <div className="rounded-xl border border-blue-200 bg-[#E7F3FF]/70 px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#050505]">
            <Lock className="w-4 h-4 text-[#1877F2] shrink-0 mt-0.5" />
            <p className="text-[#65676B] leading-relaxed">
              {mode === 'profile'
                ? tx(
                    language,
                    'Student personal records are managed by the Headteacher/Admin. To update your password, open the "Change Password" drop-down below.',
                    'শিক্ষার্থীর ব্যক্তিগত তথ্য প্রধান শিক্ষক বা অ্যাডমিন কর্তৃক পরিচালিত হয়। পাসওয়ার্ড পরিবর্তন করতে নিচের "পাসওয়ার্ড পরিবর্তন" ড্রপ-ডাউনটি খুলুন।'
                  )
                : tx(
                    language,
                    'Student personal records are managed by the Headteacher/Admin. You can update your login password below.',
                    'শিক্ষার্থীর ব্যক্তিগত তথ্য প্রধান শিক্ষক বা অ্যাডমিন কর্তৃক পরিচালিত হয়। আপনি নিচে থেকে আপনার লগইন পাসওয়ার্ড পরিবর্তন করতে পারবেন।'
                  )}
            </p>
          </div>
        </div>
        {mode !== 'profile' && <ChangePasswordSection />}
      </div>
    );
  }

  return (
    <div className="bg-[#F7F8FA] border-t border-[#E4E6EB]">
      {/* Optional Segmented Switcher when used in combined mode */}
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
        <form onSubmit={handleSaveProfile} className="px-4 pb-16 pt-3.5 space-y-5">
          {/* Profile Photo Controls (Moved here from My Profile) */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3">
            <p className="text-xs font-bold text-[#050505]">
              {tx(language, 'Profile Photo', 'প্রোফাইল ছবি')}
            </p>
            <div className="flex items-center gap-3.5 flex-wrap">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={fullNameBn || fullName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover border border-[#E4E6EB] shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-[#1877F2] text-white flex items-center justify-center text-2xl font-bold shrink-0">
                  {(fullNameBn || fullName || 'C').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="flex items-center gap-2 flex-wrap">
                <label className="min-h-[40px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                  <Camera className="w-4 h-4 shrink-0" />
                  {processingPhoto
                    ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ হচ্ছে...')
                    : avatarUrl
                      ? tx(language, 'Change Photo', 'ছবি পরিবর্তন')
                      : tx(language, 'Upload Photo', 'ছবি আপলোড')}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="min-h-[40px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-bold text-[#E41E3F] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    {tx(language, 'Remove Photo', 'ছবি মুছুন')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Personal, Parents & Professional Details */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3.5">
            <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
              <User className="w-4 h-4 text-[#1877F2]" />
              {tx(language, 'Personal & Professional Details', 'ব্যক্তিগত ও পেশাগত তথ্য')}
            </h4>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[#65676B]">
                  {tx(language, 'Full Name (Bangla)', 'পূর্ণ নাম (বাংলায়)')}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={fullNameBn}
                  onChange={(e) => setFullNameBn(e.target.value)}
                  placeholder={tx(language, 'Enter full name in Bangla', 'বাংলায় পূর্ণ নাম লিখুন')}
                  className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#65676B]">
                  {tx(language, 'Full Name (English) *', 'পূর্ণ নাম (ইংরেজিতে) *')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={tx(language, 'Enter full name in English', 'ইংরেজিতে পূর্ণ নাম লিখুন')}
                  className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, "Father's Name (Bangla)", 'পিতার নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={fatherNameBn}
                    onChange={(e) => setFatherNameBn(e.target.value)}
                    placeholder={tx(language, "Father's name in Bangla", 'পিতার নাম বাংলায়')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, "Father's Name (English)", 'পিতার নাম (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={fatherName}
                    onChange={(e) => setFatherName(e.target.value)}
                    placeholder={tx(language, "Father's name in English", 'পিতার নাম ইংরেজিতে')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, "Mother's Name (Bangla)", 'মাতার নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={motherNameBn}
                    onChange={(e) => setMotherNameBn(e.target.value)}
                    placeholder={tx(language, "Mother's name in Bangla", 'মাতার নাম বাংলায়')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, "Mother's Name (English)", 'মাতার নাম (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={motherName}
                    onChange={(e) => setMotherName(e.target.value)}
                    placeholder={tx(language, "Mother's name in English", 'মাতার নাম ইংরেজিতে')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Designation', 'পদবি')}
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder={tx(
                      language,
                      'e.g., Headteacher / Senior Teacher',
                      'যেমন: প্রধান শিক্ষক / সিনিয়র শিক্ষক'
                    )}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Award className="w-3.5 h-3.5" />
                    {tx(language, 'Educational Qualification', 'শিক্ষাগত যোগ্যতা')}
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={qualification}
                    onChange={(e) => setQualification(e.target.value)}
                    placeholder={tx(language, 'e.g., M.A., M.Ed.', 'যেমন: এম.এ., এম.এড.')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </div>

              {isAcademicFaculty && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Assigned Classes (optional)', 'দায়িত্বপ্রাপ্ত শ্রেণি (ঐচ্ছিক)')}
                    </label>
                    <input
                      type="text"
                      value={assignedClassesText}
                      onChange={(e) => setAssignedClassesText(e.target.value)}
                      placeholder={tx(
                        language,
                        'e.g., Play, Nursery, One, Five',
                        'যেমন: প্লে, নার্সারি, প্রথম, পঞ্চম'
                      )}
                      className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#65676B]">
                      {tx(language, 'Subjects Taught (optional)', 'পাঠদানের বিষয়সমূহ (ঐচ্ছিক)')}
                    </label>
                    <input
                      type="text"
                      value={subjectsText}
                      onChange={(e) => setSubjectsText(e.target.value)}
                      placeholder={tx(
                        language,
                        'e.g., Bangla, English, Mathematics',
                        'যেমন: বাংলা, ইংরেজি, গণিত'
                      )}
                      className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-[#65676B]">
                  {tx(language, 'Bio (optional)', 'সংক্ষিপ্ত পরিচিতি (ঐচ্ছিক)')}
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={tx(
                    language,
                    'Write a brief bio for your school directory profile...',
                    'আপনার সংক্ষিপ্ত পরিচিতি লিখুন...'
                  )}
                  className="mt-1 w-full p-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] resize-none"
                />
              </div>
            </div>
          </div>

          {/* Mobile Number */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-2.5">
            <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
              <Phone className="w-4 h-4 text-emerald-600" />
              {tx(language, 'Mobile Number', 'মোবাইল নম্বর')}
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
                placeholder="1712345678"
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
              {tx(language, 'Address Details', 'ঠিকানার বিবরণ')}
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

          {/* Identity, Academic & Training Certificates */}
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3">
            <h4 className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#1877F2]" />
              {tx(
                language,
                'Identity, Academic & Training Certificates',
                'পরিচয়পত্র, শিক্ষাগত ও প্রশিক্ষণ সনদ'
              )}
            </h4>
            <DocumentUploadSection
              mode="staff"
              identityDocType={identityDocType}
              identityDoc={identityDoc}
              onChangeIdentityDocType={setIdentityDocType}
              onChangeIdentityDoc={setIdentityDoc}
              nidDocuments={nidDocuments}
              onChangeNidDocuments={setNidDocuments}
              academicCertificates={academicCertificates}
              trainingCertificates={trainingCertificates}
              onChangeAcademicCertificates={setAcademicCertificates}
              onChangeTrainingCertificates={setTrainingCertificates}
            />
          </div>

          {/* Digital Signature */}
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
                  : tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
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

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[46px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving
              ? tx(language, 'Saving Profile...', 'প্রোফাইল সংরক্ষণ হচ্ছে...')
              : tx(language, 'Save Profile Changes', 'প্রোফাইল সংরক্ষণ করুন')}
          </button>
        </form>
      )}
    </div>
  );
};
