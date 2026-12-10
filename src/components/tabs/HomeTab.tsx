import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  CalendarCheck,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  GraduationCap,
  Megaphone,
  Paperclip,
  Pin,
  RefreshCw,
  Tag,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { getPublishedSheetSortKey } from '../../lib/examRoutineUtils';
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
import { PublishedExamRoutinePostCard } from '../HomeExamRoutineSection';
import { NoticePostLikeBar } from '../NoticePostLikeBar';
import type { MasterExamRoutineRecord, NoticeRecord, SubPageId, TabId } from '../../types';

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
    isRefreshingAppData,
    refreshAppData,
  } = useSchool();

  const t = getUiText(language);
  const today = getTodayISO();

  // Facebook-style Pull-to-Refresh touch gesture state (activates strictly at top on >15px downward drag, never calls preventDefault)
  const [pullDistance, setPullDistance] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const pullActiveRef = useRef(false);
  const PULL_ACTIVATE_THRESHOLD_PX = 15;
  const PULL_TRIGGER_PX = 52;

  const isAtPageTop = () => {
    const winY = typeof window !== 'undefined' ? window.scrollY || window.pageYOffset || 0 : 0;
    const docY =
      typeof document !== 'undefined'
        ? Math.max(document.documentElement.scrollTop || 0, document.body.scrollTop || 0)
        : 0;
    if (winY > 0 || docY > 0) return false;
    let node: HTMLElement | null = containerRef.current;
    while (node) {
      if (node.scrollTop > 0) return false;
      node = node.parentElement;
    }
    return true;
  };

  const resetPullTracking = () => {
    touchStartYRef.current = null;
    touchStartXRef.current = null;
    pullActiveRef.current = false;
  };

  const isInteractiveOrModalTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(
      target.closest(
        '[role="dialog"], [aria-modal="true"], input, textarea, select, canvas, [contenteditable="true"]'
      )
    );
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isRefreshingAppData || e.touches.length !== 1 || isInteractiveOrModalTarget(e.target)) {
      resetPullTracking();
      return;
    }
    if (!isAtPageTop()) {
      resetPullTracking();
      return;
    }
    touchStartYRef.current = e.touches[0].clientY;
    touchStartXRef.current = e.touches[0].clientX;
    pullActiveRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      isRefreshingAppData ||
      touchStartYRef.current === null ||
      touchStartXRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }
    const currentY = e.touches[0].clientY;
    const currentX = e.touches[0].clientX;
    const dy = currentY - touchStartYRef.current;
    const dx = Math.abs(currentX - touchStartXRef.current);

    // Upward swipe or scrolled away from top: immediately disengage so vertical scrolling is completely unobstructed
    if (dy <= 0 || !isAtPageTop()) {
      resetPullTracking();
      if (pullDistance !== 0) setPullDistance(0);
      return;
    }

    // Only activate pull-to-refresh after a clear downward drag (> 15px) strictly at the top
    if (dy <= PULL_ACTIVATE_THRESHOLD_PX || (!pullActiveRef.current && dx > dy)) {
      return;
    }

    pullActiveRef.current = true;
    const damped = Math.min(84, Math.round((dy - PULL_ACTIVATE_THRESHOLD_PX) * 0.48));
    setPullDistance(damped);
  };

  const handleTouchEnd = () => {
    const shouldRefresh = pullActiveRef.current && pullDistance >= PULL_TRIGGER_PX && !isRefreshingAppData;
    resetPullTracking();
    setPullDistance(0);
    if (shouldRefresh) {
      void refreshAppData();
    }
  };

  const renderPullRefreshIndicator = () => {
    const isVisible = isRefreshingAppData || pullDistance > 8;
    const readyToRelease = pullDistance >= PULL_TRIGGER_PX;
    const containerHeightClass = isRefreshingAppData
      ? 'h-12 opacity-100 mb-1'
      : pullDistance >= 60
        ? 'h-14 opacity-100 mb-1'
        : pullDistance >= 36
          ? 'h-11 opacity-100 mb-0.5'
          : pullDistance > 8
            ? 'h-8 opacity-80'
            : 'h-0 opacity-0';
    const dragRotateClass = isRefreshingAppData
      ? 'animate-spin'
      : pullDistance >= 52
        ? 'rotate-180'
        : pullDistance >= 30
          ? 'rotate-90'
          : 'rotate-45';

    return (
      <div
        aria-live="polite"
        className={`flex items-center justify-center overflow-hidden transition-all duration-200 ${containerHeightClass}`}
      >
        {isVisible && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.12)] border border-[#E4E6EB]">
            <RefreshCw
              className={`w-4 h-4 text-[#1877F2] transition-transform duration-150 ${dragRotateClass}`}
            />
            <span className="text-xs font-semibold text-[#65676B]">
              {isRefreshingAppData
                ? tx(language, 'Updating...', 'আপডেট হচ্ছে...')
                : readyToRelease
                  ? tx(language, 'Release to refresh', 'রিফ্রেশ করতে ছেড়ে দিন')
                  : tx(language, 'Pull to refresh', 'রিফ্রেশ করতে নিচে টানুন')}
            </span>
          </div>
        )}
      </div>
    );
  };

  const toSortableIso = (ts: unknown): string => {
    if (!ts) return '';
    if (typeof ts === 'string') {
      const parsed = Date.parse(ts);
      return Number.isNaN(parsed) ? ts : new Date(parsed).toISOString();
    }
    if (typeof ts === 'object') {
      const anyTs = ts as { toDate?: () => Date; seconds?: number };
      if (typeof anyTs.toDate === 'function') {
        try {
          return anyTs.toDate().toISOString();
        } catch {
          return '';
        }
      }
      if (typeof anyTs.seconds === 'number') {
        return new Date(anyTs.seconds * 1000).toISOString();
      }
    }
    return '';
  };

  type NoticeBoardFeedItem =
    | { kind: 'notice'; id: string; sortIso: string; notice: NoticeRecord }
    | { kind: 'exam_routine'; id: string; sortIso: string; sheet: MasterExamRoutineRecord };

  // Unified chronological Notice Board feed (Notices + Announcements + Published Exam Routines)
  // Sorted strictly newest-first by latest updatedAt / publishedAt timestamp descending
  const noticeBoardFeed = useMemo<NoticeBoardFeedItem[]>(() => {
    const items: NoticeBoardFeedItem[] = [];

    for (const notice of notices) {
      if (notice.status !== 'published') continue;
      const updatedIso = toSortableIso(notice.updatedAt);
      const createdIso = toSortableIso(notice.createdAt);
      const sortIso = updatedIso > createdIso ? updatedIso : createdIso;
      items.push({
        kind: 'notice',
        id: `notice:${notice.id}`,
        sortIso,
        notice,
      });
    }

    for (const sheet of examRoutineSheets) {
      if (sheet.status !== 'published' || !Array.isArray(sheet.rows) || sheet.rows.length === 0) {
        continue;
      }
      items.push({
        kind: 'exam_routine',
        id: `exam_routine:${sheet.id}`,
        sortIso: getPublishedSheetSortKey(sheet),
        sheet,
      });
    }

    return items.sort((a, b) => b.sortIso.localeCompare(a.sortIso));
  }, [examRoutineSheets, notices]);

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
  // SHARED FACEBOOK-STYLE NOTICE BOARD FEED (Notices + Published Exam Routines)
  // ============================================================================
  const renderNoticeBoardFeed = () => (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1 pt-1">
        <h2 className="text-base font-extrabold text-[#050505] inline-flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-[#1877F2]" />
          <span>{tx(language, 'Notice Board', 'নোটিশ বোর্ড')}</span>
        </h2>
        <button
          type="button"
          onClick={() => onOpenSubPage('notices')}
          className="text-xs sm:text-sm font-semibold text-[#1877F2] hover:underline"
        >
          {tx(language, 'See all', 'সব দেখুন')}
        </button>
      </div>

      {noticeBoardFeed.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center">
          <p className="text-sm font-semibold text-[#050505]">
            {tx(language, 'No posts on the Notice Board yet', 'নোটিশ বোর্ডে এখনো কোনো পোস্ট নেই')}
          </p>
          <p className="text-xs text-[#65676B] mt-1">
            {tx(
              language,
              'Published notices, announcements, and exam routines will automatically appear here newest-first.',
              'প্রকাশিত নোটিশ, ঘোষণা এবং পরীক্ষার রুটিন স্বয়ংক্রিয়ভাবে সবার উপরে এখানে দেখা যাবে।'
            )}
          </p>
        </div>
      ) : (
        noticeBoardFeed.slice(0, 15).map((item) => {
          if (item.kind === 'exam_routine') {
            return <PublishedExamRoutinePostCard key={item.id} sheet={item.sheet} />;
          }

          const { notice } = item;
          return (
            <article
              key={item.id}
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
                  <p className="text-[11px] font-medium text-[#475569] leading-snug mt-0.5">
                    {getOfficialPrintableMeta(settings).locationLine}
                  </p>
                  <p className="text-[11px] font-medium text-[#65676B] font-mono-num leading-snug">
                    {getOfficialPrintableMeta(settings).codesLine}
                  </p>
                  <div className="flex items-center gap-1.5 text-xs text-[#65676B] flex-wrap mt-0.5">
                    <span>{notice.authorName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{getRoleLabel(notice.authorRole as any, language)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTimestamp(notice.updatedAt || notice.createdAt, language)}</span>
                  </div>
                </div>
              </div>

              {/* Post Body */}
              <div className="px-4 py-2 space-y-2">
                <h3 className="text-base font-bold text-[#050505] leading-snug">{notice.title}</h3>
                <p className="text-sm text-[#050505]/90 leading-relaxed whitespace-pre-line">
                  {notice.body}
                </p>

                <div className="pt-1 pb-1 flex items-center gap-2 text-xs text-[#65676B] flex-wrap">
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

              {/* Facebook-Style Like Bar */}
              <NoticePostLikeBar
                postType="notice"
                postId={notice.id}
                likedBy={notice.likedBy}
                likesCount={notice.likesCount}
              />
            </article>
          );
        })
      )}
    </section>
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

    return (
      <div
        ref={containerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className="w-full max-w-full"
      >
        {renderPullRefreshIndicator()}
        <div className="space-y-4">
        {/* Personal Student Profile & ID Card (Summary Section Always First) */}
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

            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 text-left">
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
            </div>

            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 text-left">
              <div className="flex items-center justify-between">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    studentSelfService.feeSummary.remainingYearlyBalance > 0
                      ? 'bg-rose-50 text-[#E41E3F]'
                      : 'bg-emerald-50 text-emerald-600'
                  }`}
                >
                  <AlertCircle className="w-5 h-5" />
                </span>
                <span className="text-xs text-[#65676B] font-mono-num">
                  {tx(language, 'of', 'মোট')} ৳
                  {fmtDigits(studentSelfService.feeSummary.yearlyTotal.toLocaleString(), language)}
                </span>
              </div>
              <p
                className={`text-2xl sm:text-3xl font-extrabold font-mono-num mt-3 ${
                  studentSelfService.feeSummary.remainingYearlyBalance > 0
                    ? 'text-[#E41E3F]'
                    : 'text-emerald-700'
                }`}
              >
                ৳{fmtDigits(studentSelfService.feeSummary.remainingYearlyBalance.toLocaleString(), language)}
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[#65676B] mt-0.5">
                {tx(language, 'Annual Due (বকেয়া)', 'বার্ষিক বকেয়া')}
              </p>
            </div>
          </div>
        )}

        {/* Live Annual Fee Summary Card (Auto-recalculated from Base Monthly Fee - Approved Monthly Discount) */}
        {studentSelfService && (
          <div className="rounded-2xl bg-gradient-to-br from-[#1877F2] via-[#1565C0] to-[#0D47A1] text-white p-4 sm:p-5 shadow-sm space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-white/85 text-[11px] font-bold uppercase tracking-wide">
                  <Wallet className="w-3.5 h-3.5" />
                  <span>
                    {tx(
                      language,
                      `Annual Fee Summary (${studentSelfService.feeSummary.educationYear})`,
                      `বার্ষিক ফি সারসংক্ষেপ (${fmtDigits(studentSelfService.feeSummary.educationYear, 'bn')})`
                    )}
                  </span>
                </div>
                <p className="text-[11.5px] text-white/85 mt-1 font-mono-num">
                  {studentSelfService.feeSummary.monthlyDiscountAmount > 0
                    ? tx(
                        language,
                        `Net Monthly: ৳${studentSelfService.feeSummary.applicableMonthlyFee.toLocaleString()}/mo (Base ৳${studentSelfService.feeSummary.classDefaultMonthlyFee.toLocaleString()} − ৳${studentSelfService.feeSummary.monthlyDiscountAmount.toLocaleString()} discount)`,
                        `নিট মাসিক: ৳${fmtDigits(studentSelfService.feeSummary.applicableMonthlyFee.toLocaleString(), 'bn')}/মাস (মূল ৳${fmtDigits(studentSelfService.feeSummary.classDefaultMonthlyFee.toLocaleString(), 'bn')} − ৳${fmtDigits(studentSelfService.feeSummary.monthlyDiscountAmount.toLocaleString(), 'bn')} ছাড়)`
                      )
                    : tx(
                        language,
                        `Monthly Tuition: ৳${studentSelfService.feeSummary.applicableMonthlyFee.toLocaleString()}/mo × 12 months`,
                        `মাসিক বেতন: ৳${fmtDigits(studentSelfService.feeSummary.applicableMonthlyFee.toLocaleString(), 'bn')}/মাস × ১২ মাস`
                      )}
                </p>
              </div>
            </div>

            {studentSelfService.feeSummary.monthlyDiscountAmount > 0 && (
              <div className="rounded-xl bg-white/15 border border-white/20 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#FFE082]">
                  <Tag className="w-3.5 h-3.5 shrink-0" />
                  {studentSelfService.feeSummary.monthlyDiscountType === 'percent'
                    ? tx(
                        language,
                        `Headteacher Monthly Discount: ${studentSelfService.feeSummary.monthlyDiscountValue}% (−৳${studentSelfService.feeSummary.monthlyDiscountAmount.toLocaleString()}/mo)`,
                        `প্রধান শিক্ষক অনুমোদিত ডিসকাউন্ট: ${fmtDigits(studentSelfService.feeSummary.monthlyDiscountValue, 'bn')}% (−৳${fmtDigits(studentSelfService.feeSummary.monthlyDiscountAmount.toLocaleString(), 'bn')}/মাস)`
                      )
                    : tx(
                        language,
                        `Headteacher Monthly Discount: −৳${studentSelfService.feeSummary.monthlyDiscountAmount.toLocaleString()}/mo (Saves ৳${studentSelfService.feeSummary.annualDiscountTotal.toLocaleString()}/yr)`,
                        `প্রধান শিক্ষক অনুমোদিত ডিসকাউন্ট: −৳${fmtDigits(studentSelfService.feeSummary.monthlyDiscountAmount.toLocaleString(), 'bn')}/মাস (বার্ষিক সাশ্রয় ৳${fmtDigits(studentSelfService.feeSummary.annualDiscountTotal.toLocaleString(), 'bn')})`
                      )}
                </span>
                {studentSelfService.feeSummary.monthlyDiscountNote && (
                  <span className="text-[11px] text-white/90">
                    {studentSelfService.feeSummary.monthlyDiscountNote}
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-white/15 backdrop-blur-sm p-2.5 sm:p-3">
                <p className="text-[10.5px] font-semibold text-white/80">
                  {tx(language, 'Total Payable (Annual)', 'মোট প্রদেয় (বার্ষিক)')}
                </p>
                <p className="text-base sm:text-xl font-extrabold font-mono-num text-white mt-0.5">
                  ৳{fmtDigits(studentSelfService.feeSummary.yearlyTotal.toLocaleString(), language)}
                </p>
              </div>
              <div className="rounded-xl bg-white/15 backdrop-blur-sm p-2.5 sm:p-3">
                <p className="text-[10.5px] font-semibold text-white/80">
                  {tx(language, 'Total Paid', 'মোট পরিশোধিত')}
                </p>
                <p className="text-base sm:text-xl font-extrabold font-mono-num text-[#B9F6CA] mt-0.5">
                  ৳{fmtDigits(studentSelfService.feeSummary.totalPaid.toLocaleString(), language)}
                </p>
              </div>
              <div className="rounded-xl bg-white/15 backdrop-blur-sm p-2.5 sm:p-3">
                <p className="text-[10.5px] font-semibold text-white/80">
                  {tx(language, 'Total Due (বকেয়া)', 'মোট বকেয়া')}
                </p>
                <p className="text-base sm:text-xl font-extrabold font-mono-num text-[#FFE082] mt-0.5">
                  ৳{fmtDigits(studentSelfService.feeSummary.remainingYearlyBalance.toLocaleString(), language)}
                </p>
              </div>
            </div>

            {/* Automatic Monthly Accrued Balance Status (Due / Paid Clear / Advance) */}
            <div
              className={`rounded-xl px-3 py-2.5 border flex flex-wrap items-center justify-between gap-2 ${
                studentSelfService.feeSummary.balanceStatus === 'due'
                  ? 'bg-rose-500/25 border-rose-300/50'
                  : studentSelfService.feeSummary.balanceStatus === 'advance'
                    ? 'bg-sky-400/25 border-sky-200/50'
                    : 'bg-emerald-500/25 border-emerald-300/50'
              }`}
            >
              <div className="text-[11.5px] text-white/95">
                <span className="font-bold">
                  {tx(
                    language,
                    `Accrued Payable (${fmtDigits(studentSelfService.feeSummary.elapsedMonths, language)} mo):`,
                    `চলতি মাস পর্যন্ত প্রদেয় (${fmtDigits(studentSelfService.feeSummary.elapsedMonths, 'bn')} মাস):`
                  )}
                </span>{' '}
                <span className="font-extrabold font-mono-num">
                  ৳{fmtDigits(Math.round(studentSelfService.feeSummary.accruedPayable).toLocaleString(), language)}
                </span>
                {studentSelfService.feeSummary.balanceStatus === 'advance' && (
                  <span className="block text-[10.5px] text-sky-100 mt-0.5">
                    {tx(
                      language,
                      'Advance automatically carries forward to cover upcoming months.',
                      'অগ্রিম জমা টাকা পরবর্তী মাসগুলোর ফি হিসেবে স্বয়ংক্রিয়ভাবে সমন্বয় হবে।'
                    )}
                  </span>
                )}
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-extrabold shadow-sm ${
                  studentSelfService.feeSummary.balanceStatus === 'due'
                    ? 'bg-rose-600 text-white'
                    : studentSelfService.feeSummary.balanceStatus === 'advance'
                      ? 'bg-sky-500 text-white'
                      : 'bg-emerald-500 text-white'
                }`}
              >
                {studentSelfService.feeSummary.balanceStatus === 'due'
                  ? `${tx(language, 'Due', 'বকেয়া')}: ৳${fmtDigits(
                      Math.round(studentSelfService.feeSummary.accruedDueAmount).toLocaleString(),
                      language
                    )}`
                  : studentSelfService.feeSummary.balanceStatus === 'advance'
                    ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                        Math.round(studentSelfService.feeSummary.advanceAmount).toLocaleString(),
                        language
                      )}`
                    : tx(language, 'Paid (Clear)', 'পরিশোধিত (ক্লিয়ার)')}
              </span>
            </div>
          </div>
        )}

        {/* Dedicated "My Fee" Quick Breakdown Card */}
        {studentSelfService && (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
                <Banknote className="w-4 h-4 text-emerald-600" />
                {tx(language, 'My Fee Breakdown', 'আমার ফি বিবরণী')}
              </h3>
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

        {/* Notice Board Feed (Directly Below Summary Section) */}
        {renderNoticeBoardFeed()}

        {/* Official Published Examination Schedule */}
        <HomeExamScheduleSection onOpenExamSchedule={() => onOpenSubPage('exam_routine')} />
        </div>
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

  return (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className="w-full max-w-full"
    >
      {renderPullRefreshIndicator()}
      <div className="space-y-4">
      {/* Clean 2x2 KPI Summary Grid (Always First on Home Dashboard) */}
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

      {/* Notice Board Feed (Directly Below Summary Section) */}
      {renderNoticeBoardFeed()}

      {/* Official Published Examination Schedule */}
      <HomeExamScheduleSection onOpenExamSchedule={() => onOpenSubPage('exam_routine')} />
      </div>
    </div>
  );
};
