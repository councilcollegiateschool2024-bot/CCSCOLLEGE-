import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  Mail,
  Pencil,
  Phone,
  QrCode,
  Settings,
  Wallet,
  X,
} from 'lucide-react';
import { downloadPDF } from '../../lib/universalDownload';
import { useSchool } from '../../context/SchoolContext';
import { formatStructuredAddress } from '../../lib/bdLocations';
import { fmtDigits, localizeClassName, localizeRole, localizeStatus, tx } from '../../lib/i18n';
import {
  collectPersonNidDocuments,
  computePersonAttendanceStats,
  evaluateTeacherPerformance,
} from '../../lib/performance';
import { buildUserProfileQrEntity, downloadEntityQrPng } from '../../lib/qrDownload';
import {
  formatDateDMYDash,
  formatDisplayMobile,
  getOfficialPrintableMeta,
  isSamePhoneNumber,
} from '../../lib/utils';
import type { UploadedDocumentFile } from '../../types';
import { AssignedClassSubjectsDisplay } from '../AssignedClassSubjectsEditor';
import {
  DocumentPreviewModal,
  triggerDocumentDownload,
} from '../DocumentUploadSection';
import { PersonalInfoSettingsSection } from '../PersonalInfoSettingsSection';
import { SiblingBadge, SiblingsInSchoolCard } from '../SiblingsInfoCard';
import { StudentFeeLedgerView } from '../StudentFeeLedgerView';
import { StudentAdmissionHistoryCard } from '../StudentAdmissionHistoryCard';
import { findSiblingsForStudent } from '../../lib/siblings';

