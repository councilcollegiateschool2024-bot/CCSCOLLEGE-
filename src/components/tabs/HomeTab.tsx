import React, { useMemo } from 'react';
import {
  AlertCircle,
  Banknote,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileBadge,
  FileSpreadsheet,
  GraduationCap,
  Megaphone,
  Paperclip,
  Pin,
  QrCode,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeStatus, tx } from '../../lib/i18n';
import {
  calculateStudentFeeSummary,
  formatDisplayMobile,
  formatTimestamp,
  getOfficialPrintableMeta,
  getRoleLabel,
  getTodayISO,
  getUiText,
} from '../../lib/utils';
import { HomeExamScheduleSection } from '../HomeExamScheduleSection';
import { HomeExamRoutineSection } from '../HomeExamRoutineSection';
import type { SubPageId, TabId } from '../../types';

interface HomeTabProps {
  onNavigateTab: (tab: TabId) => void;
  onOpenSubPage: (page: SubPageId) => void;
}

export const HomeTab: React.FC<HomeTabProps> = ({ onNavigateTab, onOpenSubPage }) => {
  const {
    currentProfile,
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    students,
    linkedStudent,
    staff,
    attendance,
    notices,
    admissions,
    examRoutineSheets,
    examSchedules,
    leaves,
    results,
    fees,
  } = useSchool();

  const t = getUiText(language);
  const today = getTodayISO();

  const publishedNotices = useMemo(
    () =>
      notices
        .filter((n) => n.status === 'published')
        .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned))),
    [notices]
  );

  // Student Personal Self-Service Metrics (strictly scoped to own linked student record)
  const studentSelfService = useMemo(() => {
    if (effectiveRole !== 'student' || !linkedStudent) return null;
    const ownAttendance = attendance.filter(
      (a) => a.targetType === 'student' && a.targetId === linkedStudent.id
    );
    const presentOrLate = ownAttendance.filter(
      (a) => a.status === 'present' || a.status === 'late'
    ).length;
    const attendanceRate =
      ownAttendance.length > 0 ? Math.round((presentOrLate / ownAttendance.length) * 100) : 0;
    const ownResults = results.filter((r) => r.studentId === linkedStudent.id);
    const latestResult = ownResults[0] || null;
    const ownReceipts = fees.filter((f) => f.studentId === linkedStudent.id);
    const feeSummary = calculateStudentFeeSummary(linkedStudent, ownReceipts, settings);

    return {
      student: linkedStudent,
      ownAttendanceCount: ownAttendance.length,
      presentOrLate,
      attendanceRate,
      ownResults,
      latestResult,
      feeSummary,
    };
  }, [attendance, effectiveRole, fees, linkedStudent, results, settings]);

  const localizeNoticeCategory = (cat: string) => {
    const map: Record<string, string> = {
      General: 'সাধারণ',
      Examination: 'পরীক্ষা',
      Administration: 'প্রশাসন',
      Holiday: 'ছুটি',
      Admission: 'ভর্তি',
    };
    return language === 'bn' ? map[cat] || cat : cat;
  };

  // ============================================================================
  // SHARED OFFICIAL NOTICES FEED (Used by all roles)
  // ============================================================================
  const renderNoticesFeed = () => (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-base font-bold text-[#050505]">{t.recentNotices}</h2>
        <button
          type="button"
          onClick={() => onOpenSubPage('notices')}
          className="text-sm font-semibold text-[#1877F2] hover:underline"
        >
          {tx(language, 'See all', 'সব দেখুন')}
        </button>
      </div>

      {publishedNotices.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center">
          <p className="text-sm font-semibold text-[#050505]">
            {tx(language, 'No published notices yet', 'এখনো কোনো নোটিশ প্রকাশিত হয়নি')}
          </p>
          <p className="text-xs text-[#65676B] mt-1">
            {tx(
              language,
              'Announcements posted by Teachers, Admin, or Headteacher will appear here.',
              'শিক্ষক, অ্যাডমিন বা প্রধান শিক্ষকের প্রকাশিত নোটিশ এখানে দেখা যাবে।'
            )}
          </p>
        </div>
      ) : (
        publishedNotices.slice(0, 8).map((notice) => (
          <article
            key={notice.id}
            className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden"
          >
            {/* Post Header */}
            <div className="px-4 pt-4 pb-2 flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-white p-[1px] border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
                <img
                  src={schoolLogoUrl}
                  alt={getOfficialPrintableMeta(settings).primaryName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-contain"
                />
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-sm font-bold text-[#050505]">
                    {getOfficialPrintableMeta(settings).primaryName}
                  </span>
                  {notice.isPinned && (
                    <Pin
                      className="w-3.5 h-3.5 text-[#1877F2] shrink-0"
                      aria-label={tx(language, 'Pinned', 'পিন করা')}
                    />
                  )}
                </div>
                <p className="text-[11px] text-[#65676B] font-mono-num">
                  {getOfficialPrintableMeta(settings).codesLine}
                </p>
                <div className="flex items-center gap-1.5 text-xs text-[#65676B] flex-wrap mt-0.5">
                  <span>{notice.authorName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{getRoleLabel(notice.authorRole as any, language)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatTimestamp(notice.createdAt, language)}</span>
                </div>
              </div>
            </div>

            {/* Post Body */}
            <div className="px-4 py-2 space-y-2">
              <h3 className="text-base font-bold text-[#050505] leading-snug">{notice.title}</h3>
              <p className="text-sm text-[#050505]/90 leading-relaxed whitespace-pre-line">
                {notice.body}
              </p>

              <div className="pt-1 flex items-center gap-2 text-xs text-[#65676B] flex-wrap">
                <span className="font-semibold text-[#1877F2]">
                  {localizeNoticeCategory(notice.category)}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    notice.priority === 'urgent'
                      ? 'font-semibold text-[#E41E3F]'
                      : notice.priority === 'important'
                        ? 'font-semibold text-amber-700'
                        : 'text-[#65676B]'
                  }
                >
                  {notice.priority === 'urgent'
                    ? tx(language, 'Urgent Notice', 'জরুরি নোটিশ')
                    : notice.priority === 'important'
                      ? tx(language, 'Important', 'গুরুত্বপূর্ণ')
                      : tx(language, 'Official Notice', 'অফিসিয়াল নোটিশ')}
                </span>
                {notice.attachmentLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#050505] font-medium">
                      <Paperclip className="w-3.5 h-3.5 text-[#65676B]" />
                      {notice.attachmentLabel}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Post Footer */}
            <div className="mt-2 px-2 py-1.5 border-t border-[#E4E6EB] grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => onOpenSubPage('notices')}
                className="min-h-[40px] rounded-lg hover:bg-[#F0F2F5] text-xs font-semibold text-[#65676B] flex items-center justify-center gap-1.5 transition-colors"
              >
                <Megaphone className="w-4 h-4" />
                {tx(language, 'Open Notice Board', 'নোটিশ বোর্ড খুলুন')}
              </button>
              <button
                type="button"
                onClick={() => onOpenSubPage('exam_routine')}
                className="min-h-[40px] rounded-lg hover:bg-[#F0F2F5] text-xs font-semibold text-[#65676B] flex items-center justify-center gap-1.5 transition-colors"
              >
                <FileBadge className="w-4 h-4" />
                {tx(language, 'Academic Schedule', 'পরীক্ষার রুটিন')}
              </button>
            </div>
          </article>
        ))
      )}
    </div>
  );

  // ============================================================================
  // STUDENT / GUARDIAN PERSONAL SELF-SERVICE DASHBOARD (Own Data Only)
  // ============================================================================
  if (effectiveRole === 'student') {
    const stu = studentSelfService?.student;
    const stuDisplayName =
      language === 'bn'
        ? stu?.fullNameBn || stu?.fullName || currentProfile?.fullNameBn || currentProfile?.fullName
        : stu?.fullName || currentProfile?.fullName;

    const studentQuickActions: Array<{
      id: string;
      label: string;
      icon: React.ReactNode;
      iconBg: string;
      onClick: () => void;
    }> = [
      {
        id: 'fees',
        label: tx(language, 'My Fees & Dues', 'আমার ফি ও বকেয়া'),
        icon: <Banknote className="w-4 h-4 text-emerald-600" />,
        iconBg: 'bg-emerald-50',
        onClick: () => onOpenSubPage('fees'),
      },
      {
        id: 'attendance',
        label: tx(language, 'My Attendance', 'আমার হাজিরা'),
        icon: <CalendarCheck className="w-4 h-4 text-[#1877F2]" />,
        iconBg: 'bg-[#E7F3FF]',
        onClick: () => onNavigateTab('attendance'),
      },
      {
        id: 'admit',
        label: tx(language, 'My Admit Card', 'আমার প্রবেশপত্র'),
        icon: <FileBadge className="w-4 h-4 text-indigo-600" />,
        iconBg: 'bg-indigo-50',
        onClick: () => onOpenSubPage('admit_card'),
      },
      {
        id: 'results',
        label: tx(language, 'My Results', 'আমার ফলাফল'),
        icon: <FileSpreadsheet className="w-4 h-4 text-amber-600" />,
        iconBg: 'bg-amber-50',
        onClick: () => onOpenSubPage('results'),
      },
      {
        id: 'routine',
        label: tx(language, 'Exam Routine', 'পরীক্ষার রুটিন'),
        icon: <CalendarDays className="w-4 h-4 text-violet-600" />,
        iconBg: 'bg-violet-50',
        onClick: () => onOpenSubPage('exam_routine'),
      },
      {
        id: 'admission',
        label: tx(language, 'New Admission', 'নতুন ভর্তি আবেদন'),
        icon: <UserPlus className="w-4 h-4 text-rose-600" />,
        iconBg: 'bg-rose-50',
        onClick: () => onOpenSubPage('admission'),
      },
    ];

    return (
      <div className="space-y-4">
        {/* Personal Student Profile & ID Card */}
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {currentProfile?.avatarUrl ? (
                <img
                  src={currentProfile.avatarUrl}
                  alt={stuDisplayName || 'Student'}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-full object-cover border-2 border-[#1877F2] shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xl font-extrabold shrink-0">
                  {(stuDisplayName || 'S').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#1877F2] uppercase tracking-wide">
                  {tx(language, 'Student & Guardian Portal', 'শিক্ষার্থী ও অভিভাবক পোর্টাল')}
                </p>
                <h2 className="text-lg font-extrabold text-[#050505] leading-snug">
                  {stuDisplayName}
                </h2>
                <p className="text-xs font-semibold text-[#65676B] mt-0.5">
                  {stu
                    ? `${localizeClassName(stu.className, language)} · ${tx(language, 'Section', 'শাখা')} ${stu.section || 'A'} · ${tx(language, 'Roll', 'রোল')} ${fmtDigits(stu.rollNumber, language)} · ${tx(language, 'Session', 'শিক্ষাবর্ষ')} ${fmtDigits(stu.session || settings.academicSession, language)}`
                    : `${localizeClassName(currentProfile?.studentClass, language)} · ${tx(language, 'Roll', 'রোল')} ${fmtDigits(currentProfile?.studentRoll || '—', language)}`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenSubPage('profile')}
              className="min-h-[36px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 shrink-0"
            >
              <User className="w-3.5 h-3.5 text-[#1877F2]" />
              {tx(language, 'Profile', 'প্রোফাইল')}
            </button>
          </div>

          {stu && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-3 border-t border-[#E4E6EB] text-xs">
              <div className="rounded-xl bg-[#F7F8FA] p-2.5">
                <p className="text-[#65676B]">{tx(language, 'Guardian', 'অভিভাবক')}</p>
                <p className="font-bold text-[#050505] mt-0.5">{stu.guardianName}</p>
              </div>
              <div className="rounded-xl bg-[#F7F8FA] p-2.5">
                <p className="text-[#65676B]">{tx(language, 'Registered Mobile', 'নিবন্ধিত মোবাইল')}</p>
                <p className="font-bold font-mono-num text-[#050505] mt-0.5">
                  {formatDisplayMobile(stu.normalizedPhone, stu.phoneNumber)}
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F8FA] p-2.5 col-span-2 sm:col-span-1">
                <p className="text-[#65676B]">{tx(language, 'Blood Group / Status', 'রক্তের গ্রুপ / অবস্থা')}</p>
                <p className="font-bold text-[#050505] mt-0.5">
                  {stu.bloodGroup || '—'} · {localizeStatus(stu.status, language)}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Student Quick Actions Grid (100% mobile-fit, zero horizontal cutoff) */}
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {studentQuickActions.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={action.onClick}
                className="w-full min-w-0 min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] active:scale-[0.98] transition-all flex items-center gap-2 text-left"
              >
                <span
                  className={`w-7 h-7 rounded-full ${action.iconBg} flex items-center justify-center shrink-0`}
                >
                  {action.icon}
                </span>
                <span className="text-xs sm:text-sm font-semibold text-[#050505] leading-tight truncate">
                  {action.label}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Personal 2x2 KPI Grid (Strictly Own Data) */}
        {studentSelfService && (
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigateTab('attendance')}
              className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 text-left hover:bg-[#FAFBFD] transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center">
                  <CalendarCheck className="w-5 h-5" />
                </span>
                <span className="text-xs text-[#65676B] font-mono-num">
                  {fmtDigits(studentSelfService.presentOrLate, language)}/
                  {fmtDigits(studentSelfService.ownAttendanceCount, language)}{' '}
                  {tx(language, 'days', 'দিন')}
                </span>
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-[#050505] font-mono-num mt-3">
                {studentSelfService.ownAttendanceCount > 0
                  ? `${fmtDigits(studentSelfService.attendanceRate, language)}%`
                  : '—'}
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5">
                {tx(language, 'My Attendance', 'আমার হাজিরা')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenSubPage('results')}
              className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 text-left hover:bg-[#FAFBFD] transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <FileSpreadsheet className="w-5 h-5" />
                </span>
                <span className="text-xs text-[#65676B]">
                  {fmtDigits(studentSelfService.ownResults.length, language)}{' '}
                  {tx(
                    language,
                    studentSelfService.ownResults.length === 1 ? 'exam' : 'exams',
                    'পরীক্ষা'
                  )}
                </span>
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-[#050505] font-mono-num mt-3">
                {studentSelfService.latestResult
                  ? fmtDigits(studentSelfService.latestResult.gpa.toFixed(2), language)
                  : '—'}
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5">
                {studentSelfService.latestResult
                  ? `${tx(language, 'Latest GPA', 'সর্বশেষ জিপিএ')} (${studentSelfService.latestResult.letterGrade})`
                  : tx(language, 'My Results', 'আমার ফলাফল')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenSubPage('fees')}
              className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 text-left hover:bg-[#FAFBFD] transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </span>
                <span className="text-xs text-[#65676B]">
                  {fmtDigits(studentSelfService.feeSummary.receiptCount, language)}{' '}
                  {tx(
                    language,
                    studentSelfService.feeSummary.receiptCount === 1 ? 'receipt' : 'receipts',
                    'রসিদ'
                  )}
                </span>
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-emerald-700 font-mono-num mt-3">
                ৳{fmtDigits(studentSelfService.feeSummary.totalPaid.toLocaleString(), language)}
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5">
                {tx(language, 'Paid Fees', 'পরিশোধিত ফি')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenSubPage('fees')}
              className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 text-left hover:bg-[#FAFBFD] transition-colors"
            >
              <div className="flex items-center justify-between">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    studentSelfService.feeSummary.totalDue > 0
                      ? 'bg-rose-50 text-[#E41E3F]'
                      : 'bg-emerald-50 text-emerald-600'
                  }`}
                >
                  <AlertCircle className="w-5 h-5" />
                </span>
                <span className="text-xs text-[#65676B]">
                  {tx(language, 'of', 'মোট')} ৳
                  {fmtDigits(studentSelfService.feeSummary.totalPayable.toLocaleString(), language)}
                </span>
              </div>
              <p
                className={`text-2xl sm:text-3xl font-extrabold font-mono-num mt-3 ${
                  studentSelfService.feeSummary.totalDue > 0
                    ? 'text-[#E41E3F]'
                    : 'text-emerald-700'
                }`}
              >
                ৳{fmtDigits(studentSelfService.feeSummary.totalDue.toLocaleString(), language)}
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5">
                {tx(language, 'Remaining Due', 'অবশিষ্ট বকেয়া')}
              </p>
            </button>
          </div>
        )}

        {/* Official Published Examination Schedule & Routine (Directly Below Dashboard) */}
        <HomeExamScheduleSection onOpenExamSchedule={() => onOpenSubPage('exam_routine')} />
        <HomeExamRoutineSection
          onOpenRoutine={() => onOpenSubPage('exam_routine')}
          onOpenAdmitCard={() => onOpenSubPage('admit_card')}
        />

        {/* Dedicated "My Fees & Dues" Summary Card */}
        {studentSelfService && (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
                <Banknote className="w-4 h-4 text-emerald-600" />
                {tx(language, 'My Fees & Dues Summary', 'আমার ফি ও বকেয়া সারসংক্ষেপ')}
              </h3>
              <button
                type="button"
                onClick={() => onOpenSubPage('fees')}
                className="text-xs font-bold text-[#1877F2] hover:underline"
              >
                {tx(language, 'Receipts & Details', 'রসিদ ও বিস্তারিত')}
              </button>
            </div>
            <div className="divide-y divide-[#E4E6EB]">
              {studentSelfService.feeSummary.items.map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-[#050505]">{item.label}</p>
                    <p className="text-[#65676B]">{item.detail}</p>
                  </div>
                  <div className="text-right font-mono-num">
                    <p className="text-emerald-700 font-semibold">
                      {tx(language, 'Paid:', 'পরিশোধ:')} ৳
                      {fmtDigits(item.paid.toLocaleString(), language)}
                    </p>
                    <p
                      className={
                        item.due > 0
                          ? 'text-[#E41E3F] font-bold'
                          : 'text-emerald-700 font-semibold'
                      }
                    >
                      {tx(language, 'Due:', 'বকেয়া:')} ৳
                      {fmtDigits(item.due.toLocaleString(), language)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Official School Notices Feed */}
        {renderNoticesFeed()}
      </div>
    );
  }

  // ============================================================================
  // HEADTEACHER / ADMIN / TEACHER / STAFF / ACCOUNTANT DASHBOARD
  // ============================================================================
  const teacherCount = staff.filter(
    (s) => s.roleType === 'teacher' || s.roleType === 'headteacher'
  ).length;
  const presentTodayCount = attendance.filter(
    (a) => a.date === today && (a.status === 'present' || a.status === 'late')
  ).length;
  const pendingAdmissions = admissions.filter((a) => a.status === 'pending').length;
  const pendingLeaves = leaves.filter((l) => l.status === 'pending').length;
  const pendingExamSchedules = examSchedules.filter(
    (s) =>
      (effectiveRole === 'headteacher' && s.status === 'pending_headteacher') ||
      (effectiveRole === 'admin' && s.status === 'pending_admin')
  ).length;
  const pendingExamRoutines =
    effectiveRole === 'headteacher'
      ? examRoutineSheets.filter((s) => s.status === 'pending_headteacher').length
      : 0;
  const totalPending =
    pendingAdmissions + pendingLeaves + pendingExamSchedules + pendingExamRoutines;

  const quickActions: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    iconBg: string;
    onClick: () => void;
    visible: boolean;
  }> = [
    {
      id: 'attendance',
      label: t.takeAttendance,
      icon: <CalendarCheck className="w-4 h-4 text-[#1877F2]" />,
      iconBg: 'bg-[#E7F3FF]',
      onClick: () => onNavigateTab('attendance'),
      visible: true,
    },
    {
      id: 'notice',
      label: t.postNotice,
      icon: <Megaphone className="w-4 h-4 text-amber-600" />,
      iconBg: 'bg-amber-50',
      onClick: () => onOpenSubPage('notices'),
      visible: ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(effectiveRole),
    },
    {
      id: 'fee',
      label: t.collectFee,
      icon: <Banknote className="w-4 h-4 text-emerald-600" />,
      iconBg: 'bg-emerald-50',
      onClick: () => onOpenSubPage('fees'),
      visible: effectiveRole === 'headteacher',
    },
    {
      id: 'admit',
      label: t.admitCard,
      icon: <FileBadge className="w-4 h-4 text-indigo-600" />,
      iconBg: 'bg-indigo-50',
      onClick: () => onOpenSubPage('admit_card'),
      visible: true,
    },
    {
      id: 'exam_schedule',
      label: tx(language, 'Exam Schedule', 'পরীক্ষার সময়সূচি'),
      icon: <CalendarDays className="w-4 h-4 text-violet-600" />,
      iconBg: 'bg-violet-50',
      onClick: () => onOpenSubPage('exam_routine'),
      visible: ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(effectiveRole),
    },
    {
      id: 'admission',
      label: tx(language, 'Admission', 'ভর্তি'),
      icon: <UserPlus className="w-4 h-4 text-rose-600" />,
      iconBg: 'bg-rose-50',
      onClick: () => onOpenSubPage('admission'),
      visible: ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(effectiveRole),
    },
    {
      id: 'qr',
      label: tx(language, 'QR Scanner', 'QR স্ক্যানার'),
      icon: <QrCode className="w-4 h-4 text-sky-600" />,
      iconBg: 'bg-sky-50',
      onClick: () => onNavigateTab('qr_scanner'),
      visible: true,
    },
  ].filter((a) => a.visible);

  return (
    <div className="space-y-4 w-full max-w-full overflow-x-hidden">
      {/* Responsive Quick Actions Grid (100% mobile-fit, zero horizontal cutoff) */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {quickActions.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={action.onClick}
              className="w-full min-w-0 min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] active:scale-[0.98] transition-all flex items-center gap-2 text-left"
            >
              <span
                className={`w-7 h-7 rounded-full ${action.iconBg} flex items-center justify-center shrink-0`}
              >
                {action.icon}
              </span>
              <span className="text-xs sm:text-sm font-semibold text-[#050505] leading-tight truncate">
                {action.label}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Clean 2x2 KPI Summary Grid */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onOpenSubPage('students')}
          className="min-w-0 bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 sm:p-4 text-left hover:bg-[#FAFBFD] transition-colors"
        >
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </span>
            <span className="text-[11px] sm:text-xs text-[#65676B] truncate">
              {tx(language, 'Session', 'শিক্ষাবর্ষ')}{' '}
              {fmtDigits(settings.academicSession, language)}
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#050505] font-mono-num mt-3">
            {fmtDigits(students.length, language)}
          </p>
          <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5 truncate">
            {t.totalStudents}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(effectiveRole) &&
              onOpenSubPage('staff')
          }
          className="min-w-0 bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 sm:p-4 text-left hover:bg-[#FAFBFD] transition-colors"
        >
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
            <span className="text-[11px] sm:text-xs text-[#65676B] truncate">
              {fmtDigits(staff.length, language)} {tx(language, 'total staff', 'মোট সদস্য')}
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#050505] font-mono-num mt-3">
            {fmtDigits(teacherCount, language)}
          </p>
          <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5 truncate">
            {t.totalTeachers}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('attendance')}
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 text-left hover:bg-[#FAFBFD] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
              <CalendarCheck className="w-5 h-5" />
            </span>
            <span className="text-xs text-[#65676B]">{fmtDigits(today, language)}</span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#050505] font-mono-num mt-3">
            {fmtDigits(presentTodayCount, language)}
          </p>
          <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5">
            {t.presentToday}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            pendingExamSchedules > 0 || pendingExamRoutines > 0
              ? onNavigateTab('notifications')
              : pendingAdmissions > 0
                ? onOpenSubPage('admission')
                : onOpenSubPage('leaves')
          }
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 text-left hover:bg-[#FAFBFD] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </span>
            <span className="text-xs text-[#65676B]">
              {fmtDigits(pendingAdmissions, language)} {tx(language, 'adm', 'ভর্তি')} ·{' '}
              {fmtDigits(pendingLeaves, language)} {tx(language, 'leave', 'ছুটি')}
              {pendingExamSchedules + pendingExamRoutines > 0
                ? ` · ${fmtDigits(pendingExamSchedules + pendingExamRoutines, language)} ${tx(language, 'exam', 'পরীক্ষা')}`
                : ''}
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#050505] font-mono-num mt-3">
            {fmtDigits(totalPending, language)}
          </p>
          <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5">
            {t.pendingApprovals}
          </p>
        </button>
      </div>

      {/* Official Published Examination Schedule & Routine (Directly Below Dashboard) */}
      <HomeExamScheduleSection onOpenExamSchedule={() => onOpenSubPage('exam_routine')} />
      <HomeExamRoutineSection
        onOpenRoutine={() => onOpenSubPage('exam_routine')}
        onOpenAdmitCard={() => onOpenSubPage('admit_card')}
      />

      {/* Recent School Notices & Activity Feed */}
      {renderNoticesFeed()}
    </div>
  );
};
