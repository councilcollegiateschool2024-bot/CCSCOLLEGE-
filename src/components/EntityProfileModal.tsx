import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Award,
  Banknote,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  GraduationCap,
  IdCard,
  Lock,
  Mail,
  MapPin,
  PenTool,
  Pencil,
  Phone,
  PlusCircle,
  Receipt,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { formatStructuredAddress } from '../lib/bdLocations';
import { fmtDigits, localizeClassName, localizeRole, localizeStatus, tx } from '../lib/i18n';
import {
  collectPersonAcademicCertificates,
  collectPersonNidDocuments,
  computePersonAttendanceStats,
  evaluateTeacherPerformance,
  findLinkedStaffForUser,
  findLinkedUserForStaff,
  findLinkedUserForStudent,
  getPerformanceTierBadgeClass,
} from '../lib/performance';
import {
  calculateTeacherAccountSummary,
  formatYYYYMM,
  getCurrentYYYYMM,
} from '../lib/salaryUtils';
import { isExamResultPublishedForStudent } from '../lib/resultPublication';
import {
  calculateStudentFeeSummary,
  extractEducationYear,
  formatDateDMY,
  formatDateDMYDash,
  formatDisplayMobile,
  getAvatarUrl,
  getTodayISO,
  isNewAdmissionForEducationYear,
  isSamePhoneNumber,
  isStudentDeletedArchive,
  stripDeletedArchiveMarker,
} from '../lib/utils';
import type { TeacherSalaryTransaction, UploadedDocumentFile } from '../types';
import { canClassTeacherEditClass } from '../lib/adminApproval';
import { AdminEditUserModal } from './AdminEditUserModal';
import { AssignedClassSubjectsDisplay } from './AssignedClassSubjectsEditor';
import { DocumentPreviewModal, formatFileSize, triggerDocumentDownload } from './DocumentUploadSection';
import { StudentFeeLedgerView } from './StudentFeeLedgerView';
import { StudentAdmissionHistoryCard } from './StudentAdmissionHistoryCard';
import { SiblingBadge, SiblingsInSchoolCard } from './SiblingsInfoCard';
import { findSiblingsForStudent } from '../lib/siblings';
import { downloadUniversalDataUrl } from '../lib/universalDownload';

