import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Award,
  Calendar,
  Camera,
  Download,
  Eye,
  FileText,
  Lock,
  MapPin,
  PenTool,
  Phone,
  Printer,
  QrCode,
  Save,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasAddressData,
  normalizeStructuredAddress,
} from '../../lib/bdLocations';
import { fmtDigits, localizeClassName, localizeRole, localizeStatus, tx } from '../../lib/i18n';
import {
  collectPersonNidDocuments,
  computePersonAttendanceStats,
  evaluateTeacherPerformance,
  getPerformanceTierBadgeClass,
} from '../../lib/performance';
import { buildUserProfileQrEntity, downloadEntityQrPng } from '../../lib/qrDownload';
import {
  formatDateDMYDash,
  formatDisplayMobile,
  getOfficialPrintableMeta,
  optimizeProfilePhotoFile,
  parseSmartPhoneInput,
} from '../../lib/utils';
import {
  COUNTRY_CODES,
  type IdentityDocType,
  type StructuredAddress,
  type UploadedDocumentFile,
} from '../../types';
import { AddressFieldsGroup } from '../AddressFieldsGroup';
import {
  DocumentPreviewModal,
  DocumentUploadSection,
  triggerDocumentDownload,
} from '../DocumentUploadSection';
import { SignaturePad } from '../SignaturePad';