interface ProfilePageProps {
  onOpenPersonalSettings?: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ onOpenPersonalSettings }) => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    linkedStudent,
    students,
    familySiblings,
    switchSiblingAccount,
    staff,
    attendance,
    leaves,
    fees,
    results,
    notices,
    pushToast,
  } = useSchool();

  const [isEditing, setIsEditing] = useState(false);
  const [justSavedBanner, setJustSavedBanner] = useState(false);
  const [qrPreviewUrl, setQrPreviewUrl] = useState('');
  const [downloadingQr, setDownloadingQr] = useState(false);
  const [downloadingIdPdf, setDownloadingIdPdf] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);
  const [switchingSiblingUid, setSwitchingSiblingUid] = useState<string | null>(null);

  const isStudentAccount =
    effectiveRole === 'student' || currentProfile?.role === 'student';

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
  }, [
    attendance,
    currentProfile?.uid,
    isStudentAccount,
    leaves,
    linkedStaff?.id,
    linkedStudent?.id,
  ]);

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
    [
      attendance,
      currentProfile,
      isStudentAccount,
      leaves,
      linkedStaff,
      notices,
      results,
      settings,
    ]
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

  const handleDownloadOwnQr = async () => {
    if (!qrEntity) return;
    setDownloadingQr(true);
    try {
      await downloadEntityQrPng(qrEntity, settings, language);
      pushToast(
        'success',
        tx(language, 'QR Code downloaded as PNG', 'QR কোড PNG হিসেবে ডাউনলোড হয়েছে')
      );
    } catch {
      pushToast(
        'error',
        tx(language, 'Unable to download QR code', 'QR কোড ডাউনলোড করা যায়নি')
      );
    } finally {
      setDownloadingQr(false);
    }
  };

  const attendanceColorClass =
    ownAttendanceStats.totalDays === 0
      ? 'text-[#65676B]'
      : ownAttendanceStats.presentPercent >= 80
        ? 'text-emerald-700'
        : ownAttendanceStats.presentPercent >= 60
          ? 'text-amber-700'
          : 'text-rose-700';

  const attendanceSummaryText =
    ownAttendanceStats.totalDays > 0
      ? `${fmtDigits(ownAttendanceStats.presentPercent, language)}% (${fmtDigits(ownAttendanceStats.present, language)}/${fmtDigits(ownAttendanceStats.totalDays, language)})`
      : '—';

  // INTERACTIVE EDIT MODE FOR ALL USER ROLES (Admin, Headteacher, Teacher, Staff, Accountant, Student)
  if (isEditing) {
    return (
      <div className="pb-28 w-full max-w-full">
        <div className="bg-white rounded-2xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.06)] overflow-hidden">
          <div className="px-5 py-4 flex items-center justify-between gap-3 bg-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="w-9 h-9 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] flex items-center justify-center shrink-0 transition-colors"
                aria-label={tx(language, 'Back to Profile', 'প্রোফাইলে ফিরে যান')}
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-[#050505] truncate">
                  {tx(language, 'Edit Profile', 'প্রোফাইল সম্পাদনা')}
                </h2>
                <p className="text-xs text-[#65676B] truncate">
                  {tx(
                    language,
                    'Update your photo, personal details, or password',
                    'আপনার ছবি, ব্যক্তিগত তথ্য বা পাসওয়ার্ড হালনাগাদ করুন'
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              {tx(language, 'Close', 'বন্ধ করুন')}
            </button>
          </div>
          <PersonalInfoSettingsSection
            mode="both"
            initialTab="profile"
            onCancel={() => setIsEditing(false)}
            onSaved={() => {
              setIsEditing(false);
              setJustSavedBanner(true);
            }}
          />
        </div>
      </div>
    );
  }

  // UNIFIED STUDENT PROFILE CARD WITH INTERACTIVE EDIT BUTTON
  if (isStudentAccount) {
    const stu = linkedStudent;
    const stuNameEn = currentProfile?.fullName || stu?.fullName || '';
    const stuNameBn = currentProfile?.fullNameBn || stu?.fullNameBn || '';
    const stuFatherEn = currentProfile?.fatherName || stu?.fatherName || '';
    const stuFatherBn = currentProfile?.fatherNameBn || stu?.fatherNameBn || '';
    const stuMotherEn = currentProfile?.motherName || stu?.motherName || '';
    const stuMotherBn = currentProfile?.motherNameBn || stu?.motherNameBn || '';
    const stuAvatar = currentProfile?.avatarUrl || stu?.avatarUrl || '';
    const stuBloodGroup = currentProfile?.bloodGroup || stu?.bloodGroup || '';
    const stuEmail =
      currentProfile?.email && !currentProfile.email.endsWith('@ccs.school')
        ? currentProfile.email
        : '';
    const stuBio = currentProfile?.bio || '';
    const stuPresentText =
      currentProfile?.address ||
      formatStructuredAddress(currentProfile?.presentAddress || stu?.presentAddress) ||
      stu?.address ||
      '';
    const stuPermanentText =
      currentProfile?.sameAsPresentAddress || stu?.sameAsPresentAddress
        ? stuPresentText
        : formatStructuredAddress(currentProfile?.permanentAddress || stu?.permanentAddress) || '';
    const stuMobile = formatDisplayMobile(
      currentProfile?.normalizedPhone || stu?.normalizedPhone,
      currentProfile?.phoneNumber || stu?.phoneNumber
    );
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
    const stuSiblings = findSiblingsForStudent(
      {
        id: stu?.id || currentProfile?.linkedStudentId || currentProfile?.uid || '',
        normalizedPhone: stu?.normalizedPhone || currentProfile?.normalizedPhone,
        phoneCode: stu?.phoneCode || currentProfile?.phoneCode,
        phoneNumber: stu?.phoneNumber || currentProfile?.phoneNumber,
        fatherName: stuFatherEn,
        motherName: stuMotherEn,
      },
      students,
      familySiblings
    );

    return (
      <div className="pb-28 w-full max-w-full space-y-3">
        {justSavedBanner && (
          <div className="no-print rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-2 text-xs font-bold text-emerald-800">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              {tx(language, 'Profile updated successfully!', 'প্রোফাইল সফলভাবে হালনাগাদ হয়েছে!')}
            </span>
            <button
              type="button"
              onClick={() => setJustSavedBanner(false)}
              className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-700"
              aria-label="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.06)] overflow-hidden divide-y divide-[#E4E6EB]">
          {/* Section 1: Identity Header & Printable Official ID Card */}
          <div className="p-5 sm:p-6 space-y-4">
            <div className="no-print flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-extrabold text-[#050505]">
                    {tx(language, 'My Student Profile', 'আমার শিক্ষার্থী প্রোফাইল')}
                  </h2>
                  <SiblingBadge count={stuSiblings.length} language={language} compact />
                </div>
                <p className="text-xs text-[#65676B]">
                  {tx(
                    language,
                    'Official student identity & personal profile',
                    'অফিসিয়াল শিক্ষার্থী পরিচয় ও ব্যক্তিগত প্রোফাইল'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setJustSavedBanner(false);
                    setIsEditing(true);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {tx(language, 'Edit Profile', 'প্রোফাইল সম্পাদনা')}
                </button>
                <button
                  type="button"
                  disabled={downloadingIdPdf}
                  onClick={async () => {
                    if (downloadingIdPdf) return;
                    setDownloadingIdPdf(true);
                    try {
                      const safeName = (stuNameEn || 'Student').replace(/[^a-zA-Z0-9._-]+/g, '_');
                      const outcome = await downloadPDF(
                        'student-id-card-print-area',
                        `Student_ID_Card_${safeName}.pdf`,
                        {
                          orientation: 'portrait',
                          marginMm: 22,
                          minCaptureWidth: 440,
                          multiPage: false,
                          dialogTitle: 'Open or Save Student ID Card PDF',
                        }
                      );
                      if (outcome !== 'cancelled') {
                        pushToast(
                          'success',
                          tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
                        );
                      }
                    } catch {
                      pushToast(
                        'error',
                        tx(language, 'Could not generate ID Card PDF.', 'পরিচয়পত্র PDF তৈরি করা যায়নি।')
                      );
                    } finally {
                      setDownloadingIdPdf(false);
                    }
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {downloadingIdPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {downloadingIdPdf
                    ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                    : tx(language, 'Download ID Card (PDF)', 'পরিচয়পত্র ডাউনলোড (PDF)')}
                </button>
              </div>
            </div>

            {/* Official Printable Student ID Card */}
            <div
              id="student-id-card-print-area"
              className="max-w-md mx-auto rounded-xl border-2 border-[#0B3B8C] overflow-hidden bg-white"
            >
              <div className="bg-[#0B3B8C] text-white p-3.5 text-center space-y-1">
                <div className="w-11 h-11 rounded-full bg-white p-0.5 border-2 border-[#D4A017] mx-auto overflow-hidden">
                  <img
                    src={schoolLogoUrl}
                    alt={schoolDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-contain"
                  />
                </div>
                <h3 className="text-sm font-extrabold leading-tight">{schoolDisplayName}</h3>
                <p className="text-[10px] text-blue-100/90">
                  {getOfficialPrintableMeta(settings).locationLine}
                </p>
                <p className="text-[11px] font-bold text-amber-200 tracking-wide">
                  {tx(language, 'Student Identity Card', 'শিক্ষার্থী পরিচয়পত্র')}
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
                    <span className="font-mono-num">
                      {fmtDigits(stu?.rollNumber || currentProfile?.studentRoll || '—', language)}
                    </span>
                  </p>
                  <p className="text-[#65676B] font-mono-num">
                    {tx(language, 'Session', 'শিক্ষাবর্ষ')}{' '}
                    {fmtDigits(stu?.session || settings.academicSession, language)}
                    {stuBloodGroup ? ` · ${stuBloodGroup}` : ''}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Siblings in School Card (One-Tap Sibling Account Switcher) */}
          {stuSiblings.length > 0 && (
            <div className="no-print p-5 sm:p-6">
              <SiblingsInSchoolCard
                siblings={stuSiblings}
                language={language}
                switchingUid={switchingSiblingUid}
                onSwitchSibling={async (uid) => {
                  setSwitchingSiblingUid(uid);
                  try {
                    await switchSiblingAccount(uid);
                  } finally {
                    setSwitchingSiblingUid(null);
                  }
                }}
              />
            </div>
          )}

          {/* Section 2: Student & Guardian Details (Flat Clean Grid) */}
          <div className="no-print p-5 sm:p-6">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-xs">
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, 'Attendance', 'উপস্থিতির হার')}
                </dt>
                <dd className={`mt-0.5 font-bold font-mono-num tabular-nums ${attendanceColorClass}`}>
                  {attendanceSummaryText}
                </dd>
              </div>
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, 'Status & Blood Group', 'অবস্থা ও রক্তের গ্রুপ')}
                </dt>
                <dd className="mt-0.5 font-bold text-[#050505]">
                  {localizeStatus(stu?.status || currentProfile?.status || 'approved', language)}
                  {stuBloodGroup ? ` · ${stuBloodGroup}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, 'Full Name (Bangla)', 'পূর্ণ নাম (বাংলায়)')}
                </dt>
                <dd className="mt-0.5 font-bold text-[#050505]">{stuNameBn || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, 'Full Name (English)', 'পূর্ণ নাম (ইংরেজিতে)')}
                </dt>
                <dd className="mt-0.5 font-bold text-[#050505]">{stuNameEn || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, "Father's Name", 'পিতার নাম')}
                </dt>
                <dd className="mt-0.5 font-bold text-[#050505]">
                  {language === 'bn'
                    ? stuFatherBn || stuFatherEn || '—'
                    : stuFatherEn || stuFatherBn || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, "Mother's Name", 'মাতার নাম')}
                </dt>
                <dd className="mt-0.5 font-bold text-[#050505]">
                  {language === 'bn'
                    ? stuMotherBn || stuMotherEn || '—'
                    : stuMotherEn || stuMotherBn || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, 'Guardian Name', 'অভিভাবকের নাম')}
                </dt>
                <dd className="mt-0.5 font-bold text-[#050505]">
                  {currentProfile?.guardianName || stu?.guardianName || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, 'Phone Number', 'মোবাইল নম্বর')}
                </dt>
                <dd className="mt-0.5 font-bold font-mono-num text-[#050505]">
                  {stuMobile || '—'}
                </dd>
              </div>
              {(currentProfile?.dateOfBirth || stu?.dateOfBirth) && (
                <div>
                  <dt className="text-[#65676B] font-medium">
                    {tx(language, 'Date of Birth', 'জন্ম তারিখ')}
                  </dt>
                  <dd className="mt-0.5 font-bold font-mono-num text-[#050505]">
                    {formatDateDMYDash(currentProfile?.dateOfBirth || stu?.dateOfBirth || '', language)}
                  </dd>
                </div>
              )}
              {(currentProfile?.gender || stu?.gender) && (
                <div>
                  <dt className="text-[#65676B] font-medium">
                    {tx(language, 'Gender', 'লিঙ্গ')}
                  </dt>
                  <dd className="mt-0.5 font-bold text-[#050505]">
                    {currentProfile?.gender || stu?.gender}
                  </dd>
                </div>
              )}
              {stuEmail && (
                <div>
                  <dt className="text-[#65676B] font-medium">
                    {tx(language, 'Email Address', 'ইমেইল ঠিকানা')}
                  </dt>
                  <dd className="mt-0.5 font-bold text-[#050505] break-all">{stuEmail}</dd>
                </div>
              )}
              {stuBio && (
                <div className="sm:col-span-2">
                  <dt className="text-[#65676B] font-medium">
                    {tx(language, 'Bio', 'সংক্ষিপ্ত পরিচিতি')}
                  </dt>
                  <dd className="mt-0.5 font-semibold text-[#050505] leading-relaxed">{stuBio}</dd>
                </div>
              )}
              {stuPresentText && (
                <div className="sm:col-span-2">
                  <dt className="text-[#65676B] font-medium">
                    {tx(language, 'Present Address', 'বর্তমান ঠিকানা')}
                  </dt>
                  <dd className="mt-0.5 font-semibold text-[#050505]">{stuPresentText}</dd>
                </div>
              )}
              {stuPermanentText && stuPermanentText !== stuPresentText && (
                <div className="sm:col-span-2">
                  <dt className="text-[#65676B] font-medium">
                    {tx(language, 'Permanent Address', 'স্থায়ী ঠিকানা')}
                  </dt>
                  <dd className="mt-0.5 font-semibold text-[#050505]">{stuPermanentText}</dd>
                </div>
              )}
            </dl>
          </div>

          {/* Section 2.5: Student Personal Fee Dashboard (Read-Only, Cumulative Jan–Dec) */}
          {stu && (
            <div className="no-print p-5 sm:p-6 space-y-3 bg-[#FAFBFD]">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#1877F2]" />
                <h3 className="text-sm font-extrabold text-[#050505]">
                  {tx(language, 'My Fee Account (Jan – Dec)', 'আমার ফি হিসাব (জানুয়ারি – ডিসেম্বর)')}
                </h3>
              </div>
              <StudentFeeLedgerView
                student={stu}
                allFees={fees}
                canEditCustomFee={false}
                canManageExtraDue={false}
                canCollectFee={false}
                showSixSummaryCards={false}
              />
            </div>
          )}

          {/* Section 2.6: Admission & Academic History (Preserved Form, Documents & A4 PDF) */}
          {stu && (
            <div className="no-print p-5 sm:p-6 bg-white border-t border-[#E4E6EB]">
              <StudentAdmissionHistoryCard
                student={stu}
                linkedUser={currentProfile}
                canSeeDocs={true}
                canSeeFinancialSummary={true}
                examResultsCount={results.filter((r) => r.studentId === stu.id).length}
              />
            </div>
          )}

          {/* Section 3: Download-Only Student Documents */}
          {stuDocs.length > 0 && (
            <div className="no-print p-5 sm:p-6 space-y-3">
              <h3 className="text-xs font-bold text-[#65676B]">
                {tx(language, 'Documents on File', 'সংযুক্ত কাগজপত্র')}
              </h3>
              <div className="divide-y divide-[#E4E6EB] border-t border-b border-[#E4E6EB]">
                {stuDocs.map((item, idx) => (
                  <div
                    key={`${item.label}_${idx}`}
                    className="py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#050505]">{item.label}</p>
                      <p className="text-[11px] text-[#65676B] truncate">{item.file.name}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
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
                        onClick={() => triggerDocumentDownload(item.file)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {tx(language, 'Download', 'ডাউনলোড')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quiet Footer Note */}
          <div className="no-print px-5 py-3 bg-[#FAFBFD] flex items-center justify-between gap-2 flex-wrap text-xs text-[#65676B]">
            <span>
              {tx(
                language,
                'Tap "Edit Profile" above to update your photo, contact details, or password.',
                'ছবি, যোগাযোগের তথ্য বা পাসওয়ার্ড পরিবর্তন করতে উপরের "প্রোফাইল সম্পাদনা" বাটনে ক্লিক করুন।'
              )}
            </span>
            {onOpenPersonalSettings && (
              <button
                type="button"
                onClick={onOpenPersonalSettings}
                className="text-[#1877F2] hover:underline font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
                {tx(language, 'Open Settings', 'সেটিংস খুলুন')}
              </button>
            )}
          </div>
        </div>

        <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
      </div>
    );
  }

  // UNIFIED PROFILE FOR HEADTEACHER / ADMIN / TEACHER / STAFF / ACCOUNTANT WITH INTERACTIVE EDIT MODE
  const displayFullNameEn = currentProfile?.fullName || authUser?.displayName || '';
  const displayFullNameBn = currentProfile?.fullNameBn || linkedStaff?.fullNameBn || '';
  const displayAvatar = currentProfile?.avatarUrl || linkedStaff?.avatarUrl || '';
  const displayRoleLabel = localizeRole(effectiveRole, language);
  const displayQualification = currentProfile?.qualification || linkedStaff?.qualification || '';
  const displayNidNumber = currentProfile?.nidNumber || linkedStaff?.nidNumber || '';
  const displayEmail =
    currentProfile?.email && !currentProfile.email.endsWith('@ccs.school')
      ? currentProfile.email
      : linkedStaff?.email && !linkedStaff.email.endsWith('@ccs.school')
        ? linkedStaff.email
        : '';
  const displayBloodGroup = currentProfile?.bloodGroup || linkedStaff?.bloodGroup || '';
  const rawJoiningDate = currentProfile?.joiningDate || linkedStaff?.joiningDate || '';
  const displayJoiningDate = rawJoiningDate
    ? formatDateDMYDash(rawJoiningDate, language)
    : '—';
  const assignedClassSubjectsList =
    currentProfile?.assignedClassSubjects && currentProfile.assignedClassSubjects.length > 0
      ? currentProfile.assignedClassSubjects
      : linkedStaff?.assignedClassSubjects || [];
  const assignedClassesList =
    currentProfile?.assignedClasses && currentProfile.assignedClasses.length > 0
      ? currentProfile.assignedClasses
      : linkedStaff?.assignedClasses || [];
  const subjectsList =
    currentProfile?.subjects && currentProfile.subjects.length > 0
      ? currentProfile.subjects
      : linkedStaff?.subjects || [];
  const displayMobile = formatDisplayMobile(
    currentProfile?.normalizedPhone || linkedStaff?.normalizedPhone,
    currentProfile?.phoneNumber || linkedStaff?.phoneNumber
  );
  const ownTelHref = displayMobile ? `tel:${displayMobile.replace(/[^\d+]/g, '')}` : '';
  const displayBio = currentProfile?.bio || linkedStaff?.bio || '';
  const displayFather =
    language === 'bn'
      ? currentProfile?.fatherNameBn || currentProfile?.fatherName || ''
      : currentProfile?.fatherName || currentProfile?.fatherNameBn || '';
  const displayMother =
    language === 'bn'
      ? currentProfile?.motherNameBn || currentProfile?.motherName || ''
      : currentProfile?.motherName || currentProfile?.motherNameBn || '';
  const presentAddressText =
    formatStructuredAddress(currentProfile?.presentAddress || linkedStaff?.presentAddress) ||
    currentProfile?.address ||
    linkedStaff?.address ||
    '';
  const permanentAddressText = (currentProfile?.sameAsPresentAddress ?? linkedStaff?.sameAsPresentAddress)
    ? presentAddressText
    : formatStructuredAddress(currentProfile?.permanentAddress || linkedStaff?.permanentAddress) || '';
  const displaySignature =
    currentProfile?.signatureDataUrl ||
    (currentProfile?.role === 'headteacher' && currentProfile?.status === 'approved'
      ? settings.headteacherSignature || ''
      : '');

  const staffDocs = [
    ...collectPersonNidDocuments({
      nidDocuments: currentProfile?.nidDocuments,
      identityDocType: currentProfile?.identityDocType,
      identityDoc: currentProfile?.identityDoc,
    }).map((item) => ({
      label: tx(language, item.labelEn, item.labelBn),
      file: item.doc,
    })),
    ...(currentProfile?.academicCertificates || []).map((file) => ({
      label: tx(language, 'Academic Certificate', 'শিক্ষাগত সনদ'),
      file,
    })),
    ...(currentProfile?.trainingCertificates || []).map((file) => ({
      label: tx(language, 'Training Certificate', 'প্রশিক্ষণ সনদ'),
      file,
    })),
  ];

  return (
    <div className="pb-28 w-full max-w-full space-y-3">
      {justSavedBanner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-2 text-xs font-bold text-emerald-800">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {tx(language, 'Profile updated successfully!', 'প্রোফাইল সফলভাবে হালনাগাদ হয়েছে!')}
          </span>
          <button
            type="button"
            onClick={() => setJustSavedBanner(false)}
            className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-700"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Single Unified Profile Card */}
      <div className="bg-white rounded-2xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.06)] overflow-hidden divide-y divide-[#E4E6EB]">
        {/* Section 1: Identity Header with Edit Profile Button */}
        <div className="p-5 sm:p-6">
          <div className="flex items-start gap-4">
            {displayAvatar ? (
              <img
                src={displayAvatar}
                alt={displayFullNameBn || displayFullNameEn}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl object-cover border border-[#E4E6EB] shrink-0"
              />
            ) : (
              <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl bg-[#1877F2] text-white flex items-center justify-center text-2xl sm:text-3xl font-bold shrink-0">
                {(displayFullNameBn || displayFullNameEn || 'C').charAt(0).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-xl font-extrabold text-[#050505] leading-snug break-words">
                    {displayFullNameBn || displayFullNameEn || tx(language, 'School Member', 'সদস্য')}
                  </h2>
                  {displayFullNameBn && displayFullNameEn && (
                    <p className="text-sm font-semibold text-[#65676B] leading-snug break-words">
                      {displayFullNameEn}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setJustSavedBanner(false);
                    setIsEditing(true);
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {tx(language, 'Edit Profile', 'প্রোফাইল সম্পাদনা')}
                </button>
              </div>

              {/* Clean Unboxed Metadata Line: Role · Blood Group · Performance */}
              <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs pt-0.5">
                <span className="font-bold text-[#1877F2]">{displayRoleLabel}</span>
                {displayBloodGroup && (
                  <>
                    <span className="text-[#CED0D4]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-bold text-rose-600">{displayBloodGroup}</span>
                  </>
                )}
                {ownTeacherPerformance && (
                  <>
                    <span className="text-[#CED0D4]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-semibold text-[#65676B]">
                      {ownTeacherPerformance.bracketTitle}
                    </span>
                  </>
                )}
              </div>

              {/* Contact & Attendance Summary Line */}
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5 pt-1.5 text-xs">
                <span className={`font-bold font-mono-num tabular-nums ${attendanceColorClass}`}>
                  {tx(language, 'Attendance:', 'উপস্থিতি:')} {attendanceSummaryText}
                </span>
                {displayMobile && (
                  <a
                    href={ownTelHref}
                    className="inline-flex items-center gap-1 font-bold font-mono-num tabular-nums text-[#050505] hover:text-[#1877F2] transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    {displayMobile}
                  </a>
                )}
                {displayEmail && (
                  <span className="inline-flex items-center gap-1 font-semibold text-[#65676B] break-all">
                    <Mail className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                    {displayEmail}
                  </span>
                )}
              </div>

              {displayBio && (
                <p className="text-xs text-[#65676B] leading-relaxed pt-1.5">{displayBio}</p>
              )}
            </div>
          </div>
        </div>

        {/* Section 2: Unified Personal & Academic Information Grid */}
        <div className="p-5 sm:p-6">
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-xs">
            <div>
              <dt className="text-[#65676B] font-medium">
                {tx(language, 'Phone Number', 'মোবাইল নম্বর')}
              </dt>
              <dd className="mt-0.5 font-bold font-mono-num tabular-nums text-[#050505]">
                {displayMobile || '—'}
              </dd>
            </div>

            <div>
              <dt className="text-[#65676B] font-medium">
                {tx(language, 'Email Address', 'ইমেইল ঠিকানা')}
              </dt>
              <dd className="mt-0.5 font-bold text-[#050505] break-all">
                {displayEmail || '—'}
              </dd>
            </div>

            <div>
              <dt className="text-[#65676B] font-medium">
                {tx(language, 'Blood Group', 'রক্তের গ্রুপ')}
              </dt>
              <dd className="mt-0.5 font-bold text-[#050505]">
                {displayBloodGroup || '—'}
              </dd>
            </div>

            <div>
              <dt className="text-[#65676B] font-medium">
                {tx(language, 'National ID (NID)', 'জাতীয় পরিচয়পত্র (NID)')}
              </dt>
              <dd className="mt-0.5 font-bold font-mono-num tabular-nums text-[#050505]">
                {displayNidNumber || '—'}
              </dd>
            </div>

            <div>
              <dt className="text-[#65676B] font-medium">
                {tx(language, 'Joining Date', 'যোগদানের তারিখ')}
              </dt>
              <dd className="mt-0.5 font-bold font-mono-num tabular-nums text-[#050505]">
                {displayJoiningDate}
              </dd>
            </div>

            <div>
              <dt className="text-[#65676B] font-medium">
                {tx(language, 'Educational Qualification', 'শিক্ষাগত যোগ্যতা')}
              </dt>
              <dd className="mt-0.5 font-bold text-[#050505]">
                {displayQualification.trim() || '—'}
              </dd>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-[#65676B] font-medium mb-1">
                {tx(language, 'Assigned Classes & Subjects', 'দায়িত্বপ্রাপ্ত শ্রেণি ও বিষয়সমূহ')}
              </dt>
              <dd className="mt-0.5">
                <AssignedClassSubjectsDisplay
                  assignments={assignedClassSubjectsList}
                  fallbackClasses={assignedClassesList}
                  fallbackSubjects={subjectsList}
                  language={language}
                />
              </dd>
            </div>

            {displayFather && (
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, "Father's Name", 'পিতার নাম')}
                </dt>
                <dd className="mt-0.5 font-semibold text-[#050505]">{displayFather}</dd>
              </div>
            )}

            {displayMother && (
              <div>
                <dt className="text-[#65676B] font-medium">
                  {tx(language, "Mother's Name", 'মাতার নাম')}
                </dt>
                <dd className="mt-0.5 font-semibold text-[#050505]">{displayMother}</dd>
              </div>
            )}

            {presentAddressText && (
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-[#65676B] font-medium">
                  {tx(language, 'Present Address', 'বর্তমান ঠিকানা')}
                </dt>
                <dd className="mt-0.5 font-semibold text-[#050505]">{presentAddressText}</dd>
              </div>
            )}

            {permanentAddressText && permanentAddressText !== presentAddressText && (
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-[#65676B] font-medium">
                  {tx(language, 'Permanent Address', 'স্থায়ী ঠিকানা')}
                </dt>
                <dd className="mt-0.5 font-semibold text-[#050505]">{permanentAddressText}</dd>
              </div>
            )}

            {displaySignature && (
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="text-[#65676B] font-medium mb-1">
                  {tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
                </dt>
                <dd>
                  <img
                    src={displaySignature}
                    alt={tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
                    loading="lazy"
                    decoding="async"
                    className="h-12 max-w-[200px] object-contain border-b border-[#CED0D4] pb-1"
                  />
                </dd>
              </div>
            )}
          </dl>
        </div>

        {/* Section 3: Uploaded Documents (Read-Only View/Download, if any) */}
        {staffDocs.length > 0 && (
          <div className="p-5 sm:p-6 space-y-2.5">
            <h3 className="text-xs font-bold text-[#65676B]">
              {tx(language, 'Verified Documents & Certificates', 'সংযুক্ত কাগজপত্র ও সনদসমূহ')}
            </h3>
            <div className="divide-y divide-[#E4E6EB]">
              {staffDocs.map((item, idx) => (
                <div
                  key={`${item.label}_${idx}`}
                  className="py-2 flex items-center justify-between gap-2 flex-wrap text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#050505]">{item.label}</p>
                    <p className="text-[11px] text-[#65676B] truncate">{item.file.name}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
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
                      onClick={() => triggerDocumentDownload(item.file)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {tx(language, 'Download', 'ডাউনলোড')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Section 4: Personal Attendance QR Code */}
        {qrEntity && (
          <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              {qrPreviewUrl ? (
                <img
                  src={qrPreviewUrl}
                  alt={tx(language, 'Personal Attendance QR Code', 'ব্যক্তিগত উপস্থিতি QR কোড')}
                  loading="lazy"
                  decoding="async"
                  className="w-24 h-24 rounded-xl border border-[#E4E6EB] p-1 bg-white shrink-0"
                />
              ) : (
                <div className="w-24 h-24 rounded-xl bg-[#F0F2F5] flex items-center justify-center shrink-0">
                  <QrCode className="w-10 h-10 text-[#65676B]" />
                </div>
              )}
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Personal Attendance QR Code', 'ব্যক্তিগত উপস্থিতি QR কোড')}
                </h3>
                <p className="text-xs text-[#65676B]">
                  {language === 'bn' ? qrEntity.subtitleBn : qrEntity.subtitleEn}
                </p>
                <p className="text-[11px] font-mono-num text-[#65676B] truncate max-w-[240px]">
                  {qrEntity.qrValue}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={downloadingQr}
              onClick={() => void handleDownloadOwnQr()}
              className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              {downloadingQr
                ? tx(language, 'Downloading...', 'ডাউনলোড হচ্ছে...')
                : tx(language, 'Download QR Code', 'QR কোড ডাউনলোড')}
            </button>
          </div>
        )}

        {/* Section 5: Footer */}
        <div className="px-5 py-3.5 bg-[#FAFBFD] flex items-center justify-between gap-3 flex-wrap text-xs text-[#65676B]">
          <span>
            {tx(
              language,
              'Tap "Edit Profile" above or visit Settings to update your photo, details, or password.',
              'ছবি, ব্যক্তিগত তথ্য বা পাসওয়ার্ড পরিবর্তন করতে উপরের "প্রোফাইল সম্পাদনা" বাটনে ক্লিক করুন বা সেটিংসে যান।'
            )}
          </span>
          {onOpenPersonalSettings && (
            <button
              type="button"
              onClick={onOpenPersonalSettings}
              className="text-[#1877F2] hover:underline font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              {tx(language, 'My Personal Information', 'আমার ব্যক্তিগত তথ্য')}
            </button>
          )}
        </div>
      </div>

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};