export const EntityProfileModal: React.FC = () => {
  const {
    activeEntityProfile,
    openEntityProfile,
    closeEntityProfile,
    language,
    effectiveRole,
    currentProfile,
    linkedStudents,
    familySiblings,
    switchSiblingAccount,
    settings,
    staff,
    students,
    users,
    attendance,
    leaves,
    results,
    notices,
    fees,
    teacherSalaries,
    schoolExpenses,
    updateStaff,
    updateStudent,
    recordTeacherSalary,
    markStaffResigned,
    reactivateResignedStaff,
    pushToast,
  } = useSchool();

  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [editingJoinDate, setEditingJoinDate] = useState(false);
  const [joinDateDraft, setJoinDateDraft] = useState('');
  const [savingJoinDate, setSavingJoinDate] = useState(false);

  // Mark as Left School / Re-activate state (Admin & Headteacher)
  const [leftFormOpen, setLeftFormOpen] = useState(false);
  const [leftDateDraft, setLeftDateDraft] = useState(() => getTodayISO());
  const [leftReasonDraft, setLeftReasonDraft] = useState('');
  const [leftActionBusy, setLeftActionBusy] = useState(false);

  const canAdminEditProfile =
    effectiveRole === 'admin' || effectiveRole === 'headteacher';
  const isHeadteacherOnly = effectiveRole === 'headteacher';

  // Quick inline Teacher Due Salary, Pay Due & Resignation forms inside Profile Modal (Headteacher Only)
  const [profileSalaryAction, setProfileSalaryAction] = useState<'none' | 'add_due' | 'pay_due' | 'resign'>('none');
  const [profDuePeriodType, setProfDuePeriodType] = useState<'month' | 'previous'>('month');
  const [profDueMonth, setProfDueMonth] = useState<string>(() => getCurrentYYYYMM());
  const [profDueAmount, setProfDueAmount] = useState('');
  const [profDueNote, setProfDueNote] = useState('');
  const [profPayMethod, setProfPayMethod] = useState<TeacherSalaryTransaction['paymentMethod']>('Cash');
  const [profSalaryBusy, setProfSalaryBusy] = useState(false);
  const [profResignDate, setProfResignDate] = useState<string>(() => getTodayISO());
  const [profResignReason, setProfResignReason] = useState('');

  useEffect(() => {
    setEditProfileOpen(false);
    setEditingJoinDate(false);
    setJoinDateDraft('');
    setLeftFormOpen(false);
    setLeftDateDraft(getTodayISO());
    setLeftReasonDraft('');
    setLeftActionBusy(false);
    setProfileSalaryAction('none');
    setProfDueAmount('');
    setProfDueNote('');
    setProfResignDate(getTodayISO());
    setProfResignReason('');
  }, [activeEntityProfile]);

  const resolved = useMemo(() => {
    if (!activeEntityProfile) return null;

    if (activeEntityProfile.kind === 'student') {
      const student = students.find((s) => s.id === activeEntityProfile.studentId) || null;
      if (!student) return null;
      const linkedUser = findLinkedUserForStudent(student, users);
      const attStats = computePersonAttendanceStats(
        attendance,
        leaves,
        'student',
        [student.id, linkedUser?.uid || ''].filter(Boolean)
      );
      const seenResultIds = new Set<string>();
      const studentResults = results
        .filter((r) => {
          if (r.studentId !== student.id) return false;
          if (effectiveRole === 'student') {
            if (!isExamResultPublishedForStudent(r, settings)) return false;
          }
          if (r.id) {
            if (seenResultIds.has(r.id)) return false;
            seenResultIds.add(r.id);
          }
          return true;
        })
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      const nidDocs = collectPersonNidDocuments({
        nidDocuments: student.nidDocuments?.length
          ? student.nidDocuments
          : linkedUser?.nidDocuments,
        identityDocType: student.identityDocType || linkedUser?.identityDocType,
        identityDoc: student.identityDoc || linkedUser?.identityDoc,
        fatherNidDoc: student.fatherNidDoc || linkedUser?.fatherNidDoc,
        motherNidDoc: student.motherNidDoc || linkedUser?.motherNidDoc,
      });
      return {
        kind: 'student' as const,
        student,
        linkedUser,
        attStats,
        studentResults,
        nidDocs,
      };
    }

    // Staff / Teacher / User resolution
    const staffMember =
      (activeEntityProfile.staffId
        ? staff.find((m) => m.id === activeEntityProfile.staffId)
        : null) ||
      (activeEntityProfile.userId
        ? (() => {
            const u = users.find(
              (x) => x.uid === activeEntityProfile.userId || x.id === activeEntityProfile.userId
            );
            return u ? findLinkedStaffForUser(u, staff) : null;
          })()
        : null) ||
      null;

    const linkedUser =
      (activeEntityProfile.userId
        ? users.find(
            (x) => x.uid === activeEntityProfile.userId || x.id === activeEntityProfile.userId
          )
        : null) ||
      (staffMember ? findLinkedUserForStaff(staffMember, users) : null) ||
      null;

    if (!staffMember && !linkedUser) return null;

    const actorIds = Array.from(
      new Set([staffMember?.id, linkedUser?.uid, linkedUser?.id].filter(Boolean) as string[])
    );
    const attStats = computePersonAttendanceStats(attendance, leaves, 'staff', actorIds);
    const performance = evaluateTeacherPerformance({
      staffMember,
      linkedUser,
      attendance,
      leaves,
      results,
      notices,
      settings,
    });

    const classTeacherFor: string[] = [];
    if (settings.classTeachers) {
      for (const [cls, ct] of Object.entries(settings.classTeachers)) {
        if (
          (staffMember?.id && ct.staffId === staffMember.id) ||
          (linkedUser?.uid && ct.userId === linkedUser.uid)
        ) {
          classTeacherFor.push(cls);
        }
      }
    }

    const nidDocs = collectPersonNidDocuments({
      nidDocuments:
        (staffMember?.nidDocuments?.length ? staffMember.nidDocuments : linkedUser?.nidDocuments) ||
        [],
      identityDocType: staffMember?.identityDocType || linkedUser?.identityDocType,
      identityDoc: staffMember?.identityDoc || linkedUser?.identityDoc,
      fatherNidDoc: linkedUser?.fatherNidDoc,
      motherNidDoc: linkedUser?.motherNidDoc,
    });
    const academicDocs = collectPersonAcademicCertificates({
      academicCertificates:
        (staffMember?.academicCertificates?.length
          ? staffMember.academicCertificates
          : linkedUser?.academicCertificates) || [],
      trainingCertificates:
        (staffMember?.trainingCertificates?.length
          ? staffMember.trainingCertificates
          : linkedUser?.trainingCertificates) || [],
    });

    return {
      kind: 'staff' as const,
      staffMember,
      linkedUser,
      attStats,
      performance,
      classTeacherFor,
      nidDocs,
      academicDocs,
    };
  }, [activeEntityProfile, attendance, effectiveRole, leaves, notices, results, settings, staff, students, users]);

  if (!activeEntityProfile || !resolved) return null;

  const isAdminOrHt = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const canSeeStudentFees = resolved.kind === 'student' && isAdminOrHt;

  // Determine whether sensitive documents/signature can be viewed:
  // Admins/Headteachers see all; Teachers/Staff see own & student docs; Students see own docs.
  const canSeeDocs = (() => {
    if (isAdminOrHt) return true;
    if (resolved.kind === 'student') {
      if (effectiveRole === 'teacher' || effectiveRole === 'assistant_headteacher' || effectiveRole === 'staff' || effectiveRole === 'accountant') {
        return true;
      }
      return linkedStudents.some((ls) => ls.id === resolved.student.id);
    }
    // Staff profile
    if (effectiveRole === 'assistant_headteacher') return true;
    const isOwn =
      Boolean(currentProfile?.uid && resolved.linkedUser?.uid === currentProfile.uid) ||
      Boolean(
        currentProfile?.normalizedPhone &&
          isSamePhoneNumber(resolved.staffMember?.normalizedPhone, currentProfile.normalizedPhone)
      );
    return isOwn;
  })();

  const renderAttendanceSummaryCard = (
    stats: ReturnType<typeof computePersonAttendanceStats>
  ) => (
    <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-[#1877F2]" />
          <h3 className="text-sm font-extrabold text-[#050505]">
            {tx(language, 'Attendance Percentage & Summary', 'উপস্থিতির হার ও সারসংক্ষেপ')}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`px-3 py-1 rounded-full text-xs font-extrabold ${
              stats.totalDays === 0
                ? 'bg-slate-100 text-slate-600'
                : stats.presentPercent >= 80
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : stats.presentPercent >= 60
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            {tx(language, 'Present Rate:', 'উপস্থিতির হার:')}{' '}
            <span className="font-mono-num">{fmtDigits(stats.presentPercent, language)}%</span>
          </span>
          {stats.present > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-blue-50 text-[#1877F2] text-[11px] font-bold">
              {tx(language, 'Right-Time:', 'সঠিক সময়ে:')}{' '}
              <span className="font-mono-num">{fmtDigits(stats.punctualityPercent, language)}%</span>
            </span>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className="h-2.5 w-full rounded-full bg-[#F0F2F5] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              stats.presentPercent >= 80
                ? 'bg-emerald-500'
                : stats.presentPercent >= 60
                  ? 'bg-amber-500'
                  : 'bg-[#E41E3F]'
            }`}
            style={{ width: `${Math.min(100, Math.max(0, stats.presentPercent))}%` }}
          />
        </div>
        <p className="text-[11px] text-[#65676B]">
          {stats.totalDays > 0
            ? tx(
                language,
                `${stats.present} present out of ${stats.totalDays} recorded day(s) (${stats.rightTime} Right-Time, ${stats.late} Late).`,
                `মোট ${fmtDigits(stats.totalDays, 'bn')} কার্যদিবসের মধ্যে ${fmtDigits(stats.present, 'bn')} দিন উপস্থিত (${fmtDigits(stats.rightTime, 'bn')} দিন সঠিক সময়ে, ${fmtDigits(stats.late, 'bn')} দিন বিলম্বে)।`
              )
            : tx(
                language,
                'No attendance records logged yet.',
                'এখনো কোনো উপস্থিতি রেকর্ড সংরক্ষিত হয়নি।'
              )}
        </p>
      </div>

      {/* 5 Stat Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 text-center">
          <p className="text-lg font-extrabold font-mono-num text-emerald-700">
            {fmtDigits(stats.present, language)}
          </p>
          <p className="text-[11px] font-bold text-emerald-800">
            {tx(language, 'Total Present', 'মোট উপস্থিত')}
          </p>
        </div>
        <div className="rounded-xl bg-blue-50 border border-blue-200 p-2.5 text-center">
          <p className="text-lg font-extrabold font-mono-num text-[#1877F2]">
            {fmtDigits(stats.rightTime, language)}
          </p>
          <p className="text-[11px] font-bold text-blue-800">
            {tx(language, 'Right-Time', 'সঠিক সময়')}
          </p>
        </div>
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-center">
          <p className="text-lg font-extrabold font-mono-num text-amber-700">
            {fmtDigits(stats.late, language)}
          </p>
          <p className="text-[11px] font-bold text-amber-800">
            {tx(language, 'Late', 'বিলম্ব')}
          </p>
        </div>
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5 text-center">
          <p className="text-lg font-extrabold font-mono-num text-[#E41E3F]">
            {fmtDigits(stats.absent, language)}
          </p>
          <p className="text-[11px] font-bold text-rose-800">
            {tx(language, 'Absent', 'অনুপস্থিত')}
          </p>
        </div>
        <div className="rounded-xl bg-purple-50 border border-purple-200 p-2.5 text-center col-span-2 sm:col-span-1">
          <p className="text-lg font-extrabold font-mono-num text-purple-700">
            {fmtDigits(stats.leave, language)}
          </p>
          <p className="text-[11px] font-bold text-purple-800">
            {tx(language, 'Leave', 'ছুটি')}
          </p>
        </div>
      </div>
    </div>
  );

  // ==================== STAFF / TEACHER FULL PROFILE ====================
  if (resolved.kind === 'staff') {
    const m = resolved.staffMember;
    const u = resolved.linkedUser;
    const fullNameBn = m?.fullNameBn || u?.fullNameBn || '';
    const fullNameEn = m?.fullName || u?.fullName || '';
    const fatherBn = m?.fatherNameBn || u?.fatherNameBn || '';
    const fatherEn = m?.fatherName || u?.fatherName || '';
    const motherBn = m?.motherNameBn || u?.motherNameBn || '';
    const motherEn = m?.motherName || u?.motherName || '';
    const avatarUrl = m?.avatarUrl || u?.avatarUrl || '';
    const signatureDataUrl = m?.signatureDataUrl || u?.signatureDataUrl || '';
    const roleType = m?.roleType || u?.role || 'staff';
    const qualification = m?.qualification || u?.qualification || '';
    const nidNumber = m?.nidNumber || u?.nidNumber || '';
    const bio = m?.bio || u?.bio || '';
    const subjects = m?.subjects?.length ? m.subjects : u?.subjects || [];
    const assignedClasses = m?.assignedClasses?.length
      ? m.assignedClasses
      : u?.assignedClasses || [];
    const assignedClassSubjects = m?.assignedClassSubjects?.length
      ? m.assignedClassSubjects
      : u?.assignedClassSubjects || [];
    const phoneDisplay = formatDisplayMobile(
      m?.normalizedPhone || u?.normalizedPhone,
      m?.phoneNumber || u?.phoneNumber
    );
    const telHref = phoneDisplay ? `tel:${phoneDisplay.replace(/[^\d+]/g, '')}` : '';
    const email = m?.email || u?.email || '';
    const joiningDate = m?.joiningDate || u?.joiningDate || '';
    const status = m?.status || u?.status || 'active';
    const presentAddr =
      formatStructuredAddress(m?.presentAddress || u?.presentAddress) || m?.address || '';
    const permanentAddr = (m?.sameAsPresentAddress ?? u?.sameAsPresentAddress)
      ? presentAddr
      : formatStructuredAddress(m?.permanentAddress || u?.permanentAddress) || '';
    const perf = resolved.performance;

    return (
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
        onClick={closeEntityProfile}
        role="dialog"
        aria-modal="true"
      >
        <div
          className="bg-[#F0F2F5] rounded-2xl w-full max-w-3xl max-h-[100dvh] sm:max-h-[94dvh] flex flex-col shadow-2xl my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Sticky Top Bar */}
          <div className="bg-white border-b border-[#E4E6EB] px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <User className="w-5 h-5 text-[#1877F2] shrink-0" />
              <h2 className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                {tx(language, 'Full Teacher & Staff Profile', 'শিক্ষক ও কর্মচারীর পূর্ণ প্রোফাইল')}
              </h2>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {canAdminEditProfile && (
                <button
                  type="button"
                  onClick={() => setEditProfileOpen(true)}
                  className="min-h-[34px] px-3 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-xs font-bold text-white inline-flex items-center gap-1 shrink-0 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {tx(language, 'Edit Profile', 'প্রোফাইল এডিট')}
                </button>
              )}
              <button
                type="button"
                onClick={closeEntityProfile}
                className="min-h-[34px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1 shrink-0"
              >
                <X className="w-4 h-4" />
                {tx(language, 'Close', 'বন্ধ করুন')}
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain p-3.5 sm:p-5 pb-[120px] space-y-4">
            {/* Hero Identity Header — Bangla Name FIRST, then English Name + Automated Performance Title */}
            <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 sm:p-5 flex flex-col sm:flex-row items-start gap-4">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={fullNameBn || fullNameEn}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-[#1877F2]/30 shrink-0"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-[#1877F2] text-white flex items-center justify-center text-3xl font-extrabold shrink-0">
                  {(fullNameBn || fullNameEn || 'T').charAt(0).toUpperCase()}
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-1.5">
                {/* Bangla Name FIRST */}
                {fullNameBn && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg sm:text-xl font-extrabold text-[#050505] leading-snug">
                      {fullNameBn}
                    </h3>
                    {perf && (
                      <span
                        className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full ${getPerformanceTierBadgeClass(perf.tier)}`}
                      >
                        {perf.bracketTitle}
                      </span>
                    )}
                  </div>
                )}

                {/* English Name SECOND */}
                <div className="flex items-center gap-2 flex-wrap">
                  <p
                    className={
                      fullNameBn
                        ? 'text-sm font-bold text-[#65676B]'
                        : 'text-lg sm:text-xl font-extrabold text-[#050505]'
                    }
                  >
                    {fullNameEn}
                  </p>
                  {!fullNameBn && perf && (
                    <span
                      className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full ${getPerformanceTierBadgeClass(perf.tier)}`}
                    >
                      {perf.bracketTitle}
                    </span>
                  )}
                </div>

                {/* Role, Class Teacher & Status Badges */}
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold">
                    {localizeRole(roleType, language)}
                  </span>
                  {resolved.classTeacherFor.map((cls) => {
                    const sec = settings.classTeachers?.[cls]?.section;
                    const secSuffix = sec && sec !== 'All' ? ` (${sec})` : '';
                    return (
                      <span
                        key={cls}
                        className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {tx(
                          language,
                          `Class Teacher: ${cls}${secSuffix}`,
                          `শ্রেণি শিক্ষক: ${localizeClassName(cls, 'bn')}${secSuffix}`
                        )}
                      </span>
                    );
                  })}
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
                    {localizeStatus(status, language)}
                  </span>
                </div>

                {/* Contact & Meta */}
                <div className="flex items-center gap-3 flex-wrap pt-1 text-xs text-[#65676B]">
                  {phoneDisplay && (
                    <a
                      href={telHref}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold font-mono-num"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {phoneDisplay} · {tx(language, 'Call', 'কল')}
                    </a>
                  )}
                  {email && !email.endsWith('@ccs.school') && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#1877F2]" />
                      {email}
                    </span>
                  )}
                  <div className="inline-flex items-center gap-1.5 flex-wrap">
                    <Clock className="w-3.5 h-3.5 text-[#1877F2]" />
                    <span>{tx(language, 'Joining Date:', 'যোগদানের তারিখ:')}</span>
                    {!editingJoinDate ? (
                      <>
                        <span className="font-mono-num font-bold text-[#050505]">
                          {joiningDate
                            ? formatDateDMYDash(joiningDate, language)
                            : tx(language, 'Not set', 'নির্ধারিত নয়')}
                        </span>
                        {isAdminOrHt && m && (
                          <button
                            type="button"
                            onClick={() => {
                              setJoinDateDraft(joiningDate || '');
                              setEditingJoinDate(true);
                            }}
                            className="px-2 py-0.5 rounded-md bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3" />
                            {joiningDate
                              ? tx(language, 'Edit', 'সম্পাদনা')
                              : tx(language, 'Add', 'যুক্ত করুন')}
                          </button>
                        )}
                      </>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 flex-wrap">
                        <input
                          type="date"
                          value={joinDateDraft}
                          onChange={(e) => setJoinDateDraft(e.target.value)}
                          className="h-7 px-2 rounded-lg bg-[#F0F2F5] border border-[#CED0D4] text-xs font-mono-num text-[#050505]"
                        />
                        {joinDateDraft && (
                          <span className="text-[11px] font-mono-num font-bold text-[#1877F2]">
                            ({formatDateDMYDash(joinDateDraft, language)})
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={savingJoinDate || !m}
                          onClick={async () => {
                            if (!m) return;
                            setSavingJoinDate(true);
                            try {
                              await updateStaff(m.id, { joiningDate: joinDateDraft.trim() });
                              setEditingJoinDate(false);
                            } catch (err) {
                              pushToast(
                                'error',
                                err instanceof Error
                                  ? err.message
                                  : tx(
                                      language,
                                      'Unable to update joining date',
                                      'যোগদানের তারিখ হালনাগাদ করা যায়নি'
                                    )
                              );
                            } finally {
                              setSavingJoinDate(false);
                            }
                          }}
                          className="h-7 px-2.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Save className="w-3 h-3" />
                          {savingJoinDate
                            ? tx(language, 'Saving...', 'সংরক্ষণ...')
                            : tx(language, 'Save', 'সংরক্ষণ')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingJoinDate(false)}
                          className="h-7 px-2 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-[11px] font-semibold"
                        >
                          {tx(language, 'Cancel', 'বাতিল')}
                        </button>
                      </div>
                    )}
                  </div>
                  {nidNumber && (
                    <span className="text-[11px] font-mono-num font-semibold text-[#050505]">
                      {tx(language, 'NID:', 'এনআইডি:')} {nidNumber}
                    </span>
                  )}
                  {(m?.id || u?.uid) && (
                    <span className="text-[11px] font-mono-num text-[#65676B]">
                      ID: {m?.id || u?.uid}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Organized Core Teacher Profile Summary (Qualification, Assigned Classes, Subjects Taught) */}
            <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl bg-[#F7F8FA] p-3">
                <span className="text-[#65676B] flex items-center gap-1 font-semibold">
                  <Award className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                  {tx(language, 'Educational Qualification', 'শিক্ষাগত যোগ্যতা')}
                </span>
                <p className="font-bold text-[#050505] mt-1">
                  {qualification || '—'}
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F8FA] p-3">
                <span className="text-[#65676B] flex items-center gap-1 font-semibold">
                  <GraduationCap className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  {tx(language, 'Assigned Classes', 'দায়িত্বপ্রাপ্ত শ্রেণি')}
                </span>
                <p className="font-bold text-[#050505] mt-1">
                  {(() => {
                    const mergedCls = Array.from(
                      new Set([...assignedClasses, ...resolved.classTeacherFor])
                    );
                    return mergedCls.length > 0
                      ? mergedCls.map((c) => localizeClassName(c, language)).join(', ')
                      : '—';
                  })()}
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F8FA] p-3">
                <span className="text-[#65676B] flex items-center gap-1 font-semibold">
                  <BookOpen className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                  {tx(language, 'Subjects Taught', 'পাঠদানের বিষয়সমূহ')}
                </span>
                <p className="font-bold text-[#050505] mt-1">
                  {subjects.length > 0 ? subjects.join(', ') : '—'}
                </p>
              </div>
            </div>

            {/* Attendance Percentage & Summary */}
            {renderAttendanceSummaryCard(resolved.attStats)}

            {/* Teacher Salary, Due, Advance & Resignation Settlement Summary (Strictly Admin/Headteacher Only) */}
            {(() => {
              if (!m || !isAdminOrHt) return null;
              const sal = calculateTeacherAccountSummary(
                m,
                schoolExpenses,
                teacherSalaries,
                settings.academicSession
              );
              const activeHeadteacherCount = staff.filter(
                (s) => s.roleType === 'headteacher' && s.status !== 'inactive'
              ).length;
              const isSoleActiveHeadteacher =
                m.roleType === 'headteacher' && m.status !== 'inactive' && activeHeadteacherCount <= 1;

              return (
                <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2 flex-wrap">
                        <Banknote className="w-4 h-4 text-emerald-600" />
                        <span>
                          {tx(language, 'Monthly Salary & Account Status', 'মাসিক বেতন ও হিসাব অবস্থা')}
                        </span>
                        {sal.isResigned && sal.resignationDate && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-extrabold font-mono-num">
                            {tx(language, 'Resigned', 'পদত্যাগ')}: {formatDateDMY(sal.resignationDate, language)}
                          </span>
                        )}
                      </h3>
                      <p className="text-[11px] text-[#65676B]">
                        {sal.hasConfiguredSalary
                          ? sal.isResigned && sal.resignationDate
                            ? tx(
                                language,
                                `Salary Start: ${formatYYYYMM(sal.startYearMonth, 'en')} · Frozen on ${formatDateDMY(sal.resignationDate, 'en')}`,
                                `বেতন শুরু: ${formatYYYYMM(sal.startYearMonth, 'bn')} · স্থগিত: ${formatDateDMY(sal.resignationDate, 'bn')}`
                              )
                            : tx(
                                language,
                                `Salary Start: ${formatYYYYMM(sal.startYearMonth, 'en')} · Active through ${formatYYYYMM(sal.currentYearMonth, 'en')} (${sal.elapsedMonths} mo)`,
                                `বেতন শুরু: ${formatYYYYMM(sal.startYearMonth, 'bn')} · ${formatYYYYMM(sal.currentYearMonth, 'bn')} পর্যন্ত (${fmtDigits(sal.elapsedMonths, 'bn')} মাস)`
                              )
                          : tx(
                              language,
                              'Monthly salary not yet configured by Headteacher.',
                              'প্রধান শিক্ষক কর্তৃক মাসিক বেতন এখনো নির্ধারিত হয়নি।'
                            )}
                      </p>
                    </div>
                    {!isHeadteacherOnly && isAdminOrHt && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                        <Lock className="w-3 h-3" />
                        {tx(language, 'Headteacher Only Edit', 'শুধু প্রধান শিক্ষক এডিট করবেন')}
                      </span>
                    )}
                  </div>

                  {/* Final Salary Settlement Banner when Resigned */}
                  {sal.isResigned && sal.resignationDate ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs font-extrabold text-rose-800 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {tx(
                            language,
                            'Final Salary Settlement (Accrual Frozen After Resignation)',
                            'চূড়ান্ত বেতন নিষ্পত্তি (পদত্যাগের পর বেতন যুক্ত হওয়া বন্ধ)'
                          )}
                        </p>
                        {stripDeletedArchiveMarker(m.resignationReason) && (
                          <span className="text-[11px] text-rose-700 font-medium">
                            {stripDeletedArchiveMarker(m.resignationReason)}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div className="rounded-xl bg-white border border-rose-200/80 p-2.5">
                          <p className="text-[10px] font-semibold text-slate-500">
                            {tx(language, 'Earned up to Resignation', 'পদত্যাগ পর্যন্ত অর্জিত')}
                          </p>
                          <p className="text-sm font-extrabold font-mono-num text-slate-900 mt-0.5">
                            ৳{fmtDigits(Math.round(sal.monthlyAccruedPayable).toLocaleString('en-US'), language)}
                          </p>
                          {sal.resignationMonthProrated &&
                            sal.resignationWorkedDays &&
                            sal.resignationMonthTotalDays && (
                              <p className="text-[10px] text-slate-500 mt-0.5">
                                {fmtDigits(sal.resignationWorkedDays, language)}/
                                {fmtDigits(sal.resignationMonthTotalDays, language)}{' '}
                                {tx(language, 'days last mo', 'দিন শেষ মাসে')}
                              </p>
                            )}
                        </div>
                        <div className="rounded-xl bg-white border border-amber-200 p-2.5">
                          <p className="text-[10px] font-semibold text-amber-800">
                            {tx(language, 'Previous / Added Due', 'পূর্বের / যোগকৃত বকেয়া')}
                          </p>
                          <p className="text-sm font-extrabold font-mono-num text-amber-900 mt-0.5">
                            +৳{fmtDigits(Math.round(sal.manualDueTotal).toLocaleString('en-US'), language)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-white border border-emerald-200 p-2.5">
                          <p className="text-[10px] font-semibold text-emerald-700">
                            {tx(language, 'Total Paid', 'মোট পরিশোধিত')}
                          </p>
                          <p className="text-sm font-extrabold font-mono-num text-emerald-700 mt-0.5">
                            −৳{fmtDigits(Math.round(sal.totalPaid).toLocaleString('en-US'), language)}
                          </p>
                        </div>
                        <div
                          className={`rounded-xl border p-2.5 ${
                            sal.dueAmount > 0
                              ? 'bg-rose-100/70 border-rose-300'
                              : sal.advanceAmount > 0
                                ? 'bg-blue-50 border-blue-200'
                                : 'bg-emerald-50 border-emerald-300'
                          }`}
                        >
                          <p className="text-[10px] font-bold text-slate-700">
                            {tx(language, 'Final Settlement', 'চূড়ান্ত নিষ্পত্তি')}
                          </p>
                          <p
                            className={`text-sm font-extrabold font-mono-num mt-0.5 ${
                              sal.dueAmount > 0
                                ? 'text-[#E41E3F]'
                                : sal.advanceAmount > 0
                                  ? 'text-blue-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {sal.dueAmount > 0
                              ? sal.educationYear === '2026'
                                ? `Due 2026: ৳${fmtDigits(
                                    Math.round(sal.dueAmount).toLocaleString('en-US'),
                                    language
                                  )}`
                                : `${tx(language, 'Payable Due', 'পরিশোধযোগ্য')}: ৳${fmtDigits(
                                    Math.round(sal.dueAmount).toLocaleString('en-US'),
                                    language
                                  )}`
                              : sal.advanceAmount > 0
                                ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                                    Math.round(sal.advanceAmount).toLocaleString('en-US'),
                                    language
                                  )}`
                                : tx(language, 'Paid / Clear', 'নিষ্পন্ন (ক্লিয়ার)')}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-2.5">
                        <p className="text-[11px] text-[#65676B]">
                          {tx(language, 'Current Month Salary', 'চলতি মাসের বেতন')}
                        </p>
                        <p className="text-sm font-extrabold font-mono-num text-[#050505] mt-0.5">
                          ৳{fmtDigits(sal.currentMonthSalary.toLocaleString('en-US'), language)}
                        </p>
                        <p className="text-[10px] text-[#65676B] mt-0.5">
                          {formatYYYYMM(sal.currentYearMonth, language)}
                        </p>
                      </div>
                      <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5">
                        <p className="text-[11px] text-amber-800">
                          {sal.carriedForward2026Due > 0
                            ? tx(language, 'Previous Due (Due 2026)', 'পূর্ববর্তী বকেয়া (Due 2026)')
                            : tx(language, 'Added / Previous Due', 'যোগকৃত / পূর্বের বকেয়া')}
                        </p>
                        <p className="text-sm font-extrabold font-mono-num text-amber-800 mt-0.5">
                          {sal.carriedForward2026Due > 0
                            ? `Due 2026: ৳${fmtDigits(
                                Math.round(sal.carriedForward2026Due).toLocaleString('en-US'),
                                language
                              )}`
                            : `৳${fmtDigits(sal.manualDueTotal.toLocaleString('en-US'), language)}`}
                        </p>
                      </div>
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5">
                        <p className="text-[11px] text-emerald-800">
                          {tx(language, 'Total Paid', 'মোট প্রদানকৃত')}
                        </p>
                        <p className="text-sm font-extrabold font-mono-num text-emerald-700 mt-0.5">
                          ৳{fmtDigits(sal.totalPaid.toLocaleString('en-US'), language)}
                        </p>
                      </div>
                      <div
                        className={`rounded-xl border p-2.5 ${
                          sal.status === 'due'
                            ? 'bg-rose-50 border-rose-200'
                            : sal.status === 'advance'
                              ? 'bg-blue-50 border-blue-200'
                              : sal.status === 'paid'
                                ? 'bg-emerald-50 border-emerald-200'
                                : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <p className="text-[11px] text-slate-700 font-semibold">
                          {sal.status === 'due' && sal.educationYear === '2026'
                            ? tx(language, 'Due 2026', 'বকেয়া ২০২৬ (Due 2026)')
                            : tx(language, 'Net Remaining Due', 'মোট বকেয়া')}
                        </p>
                        <p
                          className={`text-sm font-extrabold font-mono-num mt-0.5 ${
                            sal.status === 'due'
                              ? 'text-[#E41E3F]'
                              : sal.status === 'advance'
                                ? 'text-blue-700'
                                : sal.status === 'paid'
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
                          }`}
                        >
                          {sal.status === 'due'
                            ? sal.educationYear === '2026'
                              ? `Due 2026: ৳${fmtDigits(sal.dueAmount.toLocaleString('en-US'), language)}`
                              : `${tx(language, 'Due', 'বাকি')}: ৳${fmtDigits(sal.dueAmount.toLocaleString('en-US'), language)}`
                            : sal.status === 'advance'
                              ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(sal.advanceAmount.toLocaleString('en-US'), language)}`
                              : sal.status === 'paid'
                                ? tx(language, 'Paid / Clear', 'পরিশোধিত (ক্লিয়ার)')
                                : sal.status === 'no_due_added'
                                  ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                                  : tx(language, 'Not Set', 'নির্ধারিত নয়')}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Strictly Accrued Months Strip (ONLY from salaryStartMonth — zero backfilled months) */}
                  {sal.monthlyBreakdown.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold text-[#65676B]">
                        {tx(
                          language,
                          `Monthly Accrual Log (from ${formatYYYYMM(sal.startYearMonth, 'en')})`,
                          `মাসিক বেতন তালিকা (${formatYYYYMM(sal.startYearMonth, 'bn')} থেকে)`
                        )}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {sal.monthlyBreakdown.map((entry) => (
                          <span
                            key={entry.yearMonth}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold font-mono-num ${
                              entry.isResignationMonth
                                ? 'bg-rose-50 border-rose-200 text-rose-800'
                                : 'bg-[#F7F8FA] border-[#E4E6EB] text-slate-800'
                            }`}
                          >
                            <span>{formatYYYYMM(entry.yearMonth, language)}</span>
                            <span className="font-extrabold">
                              ৳{fmtDigits(entry.earned.toLocaleString('en-US'), language)}
                            </span>
                            {entry.isProrated && entry.workedDays && entry.totalDays && (
                              <span className="text-[10px] text-rose-700">
                                ({fmtDigits(entry.workedDays, language)}/{fmtDigits(entry.totalDays, language)}d)
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Headteacher-Only Salary & Resignation Controls */}
                  {isHeadteacherOnly && (
                    <div className="pt-2 border-t border-[#E4E6EB] space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (profileSalaryAction === 'add_due') {
                              setProfileSalaryAction('none');
                            } else {
                              setProfDueAmount('');
                              setProfDueNote('');
                              setProfDuePeriodType('month');
                              setProfDueMonth(getCurrentYYYYMM());
                              setProfileSalaryAction('add_due');
                            }
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          {tx(language, '+ Add Due Salary', '+ বকেয়া বেতন যোগ করুন')}
                        </button>
                        {sal.dueAmount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (profileSalaryAction === 'pay_due') {
                                setProfileSalaryAction('none');
                              } else {
                                setProfDueAmount(String(sal.dueAmount));
                                setProfDueNote(
                                  sal.isResigned
                                    ? tx(language, 'Final salary settlement', 'চূড়ান্ত বেতন পরিশোধ')
                                    : ''
                                );
                                setProfileSalaryAction('pay_due');
                              }
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            {sal.isResigned
                              ? tx(language, 'Pay Final Settlement', 'চূড়ান্ত বকেয়া পরিশোধ')
                              : tx(language, 'Pay Due', 'বকেয়া পরিশোধ')}{' '}
                            (৳{fmtDigits(sal.dueAmount.toLocaleString('en-US'), language)})
                          </button>
                        )}
                        {!sal.isResigned && !isSoleActiveHeadteacher && (
                          <button
                            type="button"
                            onClick={() => {
                              if (profileSalaryAction === 'resign') {
                                setProfileSalaryAction('none');
                              } else {
                                setProfResignDate(getTodayISO());
                                setProfResignReason('');
                                setProfileSalaryAction('resign');
                              }
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            {tx(language, 'Mark as Resigned', 'পদত্যাগ হিসেবে চিহ্নিত করুন')}
                          </button>
                        )}
                        {sal.isResigned && (
                          <button
                            type="button"
                            disabled={profSalaryBusy}
                            onClick={async () => {
                              setProfSalaryBusy(true);
                              try {
                                await reactivateResignedStaff(m.id);
                              } catch (err) {
                                pushToast(
                                  'error',
                                  err instanceof Error
                                    ? err.message
                                    : tx(language, 'Unable to restore teacher', 'শিক্ষককে পুনরায় সক্রিয় করা যায়নি')
                                );
                              } finally {
                                setProfSalaryBusy(false);
                              }
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-60"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {tx(language, 'Restore to Active', 'পুনরায় সক্রিয় করুন')}
                          </button>
                        )}
                      </div>

                      {profileSalaryAction === 'resign' && !sal.isResigned && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!profResignDate) {
                              pushToast(
                                'error',
                                tx(language, 'Please select a resignation date.', 'অনুগ্রহ করে পদত্যাগের তারিখ নির্বাচন করুন।')
                              );
                              return;
                            }
                            setProfSalaryBusy(true);
                            try {
                              await markStaffResigned(m.id, profResignDate, profResignReason);
                              setProfileSalaryAction('none');
                            } catch (err) {
                              pushToast(
                                'error',
                                err instanceof Error
                                  ? err.message
                                  : tx(language, 'Unable to mark resigned', 'পদত্যাগ সংরক্ষণ করা যায়নি')
                              );
                            } finally {
                              setProfSalaryBusy(false);
                            }
                          }}
                          className="rounded-xl bg-rose-50/80 border border-rose-200 p-3 space-y-2"
                        >
                          <p className="text-xs font-extrabold text-rose-800">
                            {tx(
                              language,
                              'Record Teacher Resignation Date (Freezes Future Monthly Salary Accrual)',
                              'শিক্ষকের পদত্যাগের তারিখ নির্ধারণ করুন (পরবর্তী মাসিক বেতন যোগ হওয়া বন্ধ হবে)'
                            )}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-bold text-rose-800 mb-1">
                                {tx(language, 'Resignation Date *', 'পদত্যাগের তারিখ *')}
                              </label>
                              <input
                                type="date"
                                required
                                value={profResignDate}
                                onChange={(e) => setProfResignDate(e.target.value)}
                                className="w-full h-9 px-2.5 rounded-lg border border-rose-300 bg-white text-xs font-bold font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-rose-800 mb-1">
                                {tx(language, 'Note / Reason (optional)', 'কারণ / নোট (ঐচ্ছিক)')}
                              </label>
                              <input
                                type="text"
                                maxLength={240}
                                value={profResignReason}
                                onChange={(e) => setProfResignReason(e.target.value)}
                                className="w-full h-9 px-2.5 rounded-lg border border-rose-200 bg-white text-xs"
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="submit"
                              disabled={profSalaryBusy}
                              className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {profSalaryBusy
                                ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                                : tx(language, 'Confirm Resignation', 'পদত্যাগ নিশ্চিত করুন')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setProfileSalaryAction('none')}
                              className="h-8 px-2.5 rounded-lg bg-white border border-[#CED0D4] text-xs font-semibold text-[#65676B]"
                            >
                              {tx(language, 'Cancel', 'বাতিল')}
                            </button>
                          </div>
                        </form>
                      )}

                      {profileSalaryAction === 'add_due' && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const amt = Math.max(0, Math.round(Number(profDueAmount) || 0));
                            if (amt <= 0) {
                              pushToast('error', tx(language, 'Enter a valid due amount.', 'সঠিক বকেয়া পরিমাণ লিখুন।'));
                              return;
                            }
                            setProfSalaryBusy(true);
                            try {
                              await recordTeacherSalary({
                                staffId: m.id,
                                type: 'due_entry',
                                salaryMonth: profDuePeriodType === 'previous' ? 'previous' : profDueMonth,
                                amount: amt,
                                advanceAdjusted: 0,
                                paymentMethod: 'Cash',
                                paymentDate: getTodayISO(),
                                notes:
                                  profDueNote.trim() ||
                                  (profDuePeriodType === 'previous'
                                    ? tx(language, 'Previous balance unpaid salary', 'পূর্ববর্তী বকেয়া বেতন')
                                    : `${formatYYYYMM(profDueMonth, language)} unpaid due`),
                              });
                              setProfileSalaryAction('none');
                              setProfDueAmount('');
                              setProfDueNote('');
                            } catch (err) {
                              pushToast(
                                'error',
                                err instanceof Error
                                  ? err.message
                                  : tx(language, 'Unable to add due salary', 'বকেয়া বেতন যোগ করা যায়নি')
                              );
                            } finally {
                              setProfSalaryBusy(false);
                            }
                          }}
                          className="rounded-xl bg-rose-50/70 border border-rose-200 p-3 space-y-2"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <select
                              value={profDuePeriodType}
                              onChange={(e) => setProfDuePeriodType(e.target.value as 'month' | 'previous')}
                              className="h-9 px-2.5 rounded-lg border border-rose-200 bg-white text-xs font-bold"
                            >
                              <option value="month">{tx(language, 'Specific Month', 'নির্দিষ্ট মাস')}</option>
                              <option value="previous">{tx(language, 'Previous Balance', 'পূর্ববর্তী বকেয়া')}</option>
                            </select>
                            {profDuePeriodType === 'month' && (
                              <input
                                type="month"
                                value={profDueMonth}
                                onChange={(e) => setProfDueMonth(e.target.value || getCurrentYYYYMM())}
                                className="h-9 px-2.5 rounded-lg border border-rose-200 bg-white text-xs font-bold"
                              />
                            )}
                            <div>
                              <label className="block text-[10px] font-bold text-rose-800 mb-0.5">
                                {tx(language, 'Due Amount (৳)', 'বকেয়া পরিমাণ (৳)')}
                              </label>
                              <input
                                type="number"
                                required
                                min={1}
                                max={10000000}
                                value={profDueAmount}
                                onChange={(e) => setProfDueAmount(e.target.value)}
                                className="w-full h-9 px-2.5 rounded-lg border border-rose-300 bg-white text-xs font-bold font-mono-num text-[#E41E3F]"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-rose-800 mb-0.5">
                              {tx(language, 'Reason / Note *', 'কারণ / বিবরণ *')}
                            </label>
                            <input
                              type="text"
                              required
                              maxLength={280}
                              value={profDueNote}
                              onChange={(e) => setProfDueNote(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-rose-200 bg-white text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="submit"
                              disabled={profSalaryBusy}
                              className="h-8 px-3 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1"
                            >
                              <Save className="w-3.5 h-3.5" />
                              {profSalaryBusy
                                ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                                : tx(language, 'Save Due', 'বকেয়া সংরক্ষণ')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setProfileSalaryAction('none')}
                              className="h-8 px-2.5 rounded-lg bg-white border border-[#CED0D4] text-xs font-semibold text-[#65676B]"
                            >
                              {tx(language, 'Cancel', 'বাতিল')}
                            </button>
                          </div>
                        </form>
                      )}

                      {profileSalaryAction === 'pay_due' && sal.dueAmount > 0 && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const amt = Math.max(0, Math.round(Number(profDueAmount) || 0));
                            if (amt <= 0 || amt > sal.dueAmount) {
                              pushToast(
                                'error',
                                tx(language, 'Enter a valid amount up to Total Due.', 'মোট বকেয়ার মধ্যে সঠিক পরিমাণ লিখুন।')
                              );
                              return;
                            }
                            setProfSalaryBusy(true);
                            try {
                              await recordTeacherSalary({
                                staffId: m.id,
                                type: 'due_payment',
                                salaryMonth: sal.effectiveEndYearMonth || getCurrentYYYYMM(),
                                amount: amt,
                                advanceAdjusted: 0,
                                paymentMethod: profPayMethod,
                                paymentDate: getTodayISO(),
                                notes:
                                  profDueNote.trim() ||
                                  (sal.isResigned
                                    ? tx(language, 'Final salary settlement paid', 'চূড়ান্ত বেতন পরিশোধ')
                                    : tx(language, 'Due salary paid', 'বকেয়া বেতন পরিশোধ')),
                              });
                              setProfileSalaryAction('none');
                              setProfDueAmount('');
                              setProfDueNote('');
                            } catch (err) {
                              pushToast(
                                'error',
                                err instanceof Error
                                  ? err.message
                                  : tx(language, 'Unable to record due payment', 'বকেয়া পরিশোধ সংরক্ষণ করা যায়নি')
                              );
                            } finally {
                              setProfSalaryBusy(false);
                            }
                          }}
                          className="rounded-xl bg-emerald-50/75 border border-emerald-200 p-3 space-y-2"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-emerald-900 mb-0.5">
                                {tx(language, 'Pay Due Amount (৳)', 'পরিশোধের পরিমাণ (৳)')}
                              </label>
                              <input
                                type="number"
                                required
                                min={1}
                                max={sal.dueAmount}
                                value={profDueAmount}
                                onChange={(e) => setProfDueAmount(e.target.value)}
                                className="w-full h-9 px-2.5 rounded-lg border border-emerald-300 bg-white text-xs font-bold font-mono-num text-emerald-800"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-emerald-900 mb-0.5">
                                {tx(language, 'Payment Method', 'পরিশোধের মাধ্যম')}
                              </label>
                              <select
                                value={profPayMethod}
                                onChange={(e) =>
                                  setProfPayMethod(e.target.value as TeacherSalaryTransaction['paymentMethod'])
                                }
                                className="w-full h-9 px-2.5 rounded-lg border border-emerald-200 bg-white text-xs font-bold"
                              >
                                <option value="Cash">Cash</option>
                                <option value="bKash">bKash</option>
                                <option value="Nagad">Nagad</option>
                                <option value="Bank">Bank</option>
                              </select>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-emerald-900 mb-0.5">
                              {tx(language, 'Receipt Note (optional)', 'রসিদ নোট (ঐচ্ছিক)')}
                            </label>
                            <input
                              type="text"
                              maxLength={280}
                              value={profDueNote}
                              onChange={(e) => setProfDueNote(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-emerald-200 bg-white text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="submit"
                              disabled={profSalaryBusy}
                              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {profSalaryBusy
                                ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                                : tx(language, 'Confirm Pay Due', 'পরিশোধ নিশ্চিত করুন')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setProfileSalaryAction('none')}
                              className="h-8 px-2.5 rounded-lg bg-white border border-[#CED0D4] text-xs font-semibold text-[#65676B]"
                            >
                              {tx(language, 'Cancel', 'বাতিল')}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Automated Teacher Performance Evaluation Breakdown */}
            {perf && (
              <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#1877F2]" />
                    <h3 className="text-sm font-extrabold text-[#050505]">
                      {tx(
                        language,
                        'Automated Teacher Performance & App Activity',
                        'স্বয়ংক্রিয় শিক্ষক মূল্যায়ন ও অ্যাপ কার্যক্রম'
                      )}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-extrabold ${getPerformanceTierBadgeClass(perf.tier)}`}
                    >
                      {perf.bracketTitle}
                      {language === 'bn' ? ` · ${perf.titleBn}` : ''}
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-[#F0F2F5] text-xs font-extrabold font-mono-num text-[#050505]">
                      {fmtDigits(perf.score, language)} / {fmtDigits(100, language)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-xl bg-[#F7F8FA] p-2.5 border border-[#E4E6EB]">
                    <p className="text-[11px] text-[#65676B]">
                      {tx(language, 'Attendance & Punctuality', 'উপস্থিতি ও সময়নিষ্ঠা')}
                    </p>
                    <p className="text-sm font-extrabold font-mono-num text-[#050505] mt-0.5">
                      {fmtDigits(perf.attendanceScore, language)} / {fmtDigits(55, language)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F7F8FA] p-2.5 border border-[#E4E6EB]">
                    <p className="text-[11px] text-[#65676B]">
                      {tx(language, 'Student Attendance Days', 'শিক্ষার্থী হাজিরা দিবস')}
                    </p>
                    <p className="text-sm font-extrabold font-mono-num text-[#1877F2] mt-0.5">
                      {fmtDigits(perf.workMetrics.studentAttendanceDays, language)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F7F8FA] p-2.5 border border-[#E4E6EB]">
                    <p className="text-[11px] text-[#65676B]">
                      {tx(language, 'Exam Mark Entries', 'নম্বর এন্ট্রি')}
                    </p>
                    <p className="text-sm font-extrabold font-mono-num text-emerald-700 mt-0.5">
                      {fmtDigits(perf.workMetrics.markEntriesCount, language)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F7F8FA] p-2.5 border border-[#E4E6EB]">
                    <p className="text-[11px] text-[#65676B]">
                      {tx(language, 'Notices / Profile', 'নোটিশ / প্রোফাইল')}
                    </p>
                    <p className="text-sm font-extrabold font-mono-num text-[#050505] mt-0.5">
                      {fmtDigits(perf.workMetrics.noticesPublished, language)} ·{' '}
                      {fmtDigits(perf.workMetrics.profileCompletenessPercent, language)}%
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Personal, Academic & Full Address Details */}
            <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-3">
              <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Personal, Academic & Address Details', 'ব্যক্তিগত, শিক্ষাগত ও ঠিকানার তথ্য')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {(fatherBn || fatherEn) && (
                  <div className="rounded-xl bg-[#F7F8FA] p-3">
                    <span className="text-[#65676B] block">
                      {tx(language, "Father's Name", 'পিতার নাম')}
                    </span>
                    {fatherBn && <p className="font-bold text-[#050505]">{fatherBn}</p>}
                    {fatherEn && <p className="text-[#65676B] font-semibold">{fatherEn}</p>}
                  </div>
                )}
                {(motherBn || motherEn) && (
                  <div className="rounded-xl bg-[#F7F8FA] p-3">
                    <span className="text-[#65676B] block">
                      {tx(language, "Mother's Name", 'মাতার নাম')}
                    </span>
                    {motherBn && <p className="font-bold text-[#050505]">{motherBn}</p>}
                    {motherEn && <p className="text-[#65676B] font-semibold">{motherEn}</p>}
                  </div>
                )}
                {qualification && (
                  <div className="rounded-xl bg-[#F7F8FA] p-3">
                    <span className="text-[#65676B] block">
                      {tx(language, 'Qualification', 'শিক্ষাগত যোগ্যতা')}
                    </span>
                    <p className="font-bold text-[#050505] flex items-center gap-1 mt-0.5">
                      <Award className="w-3.5 h-3.5 text-[#1877F2]" />
                      {qualification}
                    </p>
                  </div>
                )}
                {(assignedClassSubjects.length > 0 || assignedClasses.length > 0 || subjects.length > 0) && (
                  <div className="rounded-xl bg-[#F7F8FA] p-3 sm:col-span-2">
                    <span className="text-[#65676B] flex items-center gap-1.5 mb-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                      {tx(language, 'Assigned Classes & Subjects', 'দায়িত্বপ্রাপ্ত শ্রেণি ও বিষয়সমূহ')}
                    </span>
                    <AssignedClassSubjectsDisplay
                      assignments={assignedClassSubjects}
                      fallbackClasses={assignedClasses}
                      fallbackSubjects={subjects}
                      language={language}
                    />
                  </div>
                )}
                {bio && (
                  <div className="rounded-xl bg-[#F7F8FA] p-3 sm:col-span-2">
                    <span className="text-[#65676B] block">
                      {tx(language, 'Short Bio', 'সংক্ষিপ্ত পরিচিতি')}
                    </span>
                    <p className="text-[#050505] mt-0.5 leading-relaxed">{bio}</p>
                  </div>
                )}
                <div className="rounded-xl bg-[#F7F8FA] p-3 sm:col-span-2">
                  <span className="text-[#65676B] flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#1877F2]" />
                    {tx(language, 'Present Address', 'বর্তমান ঠিকানা')}
                  </span>
                  <p className="font-bold text-[#050505] mt-0.5">
                    {presentAddr || tx(language, 'Not provided', 'প্রদান করা হয়নি')}
                  </p>
                </div>
                {permanentAddr && (
                  <div className="rounded-xl bg-[#F7F8FA] p-3 sm:col-span-2">
                    <span className="text-[#65676B] flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                      {tx(language, 'Permanent Address', 'স্থায়ী ঠিকানা')}
                    </span>
                    <p className="font-bold text-[#050505] mt-0.5">{permanentAddr}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Uploaded Documents & Digital Signature */}
            {canSeeDocs && (
              <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-4">
                <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#1877F2]" />
                  {tx(language, 'Uploaded Documents & Signature', 'আপলোডকৃত কাগজপত্র ও স্বাক্ষর')}
                </h3>

                {/* Academic & Training Certificates */}
                <div className="space-y-2">
                  <p className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
                    <GraduationCap className="w-4 h-4" />
                    {tx(language, 'Academic & Training Certificates', 'শিক্ষাগত ও প্রশিক্ষণ সনদ')} (
                    {fmtDigits(resolved.academicDocs.length, language)})
                  </p>
                  {resolved.academicDocs.length === 0 ? (
                    <p className="text-xs text-[#65676B] bg-[#F7F8FA] rounded-xl p-3">
                      {tx(language, 'No academic or training certificates uploaded yet.', 'কোনো শিক্ষাগত বা প্রশিক্ষণ সনদ আপলোড করা হয়নি।')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {resolved.academicDocs.map((item) => (
                        <div
                          key={item.doc.id}
                          className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5 flex items-center justify-between gap-2 flex-wrap"
                        >
                          <div className="min-w-0">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10px] font-extrabold text-emerald-800">
                              {language === 'bn' ? `${item.labelBn} (${item.labelEn})` : item.labelEn}
                            </span>
                            <p className="text-xs font-bold text-[#050505] truncate mt-0.5">
                              {item.doc.name}
                            </p>
                            <p className="text-[10px] text-[#65676B]">
                              {formatFileSize(item.doc.sizeBytes, language)}
                              {item.doc.uploadedAt
                                ? ` · ${formatDateDMY(item.doc.uploadedAt, language)}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(item.doc)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              {tx(language, 'View', 'দেখুন')}
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerDocumentDownload(item.doc)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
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

                {/* NID or Birth Certificate */}
                <div className="space-y-2">
                  <p className="text-xs font-extrabold text-[#1877F2] flex items-center gap-1.5">
                    <IdCard className="w-4 h-4" />
                    {tx(language, 'NID or Birth Certificate', 'এনআইডি বা জন্ম নিবন্ধন')} (
                    {fmtDigits(resolved.nidDocs.length, language)})
                  </p>
                  {resolved.nidDocs.length === 0 ? (
                    <p className="text-xs text-[#65676B] bg-[#F7F8FA] rounded-xl p-3">
                      {tx(language, 'No NID documents uploaded yet.', 'কোনো এনআইডি আপলোড করা হয়নি।')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {resolved.nidDocs.map((item) => (
                        <div
                          key={item.doc.id}
                          className="rounded-xl border border-blue-200 bg-blue-50/40 p-2.5 flex items-center justify-between gap-2 flex-wrap"
                        >
                          <div className="min-w-0">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-white border border-blue-200 text-[10px] font-extrabold text-[#1877F2]">
                              {language === 'bn' ? `${item.labelBn} (${item.labelEn})` : item.labelEn}
                            </span>
                            <p className="text-xs font-bold text-[#050505] truncate mt-0.5">
                              {item.doc.name}
                            </p>
                            <p className="text-[10px] text-[#65676B]">
                              {formatFileSize(item.doc.sizeBytes, language)}
                              {item.doc.uploadedAt
                                ? ` · ${formatDateDMY(item.doc.uploadedAt, language)}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(item.doc)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              {tx(language, 'View', 'দেখুন')}
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerDocumentDownload(item.doc)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-[11px] font-bold inline-flex items-center gap-1"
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

                {/* Digital Signature */}
                {signatureDataUrl && (
                  <div className="space-y-1.5 pt-2 border-t border-[#E4E6EB]">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                        <PenTool className="w-3.5 h-3.5 text-[#1877F2]" />
                        {tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
                      </p>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await downloadUniversalDataUrl(
                              signatureDataUrl,
                              `${(fullNameEn || 'signature').replace(/\s+/g, '_')}_signature.png`,
                              'image/png'
                            );
                            pushToast(
                              'success',
                              tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
                            );
                          } catch {
                            pushToast(
                              'error',
                              tx(language, 'Could not download signature.', 'স্বাক্ষর ডাউনলোড করা যায়নি।')
                            );
                          }
                        }}
                        className="text-[11px] font-bold text-[#1877F2] hover:underline inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        {tx(language, 'Download PNG', 'PNG ডাউনলোড')}
                      </button>
                    </div>
                    <div className="rounded-xl bg-white border border-slate-200 p-3 inline-block">
                      <img
                        src={signatureDataUrl}
                        alt={tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
                        loading="lazy"
                        decoding="async"
                        className="h-14 max-w-[220px] object-contain"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {previewDoc && <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}
        {editProfileOpen && canAdminEditProfile && (
          <AdminEditUserModal
            user={u}
            staffMember={m}
            onClose={() => setEditProfileOpen(false)}
          />
        )}
      </div>
    );
  }

  // ==================== STUDENT FULL PROFILE ====================
  const s = resolved.student;
  const presentAddr = formatStructuredAddress(s.presentAddress) || s.address || '';
  const permanentAddr = s.sameAsPresentAddress
    ? presentAddr
    : formatStructuredAddress(s.permanentAddress) || '';
  const phoneDisplay = formatDisplayMobile(s.normalizedPhone, s.phoneNumber);
  const telHref = phoneDisplay ? `tel:${phoneDisplay.replace(/[^\d+]/g, '')}` : '';
  const isNewAdm = isNewAdmissionForEducationYear(s, settings.academicSession);
  const isLeftStudent = s.status === 'left';
  const studentSiblings = findSiblingsForStudent(s, students, familySiblings);
  const studentFeeSummary = calculateStudentFeeSummary(
    s,
    fees,
    settings,
    s.session || settings.academicSession
  );

  const handleMarkAsLeftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAdminEditProfile || leftActionBusy) return;
    const cleanDate = leftDateDraft.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      pushToast(
        'error',
        tx(language, 'Please select a valid Leaving Date.', 'অনুগ্রহ করে একটি সঠিক স্কুল ত্যাগের তারিখ নির্বাচন করুন।')
      );
      return;
    }
    setLeftActionBusy(true);
    try {
      await updateStudent(s.id, {
        status: 'left',
        leftDate: cleanDate,
        leftReason: leftReasonDraft.trim(),
      });
      setLeftFormOpen(false);
      pushToast(
        'success',
        tx(
          language,
          `${s.fullName} marked as Left School (${formatDateDMY(cleanDate, 'en')}). Monthly tuition is frozen and financial records are archived.`,
          `${s.fullNameBn || s.fullName}-কে স্কুল ত্যাগ (Left) হিসেবে সংরক্ষণ করা হয়েছে। মাসিক বেতন স্থগিত ও বকেয়া হিসাব আর্কাইভে সংরক্ষিত থাকবে।`
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not mark student as Left School.', 'শিক্ষার্থীকে স্কুল ত্যাগ হিসেবে সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setLeftActionBusy(false);
    }
  };

  const handleReactivateStudent = async () => {
    if (!canAdminEditProfile || leftActionBusy) return;
    setLeftActionBusy(true);
    try {
      await updateStudent(s.id, {
        status: 'active',
        leftDate: '',
        leftReason: '',
      });
      pushToast(
        'success',
        tx(
          language,
          `${s.fullName} has been re-activated and restored to active class roster.`,
          `${s.fullNameBn || s.fullName}-কে পুনরায় সক্রিয় (Active) শ্রেণি তালিকায় ফিরিয়ে আনা হয়েছে।`
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not re-activate student.', 'শিক্ষার্থীকে পুনরায় সক্রিয় করা যায়নি।')
      );
    } finally {
      setLeftActionBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      onClick={closeEntityProfile}
      role="dialog"
      aria-modal="true"
    >
      <div
        key={`student-profile-modal-${s.id}`}
        className="bg-[#F0F2F5] rounded-2xl w-full max-w-3xl max-h-[100dvh] sm:max-h-[94dvh] flex flex-col shadow-2xl my-auto overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Top Bar — Title + Close pinned top-right, Actions cleanly wrapped on row below */}
        <div className="bg-white border-b border-[#E4E6EB] px-4 py-3 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <GraduationCap className="w-5 h-5 text-[#1877F2] shrink-0" />
              <h2 className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                {tx(language, 'Full Student Profile', 'শিক্ষার্থীর পূর্ণ প্রোফাইল')}
              </h2>
            </div>
            <button
              type="button"
              onClick={closeEntityProfile}
              className="min-h-[34px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1 shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
              {tx(language, 'Close', 'বন্ধ করুন')}
            </button>
          </div>
          {(canAdminEditProfile ||
            canClassTeacherEditClass(s.className, currentProfile, staff, settings)) && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F0F2F5]">
              {canAdminEditProfile && !isLeftStudent && (
                <button
                  type="button"
                  onClick={() => {
                    setLeftDateDraft(getTodayISO());
                    setLeftReasonDraft('');
                    setLeftFormOpen((prev) => !prev);
                  }}
                  className="min-h-[34px] px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-xs font-bold text-amber-900 inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Archive className="w-3.5 h-3.5" />
                  {tx(language, 'Mark as Left School', 'স্কুল ত্যাগ (Left)')}
                </button>
              )}
              {canAdminEditProfile && isLeftStudent && (
                <button
                  type="button"
                  disabled={leftActionBusy}
                  onClick={handleReactivateStudent}
                  className="min-h-[34px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-bold text-white inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {tx(language, 'Re-activate', 'পুনরায় সক্রিয়')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditProfileOpen(true)}
                className="min-h-[34px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-xs font-bold text-white inline-flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                {canAdminEditProfile
                  ? tx(language, 'Edit Profile', 'প্রোফাইল এডিট')
                  : tx(language, 'Edit (Approval)', 'এডিট (অনুমোদন)')}
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain p-3.5 sm:p-5 pb-[120px] space-y-4">
          {/* Mark as Left School Confirmation Form (Admin & Headteacher) */}
          {canAdminEditProfile && leftFormOpen && !isLeftStudent && (
            <form
              onSubmit={handleMarkAsLeftSubmit}
              className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <Archive className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-extrabold text-amber-950">
                      {tx(language, 'Mark Student as Left School (Archive)', 'শিক্ষার্থীকে স্কুল ত্যাগ (Left / Archive) হিসেবে চিহ্নিত করুন')}
                    </h3>
                    <p className="text-xs text-amber-900 mt-0.5">
                      {tx(
                        language,
                        'Monthly tuition will freeze from the leaving month onward. The student will be hidden from active rosters, QR attendance, auto-absence, and merit lists, while all financial history & unpaid dues stay preserved in Economic Account -> Left / Due Archive.',
                        'স্কুল ত্যাগের মাস থেকে স্বয়ংক্রিয় মাসিক বেতন স্থগিত হবে। শিক্ষার্থী সক্রিয় শ্রেণি তালিকা, QR হাজিরা, অটো-অনুপস্থিতি ও মেধাতালিকা থেকে বাদ পড়বে, তবে সম্পূর্ণ আর্থিক হিসাব ও বকেয়া Economic Account -> Left / Due Archive-এ সংরক্ষিত থাকবে।'
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLeftFormOpen(false)}
                  className="p-1 rounded-lg hover:bg-amber-200/60 text-amber-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-amber-950 mb-1">
                    {tx(language, 'Leaving Date *', 'স্কুল ত্যাগের তারিখ *')}
                  </label>
                  <input
                    type="date"
                    required
                    value={leftDateDraft}
                    onChange={(e) => setLeftDateDraft(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-amber-300 text-xs font-bold font-mono-num text-[#050505]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-amber-950 mb-1">
                    {tx(language, 'Reason / Note (Optional)', 'কারণ / মন্তব্য (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={leftReasonDraft}
                    onChange={(e) => setLeftReasonDraft(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-amber-300 text-xs text-[#050505]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <span className="text-xs font-bold text-amber-950">
                  {tx(language, 'Current Unpaid Due:', 'বর্তমান বকেয়া:')}{' '}
                  <span className="font-mono-num text-rose-700">
                    ৳{fmtDigits(Math.round(studentFeeSummary.accruedDueAmount).toLocaleString(), language)}
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLeftFormOpen(false)}
                    className="h-9 px-3.5 rounded-xl bg-white border border-amber-300 text-xs font-bold text-amber-950 hover:bg-amber-100"
                  >
                    {tx(language, 'Cancel', 'বাতিল')}
                  </button>
                  <button
                    type="submit"
                    disabled={leftActionBusy}
                    className="h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    {leftActionBusy
                      ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                      : tx(language, 'Confirm Mark as Left School', 'স্কুল ত্যাগ নিশ্চিত করুন')}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Left School Status Banner */}
          {isLeftStudent && (
            <div className="bg-rose-50 border-2 border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-rose-900">
                    {isStudentDeletedArchive(s)
                      ? tx(language, 'Deleted Account (Store Account)', 'মুছে ফেলা অ্যাকাউন্ট (স্টোর অ্যাকাউন্ট)')
                      : tx(language, 'Left School / Due Archive Student', 'স্কুল ত্যাগ / বকেয়া আর্কাইভ শিক্ষার্থী')}
                  </p>
                  <p className="text-xs text-rose-800">
                    {isStudentDeletedArchive(s)
                      ? tx(language, 'Archived Date:', 'আর্কাইভের তারিখ:')
                      : tx(language, 'Leaving Date:', 'স্কুল ত্যাগের তারিখ:')}{' '}
                    <span className="font-bold font-mono-num">
                      {s.leftDate ? formatDateDMY(s.leftDate, language) : tx(language, 'Recorded', 'নথিভুক্ত')}
                    </span>
                    {' · '}
                    {tx(
                      language,
                      'Automatic monthly tuition is frozen from leaving month onward.',
                      'স্কুল ত্যাগের মাস থেকে স্বয়ংক্রিয় মাসিক বেতন স্থগিত রয়েছে।'
                    )}
                  </p>
                  {stripDeletedArchiveMarker(s.leftReason) && (
                    <p className="text-xs text-rose-700">
                      {tx(language, 'Note:', 'মন্তব্য:')} {stripDeletedArchiveMarker(s.leftReason)}
                    </p>
                  )}
                  {canSeeStudentFees && (
                    <p className="text-xs font-extrabold">
                      {studentFeeSummary.accruedDueAmount > 0 ? (
                        <span className="text-rose-700">
                          {tx(
                            language,
                            `Unpaid Due: ৳${Math.round(studentFeeSummary.accruedDueAmount).toLocaleString()} — Certificate & MarkSheet downloads are locked until due reaches ৳0.`,
                            `অপরিশোধিত বকেয়া: ৳${fmtDigits(Math.round(studentFeeSummary.accruedDueAmount).toLocaleString(), 'bn')} — বকেয়া ৳০ না হওয়া পর্যন্ত সার্টিফিকেট ও মার্কশিট ডাউনলোড বন্ধ থাকবে।`
                          )}
                        </span>
                      ) : (
                        <span className="text-emerald-700">
                          {tx(language, 'All Dues Cleared (৳0).', 'সকল বকেয়া পরিশোধিত (৳০)।')}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>
              {canAdminEditProfile && (
                <button
                  type="button"
                  disabled={leftActionBusy}
                  onClick={handleReactivateStudent}
                  className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {tx(language, 'Re-activate Student', 'পুনরায় সক্রিয় করুন')}
                </button>
              )}
            </div>
          )}

          {/* Student Hero Header — Bangla Name FIRST, then English Name */}
          <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 sm:p-5 flex flex-col sm:flex-row items-start gap-4">
            {(() => {
              const studentPhoto = getAvatarUrl(s);
              return studentPhoto ? (
                <img
                  key={`profile-avatar-${s.id}`}
                  src={studentPhoto}
                  alt={s.fullNameBn || s.fullName}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-[#1877F2]/30 shrink-0"
                />
              ) : (
                <div
                  key={`profile-initial-${s.id}`}
                  className="w-20 h-20 rounded-2xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center text-3xl font-extrabold shrink-0"
                >
                  {(s.fullNameBn || s.fullName || 'S').charAt(0).toUpperCase()}
                </div>
              );
            })()}

            <div className="flex-1 min-w-0 space-y-1.5">
              {s.fullNameBn && (
                <h3 className="text-lg sm:text-xl font-extrabold text-[#050505] leading-snug">
                  {s.fullNameBn}
                </h3>
              )}
              <p
                className={
                  s.fullNameBn
                    ? 'text-sm font-bold text-[#65676B]'
                    : 'text-lg sm:text-xl font-extrabold text-[#050505]'
                }
              >
                {s.fullName}
              </p>

              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                <span className="px-2.5 py-0.5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold">
                  {localizeClassName(s.className, language)} · {tx(language, 'Sec', 'শাখা')}{' '}
                  {s.section || 'A'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#E7F3FF] text-[#1877F2] text-[11px] font-bold font-mono-num">
                  {tx(language, 'Roll', 'রোল')}: {fmtDigits(s.rollNumber, language)}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold font-mono-num">
                  {tx(language, 'Session', 'শিক্ষাবর্ষ')}:{' '}
                  {fmtDigits(s.session || settings.academicSession, language)}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    isLeftStudent
                      ? 'bg-rose-100 text-rose-800 border border-rose-200'
                      : isNewAdm
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {isLeftStudent
                    ? localizeStatus('left', language)
                    : isNewAdm
                      ? tx(
                          language,
                          `New Admission (${extractEducationYear(settings.academicSession)})`,
                          `নতুন ভর্তি (${fmtDigits(extractEducationYear(settings.academicSession), 'bn')})`
                        )
                      : localizeStatus(s.status, language)}
                </span>
                <SiblingBadge count={studentSiblings.length} language={language} />
              </div>

              <div className="flex items-center gap-3 flex-wrap pt-1 text-xs text-[#65676B]">
                {phoneDisplay && (
                  <a
                    href={telHref}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold font-mono-num"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {phoneDisplay}
                  </a>
                )}
                {s.dateOfBirth && (
                  <span>
                    {tx(language, 'DOB:', 'জন্ম তারিখ:')}{' '}
                    <span className="font-mono-num font-bold text-[#050505]">
                      {formatDateDMY(s.dateOfBirth, language)}
                    </span>
                  </span>
                )}
                {s.bloodGroup && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 font-bold">
                    {tx(language, 'Blood:', 'রক্ত:')}{' '}
                    {s.bloodGroup}
                  </span>
                )}
                {s.gender && <span>{s.gender}</span>}
              </div>
            </div>
          </div>

          {/* Linked Siblings in School (আপন ভাই-বোন) */}
          {studentSiblings.length > 0 && (
            <SiblingsInSchoolCard
              siblings={studentSiblings}
              language={language}
              onOpenSibling={
                effectiveRole !== 'student'
                  ? (sib) => openEntityProfile({ kind: 'student', studentId: sib.id })
                  : undefined
              }
              onSwitchSibling={
                effectiveRole === 'student'
                  ? (uid) => {
                      void switchSiblingAccount(uid);
                      closeEntityProfile();
                    }
                  : undefined
              }
            />
          )}

          {/* Attendance Percentage & Summary */}
          {renderAttendanceSummaryCard(resolved.attStats)}

          {/* Parents & Full Address Details */}
          <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#1877F2]" />
              {tx(language, 'Parents, Guardian & Address Details', 'পিতা-মাতা, অভিভাবক ও ঠিকানা')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-[#F7F8FA] p-3">
                <span className="text-[#65676B] block">
                  {tx(language, "Father's Name", 'পিতার নাম')}
                </span>
                {s.fatherNameBn && <p className="font-bold text-[#050505]">{s.fatherNameBn}</p>}
                <p className={s.fatherNameBn ? 'text-[#65676B] font-semibold' : 'font-bold text-[#050505]'}>
                  {s.fatherName || (!s.fatherNameBn ? '—' : '')}
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F8FA] p-3">
                <span className="text-[#65676B] block">
                  {tx(language, "Mother's Name", 'মাতার নাম')}
                </span>
                {s.motherNameBn && <p className="font-bold text-[#050505]">{s.motherNameBn}</p>}
                <p className={s.motherNameBn ? 'text-[#65676B] font-semibold' : 'font-bold text-[#050505]'}>
                  {s.motherName || (!s.motherNameBn ? '—' : '')}
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F8FA] p-3">
                <span className="text-[#65676B] block">
                  {tx(language, 'Guardian Name', 'অভিভাবকের নাম')}
                </span>
                <p className="font-bold text-[#050505]">{s.guardianName || '—'}</p>
              </div>
              <div className="rounded-xl bg-[#F7F8FA] p-3">
                <span className="text-[#65676B] block">
                  {tx(language, 'Student ID', 'শিক্ষার্থী আইডি')}
                </span>
                <p className="font-bold font-mono-num text-[#050505]">{s.id}</p>
              </div>
              <div className="rounded-xl bg-[#F7F8FA] p-3 sm:col-span-2">
                <span className="text-[#65676B] flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#1877F2]" />
                  {tx(language, 'Present Address', 'বর্তমান ঠিকানা')}
                </span>
                <p className="font-bold text-[#050505] mt-0.5">
                  {presentAddr || tx(language, 'Not provided', 'প্রদান করা হয়নি')}
                </p>
              </div>
              {permanentAddr && (
                <div className="rounded-xl bg-[#F7F8FA] p-3 sm:col-span-2">
                  <span className="text-[#65676B] flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                    {tx(language, 'Permanent Address', 'স্থায়ী ঠিকানা')}
                  </span>
                  <p className="font-bold text-[#050505] mt-0.5">{permanentAddr}</p>
                </div>
              )}
            </div>
          </div>

          {/* Admission & Academic History (Preserved Admission Form, Documents & A4 PDF) */}
          <StudentAdmissionHistoryCard
            student={s}
            linkedUser={resolved.linkedUser}
            canSeeDocs={canSeeDocs}
            canSeeFinancialSummary={canSeeStudentFees}
            examResultsCount={resolved.studentResults.length}
          />

          {/* Student Exam Results */}
          <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              {tx(language, 'Exam Results History', 'পরীক্ষার ফলাফলের বিবরণ')} (
              {fmtDigits(resolved.studentResults.length, language)})
            </h3>
            {resolved.studentResults.length === 0 ? (
              <p className="text-xs text-[#65676B] bg-[#F7F8FA] rounded-xl p-3">
                {tx(language, 'No exam results published for this student yet.', 'এই শিক্ষার্থীর কোনো পরীক্ষার ফলাফল এখনো প্রকাশিত হয়নি।')}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#E4E6EB]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FA] text-[#65676B] border-b border-[#E4E6EB]">
                    <tr>
                      <th className="px-3 py-2 font-bold">{tx(language, 'Exam', 'পরীক্ষা')}</th>
                      <th className="px-3 py-2 font-bold">{tx(language, 'Session', 'শিক্ষাবর্ষ')}</th>
                      <th className="px-3 py-2 font-bold text-right">{tx(language, 'Marks', 'নম্বর')}</th>
                      <th className="px-3 py-2 font-bold text-center">{tx(language, 'GPA', 'জিপিএ')}</th>
                      <th className="px-3 py-2 font-bold text-center">{tx(language, 'Grade', 'গ্রেড')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E6EB]">
                    {resolved.studentResults.map((r, idx) => (
                      <tr key={`${r.id || 'res'}-${idx}`}>
                        <td className="px-3 py-2 font-bold text-[#050505]">
                          {r.examName}
                        </td>
                        <td className="px-3 py-2 font-mono-num text-[#65676B]">
                          {fmtDigits(r.session || settings.academicSession, language)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num font-bold text-[#050505]">
                          {fmtDigits(r.obtainedTotal, language)} / {fmtDigits(r.totalMarks, language)}
                        </td>
                        <td className="px-3 py-2 text-center font-mono-num font-bold text-[#1877F2]">
                          {fmtDigits(Number(r.gpa || 0).toFixed(2), language)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                              r.letterGrade === 'F'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {r.letterGrade}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Student Fee Ledger (Strictly Role-Restricted: Headteacher, Admin, Accountant & Student Self) */}
          {canSeeStudentFees && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 px-1">
                <Wallet className="w-4 h-4 text-[#1877F2]" />
                <h3 className="text-sm font-extrabold text-[#050505]">
                  {tx(language, 'Yearly Fee Ledger & Payments', 'বার্ষিক ফি ও পরিশোধের হিসাব')}
                </h3>
              </div>
              <StudentFeeLedgerView
                student={s}
                allFees={fees}
                canEditCustomFee={isAdminOrHt}
                defaultExpandDiscountEditor={effectiveRole === 'headteacher'}
                showSixSummaryCards={true}
                canManageExtraDue={effectiveRole === 'headteacher' || effectiveRole === 'admin'}
                canCollectFee={false}
              />
            </div>
          )}

          {/* Student Uploaded Birth Certificate & Parents NID */}
          {canSeeDocs && (
            <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-3">
              <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
                <IdCard className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Birth Certificate & Parents NID', 'জন্ম নিবন্ধন ও পিতা-মাতার এনআইডি')} (
                {fmtDigits(resolved.nidDocs.length, language)})
              </h3>
              {resolved.nidDocs.length === 0 ? (
                <p className="text-xs text-[#65676B] bg-[#F7F8FA] rounded-xl p-3">
                  {tx(language, 'No documents uploaded on file yet.', 'এখনো কোনো কাগজপত্র সংযুক্ত করা হয়নি।')}
                </p>
              ) : (
                <div className="space-y-2">
                  {resolved.nidDocs.map((item) => (
                    <div
                      key={item.doc.id}
                      className="rounded-xl border border-blue-200 bg-blue-50/40 p-2.5 flex items-center justify-between gap-2 flex-wrap"
                    >
                      <div className="min-w-0">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-white border border-blue-200 text-[10px] font-extrabold text-[#1877F2]">
                          {language === 'bn' ? `${item.labelBn} (${item.labelEn})` : item.labelEn}
                        </span>
                        <p className="text-xs font-bold text-[#050505] truncate mt-0.5">
                          {item.doc.name}
                        </p>
                        <p className="text-[10px] text-[#65676B]">
                          {formatFileSize(item.doc.sizeBytes, language)}
                          {item.doc.uploadedAt
                            ? ` · ${formatDateDMY(item.doc.uploadedAt, language)}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(item.doc)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {tx(language, 'View', 'দেখুন')}
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerDocumentDownload(item.doc)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-[11px] font-bold inline-flex items-center gap-1"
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
          )}
        </div>
      </div>

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
      {editProfileOpen &&
        (canAdminEditProfile ||
          canClassTeacherEditClass(s.className, currentProfile, staff, settings)) && (
          <AdminEditUserModal
            key={`edit-student-${s.id}`}
            user={
              canAdminEditProfile &&
              resolved.linkedUser &&
              (resolved.linkedUser.linkedStudentId === s.id ||
                resolved.linkedUser.uid ===
                  `usr_stu_${String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`)
                ? { ...resolved.linkedUser }
                : null
            }
            student={{ ...s }}
            onClose={() => setEditProfileOpen(false)}
          />
        )}
    </div>
  );
};