export const ProfilePage: React.FC = () => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    linkedStudent,
    staff,
    attendance,
    leaves,
    results,
    notices,
    updateOwnProfile,
    pushToast,
  } = useSchool();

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

  // Personal QR Preview + Download
  const [qrPreviewUrl, setQrPreviewUrl] = useState('');
  const [downloadingQr, setDownloadingQr] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);

  const isHeadteacher =
    currentProfile?.role === 'headteacher' && currentProfile?.status === 'approved';
  const isStudentAccount =
    effectiveRole === 'student' || currentProfile?.role === 'student';
  const isAcademicFaculty =
    currentProfile?.role === 'headteacher' ||
    currentProfile?.role === 'assistant_headteacher' ||
    currentProfile?.role === 'teacher';
  const canHaveSignature = Boolean(currentProfile && !isStudentAccount);

  const linkedStaff = useMemo(() => {
    if (!currentProfile || isStudentAccount) return null;
    return (
      staff.find(
        (m) =>
          (currentProfile.normalizedPhone && m.normalizedPhone === currentProfile.normalizedPhone) ||
          m.ownerId === currentProfile.uid ||
          m.fullName.trim().toLowerCase() === currentProfile.fullName.trim().toLowerCase()
      ) || null
    );
  }, [currentProfile, isStudentAccount, staff]);

  const ownAttendanceStats = useMemo(() => {
    if (isStudentAccount) {
      return computePersonAttendanceStats(
        attendance,
        leaves,
        'student',
        [linkedStudent?.id || '', currentProfile?.uid || ''].filter(Boolean)
      );
    }
    return computePersonAttendanceStats(
      attendance,
      leaves,
      'staff',
      [linkedStaff?.id || '', currentProfile?.uid || ''].filter(Boolean)
    );
  }, [attendance, currentProfile?.uid, isStudentAccount, leaves, linkedStaff?.id, linkedStudent?.id]);

  const ownTeacherPerformance = useMemo(
    () =>
      isStudentAccount
        ? null
        : evaluateTeacherPerformance({
            staffMember: linkedStaff,
            linkedUser: currentProfile,
            attendance,
            leaves,
            results,
            notices,
            settings,
          }),
    [attendance, currentProfile, isStudentAccount, leaves, linkedStaff, notices, results, settings]
  );

  const qrEntity = useMemo(() => {
    if (!currentProfile || isStudentAccount) return null;
    return buildUserProfileQrEntity(currentProfile, linkedStudent, linkedStaff);
  }, [currentProfile, isStudentAccount, linkedStaff, linkedStudent]);

  useEffect(() => {
    if (!qrEntity) return;
    let active = true;
    QRCode.toDataURL(qrEntity.qrValue, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'H',
    })
      .then((url) => {
        if (active) setQrPreviewUrl(url);
      })
      .catch(() => {
        if (active) setQrPreviewUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrEntity]);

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

  const handleDownloadOwnQr = async () => {
    if (!qrEntity) return;
    setDownloadingQr(true);
    try {
      await downloadEntityQrPng(qrEntity, settings, language);
      pushToast('success', tx(language, 'QR Code downloaded as PNG', 'QR কোড PNG হিসেবে ডাউনলোড হয়েছে'));
    } catch {
      pushToast('error', tx(language, 'Unable to download QR code', 'QR কোড ডাউনলোড করা যায়নি'));
    } finally {
      setDownloadingQr(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast('error', tx(language, 'Please select a valid image file.', 'অনুগ্রহ করে সঠিক ছবির ফাইল নির্বাচন করুন।'));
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
          'Profile photo ready. Click "Save Profile Changes" to save.',
          'প্রোফাইল ছবি প্রস্তুত। সংরক্ষণ করতে "প্রোফাইল সংরক্ষণ করুন" বাটনে ক্লিক করুন।'
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : tx(language, 'Unable to process photo', 'ছবি প্রক্রিয়াকরণ করা যায়নি')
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
        err instanceof Error ? err.message : tx(language, 'Unable to update profile', 'প্রোফাইল হালনাগাদ করা যায়নি')
      );
    } finally {
      setSaving(false);
    }
  };

  const addressSummary = formatStructuredAddress(presentAddress);

  const handleDownloadDocument = (docItem: UploadedDocumentFile) => {
    triggerDocumentDownload(docItem);
  };

  // STRICT READ-ONLY STUDENT PROFILE (No Edit/Save/Delete/Upload, No QR Code)
  if (isStudentAccount) {
    const stu = linkedStudent;
    const stuNameEn = stu?.fullName || currentProfile?.fullName || '';
    const stuNameBn = stu?.fullNameBn || currentProfile?.fullNameBn || '';
    const stuFatherEn = stu?.fatherName || currentProfile?.fatherName || '';
    const stuFatherBn = stu?.fatherNameBn || currentProfile?.fatherNameBn || '';
    const stuMotherEn = stu?.motherName || currentProfile?.motherName || '';
    const stuMotherBn = stu?.motherNameBn || currentProfile?.motherNameBn || '';
    const stuAvatar = stu?.avatarUrl || currentProfile?.avatarUrl || '';
    const stuPresentText =
      formatStructuredAddress(stu?.presentAddress || currentProfile?.presentAddress) ||
      stu?.address ||
      '';
    const stuPermanentText =
      (stu?.sameAsPresentAddress || currentProfile?.sameAsPresentAddress)
        ? stuPresentText
        : formatStructuredAddress(stu?.permanentAddress || currentProfile?.permanentAddress) || '';
    const stuDocs = collectPersonNidDocuments({
      nidDocuments: stu?.nidDocuments?.length ? stu.nidDocuments : currentProfile?.nidDocuments,
      identityDocType: stu?.identityDocType || currentProfile?.identityDocType,
      identityDoc: stu?.identityDoc || currentProfile?.identityDoc,
      fatherNidDoc: stu?.fatherNidDoc || currentProfile?.fatherNidDoc,
      motherNidDoc: stu?.motherNidDoc || currentProfile?.motherNidDoc,
    }).map((item) => ({
      label: tx(language, item.labelEn, item.labelBn),
      file: item.doc,
    }));
    const schoolDisplayName =
      language === 'bn'
        ? settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'
        : settings.schoolName || 'Council Collegiate School and College';

    return (
      <div className="space-y-4 pb-6">
        <div className="no-print rounded-2xl border border-blue-200 bg-[#E7F3FF]/70 px-4 py-3 flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-[#1877F2] shrink-0 mt-0.5" />
          <div className="text-xs text-[#050505]">
            <p className="font-bold text-[#1877F2]">
              {tx(language, 'Read-Only Student Profile', 'শুধুমাত্র দেখার জন্য শিক্ষার্থী প্রোফাইল')}
            </p>
            <p className="text-[#65676B] mt-0.5">
              {tx(
                language,
                'Students cannot edit, update, or delete profile records. Contact the Headteacher or Admin if any correction is required.',
                'শিক্ষার্থীরা প্রোফাইলের কোনো তথ্য পরিবর্তন বা মুছে ফেলতে পারবেন না। কোনো সংশোধনের প্রয়োজন হলে প্রধান শিক্ষক বা অ্যাডমিনের সাথে যোগাযোগ করুন।'
              )}
            </p>
          </div>
        </div>

        {/* Printable Official Student Identity Card (NO QR Code) */}
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4">
          <div className="no-print flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-[#050505]">
              {tx(language, 'Official Student Identity Card', 'অফিসিয়াল শিক্ষার্থী পরিচয়পত্র')}
            </h3>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[38px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              {tx(language, 'Print / Download ID Card', 'পরিচয়পত্র প্রিন্ট / ডাউনলোড')}
            </button>
          </div>

          <div className="max-w-md mx-auto rounded-2xl border-2 border-[#0B3B8C] overflow-hidden bg-white">
            <div className="bg-[#0B3B8C] text-white p-4 text-center space-y-1">
              <div className="w-12 h-12 rounded-full bg-white p-0.5 border-2 border-[#D4A017] mx-auto overflow-hidden">
                <img
                  src={schoolLogoUrl}
                  alt={schoolDisplayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-contain"
                />
              </div>
              <h4 className="text-sm font-extrabold leading-tight">{schoolDisplayName}</h4>
              <p className="text-[10px] text-blue-100/90">
                {getOfficialPrintableMeta(settings).locationLine}
              </p>
              <p className="text-[11px] font-bold text-amber-200 tracking-wide">
                {tx(language, 'STUDENT IDENTITY CARD', 'শিক্ষার্থী পরিচয়পত্র')}
              </p>
            </div>

            <div className="p-4 flex items-center gap-3.5">
              {stuAvatar ? (
                <img
                  src={stuAvatar}
                  alt={stuNameEn}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-xl object-cover border border-[#E4E6EB] shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-[#1877F2] text-white flex items-center justify-center text-2xl font-bold shrink-0">
                  {(stuNameEn || 'S').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 text-xs space-y-0.5">
                {stuNameBn && <p className="text-sm font-extrabold text-[#050505]">{stuNameBn}</p>}
                <p className="text-sm font-bold text-[#050505]">{stuNameEn}</p>
                <p className="font-semibold text-[#1877F2]">
                  {localizeClassName(stu?.className || currentProfile?.studentClass, language)} ·{' '}
                  {tx(language, 'Section', 'শাখা')} {stu?.section || 'A'} ·{' '}
                  {tx(language, 'Roll', 'রোল')}{' '}
                  {fmtDigits(stu?.rollNumber || currentProfile?.studentRoll || '—', language)}
                </p>
                <p className="text-[#65676B] font-mono-num">
                  {tx(language, 'Session', 'শিক্ষাবর্ষ')}{' '}
                  {fmtDigits(stu?.session || settings.academicSession, language)}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Read-Only Personal & Academic Details */}
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
              <User className="w-4 h-4 text-[#1877F2]" />
              {tx(language, 'Student & Guardian Information', 'শিক্ষার্থী ও অভিভাবকের তথ্য')}
            </h3>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-bold font-mono-num ${
                ownAttendanceStats.totalDays === 0
                  ? 'bg-slate-100 text-slate-600'
                  : ownAttendanceStats.presentPercent >= 80
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : ownAttendanceStats.presentPercent >= 60
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {tx(language, 'Attendance:', 'উপস্থিতির হার:')}{' '}
              {ownAttendanceStats.totalDays > 0
                ? `${fmtDigits(ownAttendanceStats.presentPercent, language)}% (${fmtDigits(ownAttendanceStats.present, language)}/${fmtDigits(ownAttendanceStats.totalDays, language)})`
                : '—'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-[#F7F8FA] p-3">
              <span className="text-[#65676B] block">{tx(language, 'Full Name (Bangla)', 'পূর্ণ নাম (বাংলায়)')}</span>
              <span className="font-bold text-[#050505]">{stuNameBn || '—'}</span>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-3">
              <span className="text-[#65676B] block">{tx(language, 'Full Name (English)', 'পূর্ণ নাম (ইংরেজিতে)')}</span>
              <span className="font-bold text-[#050505]">{stuNameEn || '—'}</span>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-3">
              <span className="text-[#65676B] block">{tx(language, "Father's Name", 'পিতার নাম')}</span>
              <span className="font-bold text-[#050505]">
                {language === 'bn' ? stuFatherBn || stuFatherEn || '—' : stuFatherEn || stuFatherBn || '—'}
              </span>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-3">
              <span className="text-[#65676B] block">{tx(language, "Mother's Name", 'মাতার নাম')}</span>
              <span className="font-bold text-[#050505]">
                {language === 'bn' ? stuMotherBn || stuMotherEn || '—' : stuMotherEn || stuMotherBn || '—'}
              </span>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-3">
              <span className="text-[#65676B] block">{tx(language, 'Guardian & Mobile', 'অভিভাবক ও মোবাইল')}</span>
              <span className="font-bold text-[#050505] block">
                {stu?.guardianName || currentProfile?.guardianName || '—'}
              </span>
              <span className="font-mono-num text-[#65676B]">
                {formatDisplayMobile(
                  stu?.normalizedPhone || currentProfile?.normalizedPhone,
                  stu?.phoneNumber || currentProfile?.phoneNumber
                ) || '—'}
              </span>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] p-3">
              <span className="text-[#65676B] block">{tx(language, 'Status / Blood Group', 'অবস্থা / রক্তের গ্রুপ')}</span>
              <span className="font-bold text-[#050505]">
                {localizeStatus(stu?.status || currentProfile?.status || 'approved', language)}
                {stu?.bloodGroup ? ` · ${stu.bloodGroup}` : ''}
              </span>
            </div>
            {stuPresentText && (
              <div className="rounded-xl bg-[#F7F8FA] p-3 sm:col-span-2">
                <span className="text-[#65676B] block">{tx(language, 'Present Address', 'বর্তমান ঠিকানা')}</span>
                <span className="font-bold text-[#050505]">{stuPresentText}</span>
              </div>
            )}
            {stuPermanentText && (
              <div className="rounded-xl bg-[#F7F8FA] p-3 sm:col-span-2">
                <span className="text-[#65676B] block">{tx(language, 'Permanent Address', 'স্থায়ী ঠিকানা')}</span>
                <span className="font-bold text-[#050505]">{stuPermanentText}</span>
              </div>
            )}
          </div>
        </div>

        {/* Downloadable Student Documents */}
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#1877F2]" />
            {tx(language, 'My Documents (Download Only)', 'আমার কাগজপত্র (শুধুমাত্র ডাউনলোড)')}
          </h3>
          {stuDocs.length === 0 ? (
            <p className="text-xs text-[#65676B]">
              {tx(
                language,
                'No uploaded documents on file yet.',
                'এখনো কোনো কাগজপত্র সংযুক্ত করা হয়নি।'
              )}
            </p>
          ) : (
            <div className="divide-y divide-[#E4E6EB] rounded-xl border border-[#E4E6EB] overflow-hidden">
              {stuDocs.map((item, idx) => (
                <div
                  key={`${item.label}_${idx}`}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs"
                >
                  <div>
                    <p className="font-bold text-[#050505]">{item.label}</p>
                    <p className="text-[11px] text-[#65676B]">{item.file.name}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(item.file)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] font-bold inline-flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {tx(language, 'View', 'দেখুন')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadDocument(item.file)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {tx(language, 'Download', 'ডাউনলোড')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Identity Header Card — 6-Point Organized Teacher / Staff Summary */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4">
        <div className="flex items-start gap-4 flex-wrap">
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
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-lg font-extrabold text-[#050505] flex items-center gap-2 flex-wrap leading-snug">
              <span>{fullNameBn || fullName || tx(language, 'School Member', 'সদস্য')}</span>
              {ownTeacherPerformance && (
                <span
                  className={`text-xs font-extrabold px-2.5 py-0.5 rounded-md ${getPerformanceTierBadgeClass(ownTeacherPerformance.tier)}`}
                >
                  {ownTeacherPerformance.bracketTitle}
                </span>
              )}
            </h2>
            {fullNameBn && fullName && (
              <p className="text-xs font-semibold text-[#65676B]">{fullName}</p>
            )}
            <div className="flex items-center gap-2 flex-wrap pt-0.5">
              <span className="px-2.5 py-0.5 rounded-md bg-[#E7F3FF] text-[#1877F2] text-[11px] font-bold">
                {localizeRole(effectiveRole, language)}
              </span>
              {designation &&
                designation.toLowerCase() !== localizeRole(effectiveRole, language).toLowerCase() && (
                  <span className="px-2.5 py-0.5 rounded-md bg-[#F0F2F5] text-[#050505] text-[11px] font-semibold">
                    {designation}
                  </span>
                )}
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-mono-num font-bold text-[11px]">
                {tx(language, 'Attendance:', 'উপস্থিতি:')}{' '}
                {fmtDigits(ownAttendanceStats.presentPercent, language)}% (
                {fmtDigits(ownAttendanceStats.present, language)}/
                {fmtDigits(ownAttendanceStats.totalDays, language)})
              </span>
            </div>
            {(() => {
              const ownMobile = formatDisplayMobile(
                currentProfile?.normalizedPhone,
                currentProfile?.phoneNumber
              );
              const ownTel = ownMobile ? `tel:${ownMobile.replace(/[^\d+]/g, '')}` : '';
              return (
                <div className="flex items-center gap-2.5 flex-wrap pt-1">
                  {ownMobile && (
                    <a
                      href={ownTel}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold font-mono-num text-emerald-800"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {ownMobile}
                    </a>
                  )}
                  {addressSummary && (
                    <span className="text-[11px] text-[#65676B] inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#1877F2] shrink-0" />
                      <span className="truncate">{addressSummary}</span>
                    </span>
                  )}
                </div>
              );
            })()}
            <div className="flex items-center gap-2 pt-1.5 flex-wrap">
              <label className="min-h-[30px] px-2.5 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-semibold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer">
                <Camera className="w-3.5 h-3.5 text-[#1877F2]" />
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
                  className="text-xs font-semibold text-[#E41E3F] hover:underline"
                >
                  {tx(language, 'Remove Photo', 'ছবি মুছুন')}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-3 border-t border-[#E4E6EB] text-xs">
          <div className="rounded-xl bg-[#F7F8FA] p-2.5">
            <span className="text-[11px] font-semibold text-[#65676B] flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-[#1877F2]" />
              {tx(language, 'Joining Date', 'যোগদানের তারিখ')}
            </span>
            <p className="font-bold font-mono-num text-[#050505] mt-0.5">
              {linkedStaff?.joiningDate
                ? formatDateDMYDash(linkedStaff.joiningDate, language)
                : '—'}
            </p>
          </div>
          <div className="rounded-xl bg-[#F7F8FA] p-2.5">
            <span className="text-[11px] font-semibold text-[#65676B] block">
              {tx(language, 'Educational Qualification', 'শিক্ষাগত যোগ্যতা')}
            </span>
            <p className="font-bold text-[#050505] mt-0.5">{qualification.trim() || '—'}</p>
          </div>
          <div className="rounded-xl bg-[#F7F8FA] p-2.5">
            <span className="text-[11px] font-semibold text-[#65676B] block">
              {tx(language, 'Assigned Classes', 'দায়িত্বপ্রাপ্ত শ্রেণি')}
            </span>
            <p className="font-bold text-[#050505] mt-0.5">{assignedClassesText.trim() || '—'}</p>
          </div>
          <div className="rounded-xl bg-[#F7F8FA] p-2.5">
            <span className="text-[11px] font-semibold text-[#65676B] block">
              {tx(language, 'Subjects Taught', 'পাঠদানের বিষয়সমূহ')}
            </span>
            <p className="font-bold text-[#050505] mt-0.5">{subjectsText.trim() || '—'}</p>
          </div>
        </div>
      </div>

      {/* Personal Attendance QR Code & PNG Download Card */}
      {qrEntity && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {qrPreviewUrl ? (
              <img
                src={qrPreviewUrl}
                alt={tx(language, 'Attendance QR Code', 'উপস্থিতি QR কোড')}
                className="w-24 h-24 rounded-xl border border-[#E4E6EB] p-1 bg-white shrink-0"
              />
            ) : (
              <div className="w-24 h-24 rounded-xl bg-[#F0F2F5] flex items-center justify-center shrink-0">
                <QrCode className="w-10 h-10 text-[#65676B]" />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#050505] flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Personal Attendance QR Code', 'ব্যক্তিগত উপস্থিতি QR কোড')}
              </h3>
              <p className="text-xs text-[#65676B] mt-0.5">
                {language === 'bn' ? qrEntity.subtitleBn : qrEntity.subtitleEn}
              </p>
              <p className="text-[11px] font-mono-num text-[#65676B] mt-1 truncate max-w-[260px]">
                {qrEntity.qrValue}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={downloadingQr}
            onClick={() => void handleDownloadOwnQr()}
            className="w-full sm:w-auto min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <Download className="w-4 h-4" />
            {downloadingQr
              ? tx(language, 'Downloading...', 'ডাউনলোড হচ্ছে...')
              : tx(language, 'Download QR Code', 'QR কোড ডাউনলোড')}
          </button>
        </div>
      )}

      {/* Profile Information Form */}
      <form onSubmit={handleSaveProfile} className="space-y-4">
        {/* Bilingual Personal & Parents' Details — Bangla Name FIRST, English Name immediately below */}
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3.5">
          <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
            <User className="w-4 h-4 text-[#1877F2]" />
            {tx(language, 'Personal & Parents Details', 'ব্যক্তিগত ও অভিভাবকের তথ্য')}
          </h3>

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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, "Father's Name (Bangla)", 'পিতার নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={fatherNameBn}
                    onChange={(e) => setFatherNameBn(e.target.value)}
                    placeholder={tx(language, "Enter father's name in Bangla", 'পিতার পূর্ণ নাম বাংলায় লিখুন')}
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
                    placeholder={tx(language, "Enter father's name in English", 'পিতার পূর্ণ নাম ইংরেজিতে লিখুন')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, "Mother's Name (Bangla)", 'মাতার নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={motherNameBn}
                    onChange={(e) => setMotherNameBn(e.target.value)}
                    placeholder={tx(language, "Enter mother's name in Bangla", 'মাতার পূর্ণ নাম বাংলায় লিখুন')}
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
                    placeholder={tx(language, "Enter mother's name in English", 'মাতার পূর্ণ নাম ইংরেজিতে লিখুন')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {!isStudentAccount && (
              <>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Designation', 'পদবি')}
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder={tx(language, 'e.g., Headteacher / Senior Teacher', 'যেমন: প্রধান শিক্ষক / সিনিয়র শিক্ষক')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1">
                    <Award className="w-3.5 h-3.5" />
                    {tx(language, 'Academic Qualification', 'শিক্ষাগত যোগ্যতা')}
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
              </>
            )}

            {isAcademicFaculty && (
              <>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Assigned Classes (optional)', 'দায়িত্বপ্রাপ্ত শ্রেণি (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    value={assignedClassesText}
                    onChange={(e) => setAssignedClassesText(e.target.value)}
                    placeholder={tx(language, 'e.g., Play, Nursery, One, Five', 'যেমন: প্লে, নার্সারি, প্রথম, পঞ্চম')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#65676B]">
                    {tx(language, 'Subjects (optional)', 'দায়িত্বপ্রাপ্ত বিষয় (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    value={subjectsText}
                    onChange={(e) => setSubjectsText(e.target.value)}
                    placeholder={tx(language, 'e.g., Bangla, English, Mathematics', 'যেমন: বাংলা, ইংরেজি, গণিত')}
                    className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2">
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
                className="mt-1 w-full p-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] resize-none"
              />
            </div>
          </div>
        </div>

        {/* Present & Permanent Address */}
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#1877F2]" />
            {tx(language, 'Address Details', 'ঠিকানার বিবরণ')}
          </h3>
          <AddressFieldsGroup
            presentAddress={presentAddress}
            permanentAddress={permanentAddress}
            sameAsPresent={sameAsPresentAddress}
            onChangePresent={setPresentAddress}
            onChangePermanent={setPermanentAddress}
            onToggleSameAsPresent={setSameAsPresentAddress}
          />
        </div>

        {/* Document & Certificate Uploads */}
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#1877F2]" />
            {isStudentAccount
              ? tx(language, 'Student & Parents Identity Documents', 'শিক্ষার্থী ও অভিভাবকের পরিচয়পত্র')
              : tx(language, 'Identity, Academic & Training Certificates', 'পরিচয়পত্র, শিক্ষাগত ও প্রশিক্ষণ সনদ')}
          </h3>
          <DocumentUploadSection
            mode={isStudentAccount ? 'student' : 'staff'}
            identityDocType={identityDocType}
            identityDoc={identityDoc}
            onChangeIdentityDocType={setIdentityDocType}
            onChangeIdentityDoc={setIdentityDoc}
            nidDocuments={nidDocuments}
            onChangeNidDocuments={setNidDocuments}
            fatherNidDoc={fatherNidDoc}
            motherNidDoc={motherNidDoc}
            onChangeFatherNidDoc={isStudentAccount ? setFatherNidDoc : undefined}
            onChangeMotherNidDoc={isStudentAccount ? setMotherNidDoc : undefined}
            academicCertificates={academicCertificates}
            trainingCertificates={trainingCertificates}
            onChangeAcademicCertificates={!isStudentAccount ? setAcademicCertificates : undefined}
            onChangeTrainingCertificates={!isStudentAccount ? setTrainingCertificates : undefined}
          />
        </div>

        {/* Mobile Number */}
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3.5">
          <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
            <Phone className="w-4 h-4 text-emerald-600" />
            {tx(language, 'Mobile Number', 'মোবাইল নম্বর')}
          </h3>
          <div className="flex items-center gap-2">
            <select
              value={phoneCode}
              onChange={(e) => setPhoneCode(e.target.value)}
              className="h-11 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] shrink-0"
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
              className="flex-1 h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            />
          </div>
          <p className="text-xs text-[#65676B]">
            {tx(
              language,
              'Duplicate mobile numbers are automatically blocked across all records.',
              'সকল রেকর্ডে একই মোবাইল নম্বর দ্বিতীয়বার ব্যবহার স্বয়ংক্রিয়ভাবে প্রতিরোধ করা হয়।'
            )}
          </p>
        </div>

        {/* Digital Signature */}
        {canHaveSignature && (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
              {isHeadteacher ? (
                <ShieldCheck className="w-4 h-4 text-[#1877F2]" />
              ) : (
                <PenTool className="w-4 h-4 text-[#1877F2]" />
              )}
              {isHeadteacher
                ? tx(language, 'Head Teacher Digital Signature', 'প্রধান শিক্ষকের ডিজিটাল স্বাক্ষর')
                : tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
            </h3>
            <p className="text-xs text-[#65676B]">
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
          className="w-full min-h-[48px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          {saving
            ? tx(language, 'Saving Profile...', 'প্রোফাইল সংরক্ষণ হচ্ছে...')
            : tx(language, 'Save Profile Changes', 'প্রোফাইল সংরক্ষণ করুন')}
        </button>
      </form>
    </div>
  );
};
