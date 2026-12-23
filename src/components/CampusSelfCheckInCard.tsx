import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Loader2,
  LogOut,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  formatLiveGpsActiveBn,
  formatLiveGpsActiveEn,
  normalizeCampusRadiusMeters,
  snapshotToLiveGeofenceResult,
  verifyLiveCampusGeofence,
} from '../lib/geofence';
import { useLiveCampusGps } from '../lib/useLiveCampusGps';
import { getSchoolHolidayInfoForDate } from '../lib/governmentHolidays';
import { fmtDigits, localizeClassName, localizeRole, localizeStatus, tx } from '../lib/i18n';
import { findLinkedStaffForUser } from '../lib/performance';
import { getLocalProfileMediaSync } from '../lib/markSystemStorage';
import {
  evaluateAttendanceCutoffState,
  formatMinutesTo12h,
  formatTime12h,
  getAvatarUrl,
  getCurrentHHMM,
  getTodayISO,
  parseTimeToMinutes,
} from '../lib/utils';
import { AttendanceSuccessModal } from './AttendanceSuccessModal';

interface SelfCheckFeedback {
  outcome: 'success' | 'error';
  headlineEn: string;
  headlineBn: string;
  detailEn: string;
  detailBn: string;
  campusBadgeEn?: string;
  campusBadgeBn?: string;
  entityId?: string;
  photoUrl?: string;
  isStudentTarget?: boolean;
  personName?: string;
  subLabel?: string;
  rollOrId?: string;
  attendanceStatus?: 'present' | 'late' | 'checked_out';
  statusLabelEn?: string;
  statusLabelBn?: string;
  timeDisplay?: string;
}

export const CampusSelfCheckInCard: React.FC = () => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    language,
    settings,
    linkedStudent,
    staff,
    attendance,
    markStudentAttendance,
    markStaffCheckIn,
    markStaffCheckOut,
    pushToast,
  } = useSchool();

  const [checkingGps, setCheckingGps] = useState(false);
  const [feedback, setFeedback] = useState<SelfCheckFeedback | null>(null);
  const [showOverlay, setShowOverlay] = useState(false);
  const [liveHHMM, setLiveHHMM] = useState<string>(() => getCurrentHHMM());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveHHMM(getCurrentHHMM());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const isStudent = effectiveRole === 'student';
  const today = getTodayISO();
  const geofenceRadius = normalizeCampusRadiusMeters(settings.geofenceRadiusMeters);
  const todayHolidayInfo = useMemo(
    () => getSchoolHolidayInfoForDate(today, settings),
    [today, settings]
  );
  const cutoffState = useMemo(
    () => evaluateAttendanceCutoffState(settings, liveHHMM),
    [settings, liveHHMM]
  );
  const isTimeUpNow = cutoffState.isPastCutoff && !todayHolidayInfo.isHoliday;
  const canUseCard = Boolean(authUser && (!isStudent || linkedStudent));

  const { snapshot: liveGps, retryWatch: retryLiveGps } = useLiveCampusGps({
    enabled: canUseCard,
    schoolLat: settings.schoolLat,
    schoolLng: settings.schoolLng,
    allowedRadiusMeters: geofenceRadius,
  });

  const matchedStaff = useMemo(() => {
    if (isStudent || !authUser) return null;
    if (currentProfile) {
      return findLinkedStaffForUser(currentProfile, staff);
    }
    return staff.find((m) => m.id === authUser.uid) || null;
  }, [authUser, currentProfile, isStudent, staff]);

  const selfTargetId = isStudent
    ? linkedStudent?.id || ''
    : matchedStaff?.id || authUser?.uid || '';

  const todayRecord = useMemo(() => {
    if (!selfTargetId) return null;
    return (
      attendance.find((a) => {
        if (a.date !== today) return false;
        if (isStudent) {
          return a.targetType === 'student' && a.targetId === selfTargetId;
        }
        return (
          a.targetType === 'staff' &&
          (a.targetId === selfTargetId || (authUser && a.targetId === authUser.uid))
        );
      }) || null
    );
  }, [attendance, authUser, isStudent, selfTargetId, today]);

  const alreadyCheckedIn = Boolean(
    todayRecord && (todayRecord.status === 'present' || todayRecord.status === 'late')
  );
  const alreadyCheckedOut = Boolean(todayRecord?.outTime);

  const presentFeedback = (next: SelfCheckFeedback) => {
    setFeedback(next);
    setShowOverlay(true);
  };

  const handleSelfCheckIn = async () => {
    if (!authUser || checkingGps) return;

    const nowHHMM = getCurrentHHMM();
    const nowDisplayEn = formatTime12h(nowHHMM, 'en');
    const nowDisplayBn = formatTime12h(nowHHMM, 'bn');
    const nowDisplay = language === 'bn' ? nowDisplayBn : nowDisplayEn;
    const liveEval = evaluateAttendanceCutoffState(settings, nowHHMM);
    const liveHoliday = getSchoolHolidayInfoForDate(today, settings);

    if (liveHoliday.isHoliday) {
      const holEn = 'Today is a Scheduled Government / School Holiday.';
      const holBn = 'আজ নির্ধারিত সরকারি / বিদ্যালয় ছুটি।';
      presentFeedback({
        outcome: 'error',
        headlineEn: holEn,
        headlineBn: holBn,
        detailEn: `${liveHoliday.holidayTitle || 'School Holiday'} (${today}) — Daily attendance is closed on holidays.`,
        detailBn: `${liveHoliday.holidayTitleBn || liveHoliday.holidayTitle || 'বিদ্যালয় ছুটি'} (${fmtDigits(today, 'bn')}) — ছুটির দিনে দৈনিক হাজিরা বন্ধ থাকে।`,
        timeDisplay: nowDisplay,
      });
      pushToast('error', tx(language, holEn, holBn));
      return;
    }

    if (liveEval.isPastCutoff) {
      const cutoffEn = formatMinutesTo12h(liveEval.cutoffMin, 'en');
      const cutoffBn = formatMinutesTo12h(liveEval.cutoffMin, 'bn');
      presentFeedback({
        outcome: 'error',
        headlineEn: `Cutoff Time Passed (${cutoffEn})`,
        headlineBn: `হাজিরার শেষ সময় অতিক্রান্ত (${cutoffBn})`,
        detailEn: `Daily self check-in closed at ${cutoffEn}. Please contact the Headteacher or Admin for Bypass Present.`,
        detailBn: `${cutoffBn}-এর পর দৈনিক হাজিরা বন্ধ হয়ে গেছে। বিশেষ উপস্থিতির জন্য প্রধান শিক্ষক বা অ্যাডমিনের সাথে যোগাযোগ করুন।`,
        timeDisplay: nowDisplay,
      });
      pushToast(
        'error',
        tx(
          language,
          `Cutoff Time Passed: Daily attendance closed at ${cutoffEn}.`,
          `হাজিরার শেষ সময় অতিক্রান্ত: ${cutoffBn}-এর পর হাজিরা বন্ধ হয়ে গেছে।`
        )
      );
      return;
    }

    if (alreadyCheckedIn && todayRecord) {
      const recordedEn = todayRecord.inTime ? formatTime12h(todayRecord.inTime, 'en') : nowDisplayEn;
      const recordedBn = todayRecord.inTime ? formatTime12h(todayRecord.inTime, 'bn') : nowDisplayBn;
      presentFeedback({
        outcome: 'error',
        headlineEn: 'Attendance Already Recorded Today',
        headlineBn: 'আজকের হাজিরা ইতিমধ্যে সংরক্ষিত হয়েছে',
        detailEn: `Your attendance was already recorded at ${recordedEn} (${localizeStatus(todayRecord.status, 'en')}).`,
        detailBn: `আপনার আজকের হাজিরা ইতিমধ্যে ${recordedBn} সময়ে সংরক্ষিত হয়েছে (${localizeStatus(todayRecord.status, 'bn')})।`,
        timeDisplay: language === 'bn' ? recordedBn : recordedEn,
      });
      return;
    }

    if (isStudent && !linkedStudent) {
      presentFeedback({
        outcome: 'error',
        headlineEn: 'Student Profile Not Linked',
        headlineBn: 'শিক্ষার্থী প্রোফাইল যুক্ত নেই',
        detailEn: 'No active student profile is linked to this account yet.',
        detailBn: 'এই অ্যাকাউন্টের সাথে এখনো কোনো সক্রিয় শিক্ষার্থী প্রোফাইল যুক্ত নেই।',
        timeDisplay: nowDisplay,
      });
      return;
    }

    setCheckingGps(true);
    try {
      const freshLiveGeo = snapshotToLiveGeofenceResult(liveGps);
      const geo =
        freshLiveGeo ??
        (await verifyLiveCampusGeofence(
          settings.schoolLat,
          settings.schoolLng,
          geofenceRadius
        ));

      if (!geo.ok) {
        retryLiveGps();
        presentFeedback({
          outcome: 'error',
          headlineEn: geo.headlineEn,
          headlineBn: geo.headlineBn,
          detailEn: geo.detailEn,
          detailBn: geo.detailBn,
          timeDisplay: nowDisplay,
        });
        pushToast('error', language === 'bn' ? geo.detailBn : geo.detailEn);
        return;
      }

      const nowMin = parseTimeToMinutes(nowHHMM) ?? liveEval.nowMin;
      const markStatus: 'present' | 'late' = nowMin > liveEval.lateMin ? 'late' : 'present';
      const statusWordEn = markStatus === 'late' ? 'Late' : 'Present';
      const statusWordBn = markStatus === 'late' ? 'বিলম্ব (উপস্থিত)' : 'উপস্থিত';

      if (isStudent && linkedStudent) {
        await markStudentAttendance(linkedStudent, today, markStatus, {
          lat: geo.lat,
          lng: geo.lng,
          distanceMeters: geo.distanceMeters,
          withinGeofence: true,
        });
        const displayName =
          language === 'bn'
            ? linkedStudent.fullNameBn || linkedStudent.fullName
            : linkedStudent.fullName;
        const classAndSection = `${localizeClassName(linkedStudent.className, language)} · ${tx(language, 'Section', 'শাখা')} ${linkedStudent.section || 'A'}`;
        const studentRoll = fmtDigits(linkedStudent.rollNumber, language);
        const studentPhoto = getAvatarUrl(linkedStudent, getLocalProfileMediaSync());
        presentFeedback({
          outcome: 'success',
          headlineEn: 'SUCCESSFUL',
          headlineBn: 'সফল হয়েছে',
          detailEn: `${linkedStudent.fullName} · Marked ${statusWordEn} at ${nowDisplayEn} · ${geo.badgeEn}.`,
          detailBn: `${displayName} · ${nowDisplayBn} সময়ে ${statusWordBn} হিসেবে সংরক্ষিত হয়েছে · ${geo.badgeBn}।`,
          campusBadgeEn: geo.badgeEn,
          campusBadgeBn: geo.badgeBn,
          entityId: linkedStudent.id,
          photoUrl: studentPhoto,
          isStudentTarget: true,
          personName: displayName,
          subLabel: classAndSection,
          rollOrId: studentRoll,
          attendanceStatus: markStatus,
          statusLabelEn: statusWordEn,
          statusLabelBn: statusWordBn,
          timeDisplay: nowDisplay,
        });
      } else {
        const staffId = matchedStaff?.id || authUser.uid;
        const staffNameEn = matchedStaff?.fullName || currentProfile?.fullName || authUser.displayName || 'Staff Member';
        const staffNameBn = matchedStaff?.fullNameBn || currentProfile?.fullNameBn || staffNameEn;
        const staffRole = matchedStaff?.roleType || effectiveRole;
        await markStaffCheckIn(
          staffId,
          staffNameEn,
          staffRole,
          geo.lat,
          geo.lng,
          geo.distanceMeters,
          true
        );
        const roleLabel = localizeRole(staffRole, language);
        const staffPhoto = getAvatarUrl(
          matchedStaff || {
            id: staffId,
            photoDataUrl: currentProfile?.photoDataUrl,
            avatarUrl: currentProfile?.avatarUrl,
          },
          getLocalProfileMediaSync()
        );
        presentFeedback({
          outcome: 'success',
          headlineEn: 'SUCCESSFUL',
          headlineBn: 'সফল হয়েছে',
          detailEn: `${staffNameEn} · Marked ${statusWordEn} at ${nowDisplayEn} · ${geo.badgeEn}.`,
          detailBn: `${staffNameBn} · ${nowDisplayBn} সময়ে ${statusWordBn} হিসেবে সংরক্ষিত হয়েছে · ${geo.badgeBn}।`,
          campusBadgeEn: geo.badgeEn,
          campusBadgeBn: geo.badgeBn,
          entityId: staffId,
          photoUrl: staffPhoto,
          isStudentTarget: false,
          personName: language === 'bn' ? staffNameBn : staffNameEn,
          subLabel: roleLabel,
          rollOrId: staffId,
          attendanceStatus: markStatus,
          statusLabelEn: statusWordEn,
          statusLabelBn: statusWordBn,
          timeDisplay: nowDisplay,
        });
      }
    } catch (err) {
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : tx(
              language,
              'Could not save attendance. Please check your location and connection, then try again.',
              'হাজিরা সংরক্ষণ করা যায়নি। অনুগ্রহ করে লোকেশন ও ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।'
            );
      presentFeedback({
        outcome: 'error',
        headlineEn: 'Attendance Blocked',
        headlineBn: 'হাজিরা সংরক্ষণ ব্যর্থ হয়েছে',
        detailEn: errMsg,
        detailBn: errMsg,
        timeDisplay: nowDisplay,
      });
      pushToast('error', errMsg);
    } finally {
      setCheckingGps(false);
    }
  };

  const handleSelfCheckOut = async () => {
    if (isStudent || !todayRecord || alreadyCheckedOut || checkingGps) return;
    const nowHHMM = getCurrentHHMM();
    const nowDisplay = formatTime12h(nowHHMM, language);
    setCheckingGps(true);
    try {
      const freshLiveGeo = snapshotToLiveGeofenceResult(liveGps);
      const geo =
        freshLiveGeo ??
        (await verifyLiveCampusGeofence(
          settings.schoolLat,
          settings.schoolLng,
          geofenceRadius
        ));
      if (!geo.ok) {
        retryLiveGps();
        presentFeedback({
          outcome: 'error',
          headlineEn: geo.headlineEn,
          headlineBn: geo.headlineBn,
          detailEn: geo.detailEn,
          detailBn: geo.detailBn,
          timeDisplay: nowDisplay,
        });
        pushToast('error', language === 'bn' ? geo.detailBn : geo.detailEn);
        return;
      }
      await markStaffCheckOut(todayRecord, geo.lat, geo.lng, geo.distanceMeters, true);
      const staffId = matchedStaff?.id || authUser?.uid || '';
      const staffPhoto = getAvatarUrl(
        matchedStaff || {
          id: staffId,
          photoDataUrl: currentProfile?.photoDataUrl,
          avatarUrl: currentProfile?.avatarUrl,
        },
        getLocalProfileMediaSync()
      );
      presentFeedback({
        outcome: 'success',
        headlineEn: 'SUCCESSFUL',
        headlineBn: 'সফল হয়েছে',
        detailEn: `Checked out at ${formatTime12h(nowHHMM, 'en')} · ${geo.badgeEn}.`,
        detailBn: `${formatTime12h(nowHHMM, 'bn')} সময়ে প্রস্থান সংরক্ষিত হয়েছে · ${geo.badgeBn}।`,
        campusBadgeEn: geo.badgeEn,
        campusBadgeBn: geo.badgeBn,
        entityId: staffId,
        photoUrl: staffPhoto,
        isStudentTarget: false,
        personName:
          language === 'bn'
            ? matchedStaff?.fullNameBn || currentProfile?.fullNameBn || currentProfile?.fullName || 'Staff Member'
            : matchedStaff?.fullName || currentProfile?.fullName || 'Staff Member',
        subLabel: localizeRole(matchedStaff?.roleType || effectiveRole, language),
        rollOrId: staffId,
        attendanceStatus: 'checked_out',
        statusLabelEn: 'Checked Out',
        statusLabelBn: 'প্রস্থান সম্পন্ন',
        timeDisplay: nowDisplay,
      });
    } catch (err) {
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : tx(language, 'Unable to record check-out.', 'প্রস্থান সংরক্ষণ করা যায়নি।');
      pushToast('error', errMsg);
    } finally {
      setCheckingGps(false);
    }
  };

  if (!authUser || (isStudent && !linkedStudent)) return null;

  return (
    <>
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-[#E4E6EB]">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              alreadyCheckedIn
                ? 'bg-emerald-50 text-emerald-600'
                : 'bg-[#E7F3FF] text-[#1877F2]'
            }`}
          >
            {alreadyCheckedIn ? (
              <ShieldCheck className="w-6 h-6" />
            ) : (
              <MapPin className="w-6 h-6" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-extrabold text-[#050505]">
                {tx(language, 'Campus GPS Self Check-In', 'ক্যাম্পাস জিপিএস সেলফ চেক-ইন')}
              </h3>
              <span className="px-2 py-0.5 rounded-md bg-[#F0F2F5] text-[#050505] text-[10px] font-bold font-mono tabular-nums">
                {tx(
                  language,
                  `Geofence: ${geofenceRadius}m`,
                  `জিওফেন্স: ${fmtDigits(geofenceRadius, 'bn')} মি.`
                )}
              </span>
              {liveGps.state === 'inside' ? (
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-extrabold inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  {language === 'bn'
                    ? formatLiveGpsActiveBn(liveGps.distanceMeters ?? 0)
                    : formatLiveGpsActiveEn(liveGps.distanceMeters ?? 0)}
                </span>
              ) : liveGps.state === 'checking' ? (
                <span className="px-2 py-0.5 rounded-md bg-[#E7F3FF] border border-[#D8E5FA] text-[#1877F2] text-[10px] font-bold inline-flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  {tx(language, 'Locking Live GPS...', 'লাইভ GPS সংযুক্ত হচ্ছে...')}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={retryLiveGps}
                  className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                >
                  <RefreshCw className="w-3 h-3 shrink-0" />
                  {language === 'bn'
                    ? `${liveGps.shortReasonBn || 'GPS পাওয়া যায়নি'} · আবার চেষ্টা`
                    : `${liveGps.shortReasonEn || 'GPS Unavailable'} · Retry`}
                </button>
              )}
            </div>
            <p className="text-xs text-[#65676B] mt-0.5 leading-relaxed">
              {alreadyCheckedIn && todayRecord
                ? tx(
                    language,
                    `Checked in today at ${todayRecord.inTime ? formatTime12h(todayRecord.inTime, 'en') : '—'}${
                      typeof todayRecord.distanceMeters === 'number'
                        ? ` · Inside Campus (${todayRecord.distanceMeters}m)`
                        : ''
                    }${todayRecord.outTime ? ` · Out ${formatTime12h(todayRecord.outTime, 'en')}` : ''}`,
                    `আজকের উপস্থিতি: ${todayRecord.inTime ? formatTime12h(todayRecord.inTime, 'bn') : '—'}${
                      typeof todayRecord.distanceMeters === 'number'
                        ? ` · ক্যাম্পাসের ভেতরে (${fmtDigits(todayRecord.distanceMeters, 'bn')} মি.)`
                        : ''
                    }${todayRecord.outTime ? ` · প্রস্থান ${formatTime12h(todayRecord.outTime, 'bn')}` : ''}`
                  )
                : tx(
                    language,
                    'Live high-accuracy GPS verification is required. Attendance is only accepted inside Council Collegiate School and College.',
                    'লাইভ হাই-অ্যাকিউরেসি জিপিএস যাচাই বাধ্যতামূলক। শুধুমাত্র কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ ক্যাম্পাসের ভেতর থেকেই হাজিরা গ্রহণ করা হবে।'
                  )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!alreadyCheckedIn ? (
            <button
              type="button"
              disabled={checkingGps || isTimeUpNow || todayHolidayInfo.isHoliday}
              onClick={() => void handleSelfCheckIn()}
              className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-xs transition-colors whitespace-nowrap"
            >
              {checkingGps ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Navigation className="w-4 h-4" />
              )}
              {checkingGps
                ? tx(language, 'Verifying Campus GPS...', 'ক্যাম্পাস জিপিএস যাচাই হচ্ছে...')
                : tx(language, 'Self Check-In (GPS)', 'সেলফ চেক-ইন (GPS)')}
            </button>
          ) : !isStudent && !alreadyCheckedOut ? (
            <button
              type="button"
              disabled={checkingGps}
              onClick={() => void handleSelfCheckOut()}
              className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              {checkingGps ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogOut className="w-4 h-4" />
              )}
              {tx(language, 'Check Out (GPS)', 'প্রস্থান (GPS)')}
            </button>
          ) : (
            <span className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap">
              <Check className="w-4 h-4 stroke-[3]" />
              {alreadyCheckedOut
                ? tx(language, 'Completed Today', 'আজকের হাজিরা সম্পন্ন')
                : tx(language, 'Present Today', 'আজ উপস্থিত')}
            </span>
          )}
        </div>
      </div>

      {/* Large High-Visibility SUCCESSFUL Attendance Modal (with 120x120 photo & 4s auto-dismiss) */}
      {showOverlay && feedback && feedback.outcome === 'success' && (
        <AttendanceSuccessModal
          open={true}
          language={language}
          entityId={feedback.entityId}
          photoUrl={feedback.photoUrl}
          personName={feedback.personName || currentProfile?.fullName || 'Member'}
          isStudent={Boolean(feedback.isStudentTarget)}
          classOrRole={feedback.subLabel}
          rollOrId={feedback.rollOrId}
          checkInTime={feedback.timeDisplay}
          status={feedback.attendanceStatus || 'present'}
          campusBadge={language === 'bn' ? feedback.campusBadgeBn : feedback.campusBadgeEn}
          primaryLabelEn="OK"
          primaryLabelBn="ঠিক আছে (OK)"
          autoDismissSeconds={4}
          onPrimaryAction={() => setShowOverlay(false)}
          onClose={() => setShowOverlay(false)}
        />
      )}

      {/* Large Visual Error Overlay (Red Cross + Exact Campus Distance / Reason) */}
      {showOverlay && feedback && feedback.outcome === 'error' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className={`w-full max-w-md rounded-3xl border-[3px] shadow-2xl p-6 text-center space-y-4 ${
              feedback.outcome === 'error'
                ? 'bg-red-50 border-[#dc2626] text-red-700'
                : 'bg-green-50 border-[#16a34a] text-green-700'
            }`}
          >
            <div className="flex justify-center">
              {feedback.outcome === 'error' ? (
                <div className="w-24 h-24 rounded-full bg-[#dc2626] text-white flex items-center justify-center shadow-lg ring-8 ring-red-200/90">
                  <X className="w-14 h-14 stroke-[3.5]" aria-hidden="true" />
                </div>
              ) : (
                <div className="w-24 h-24 rounded-full bg-[#16a34a] text-white flex items-center justify-center shadow-lg ring-8 ring-green-200/90">
                  <Check className="w-14 h-14 stroke-[3.5]" aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <p
                className={`text-xs font-extrabold uppercase tracking-wider ${
                  feedback.outcome === 'error' ? 'text-red-600' : 'text-green-600'
                }`}
              >
                {feedback.outcome === 'error'
                  ? tx(language, 'Attendance Blocked', 'হাজিরা বাতিল হয়েছে')
                  : tx(language, 'Campus Verified', 'ক্যাম্পাস যাচাই সফল')}
              </p>
              <h3
                className={`text-xl sm:text-2xl font-black leading-tight ${
                  feedback.outcome === 'error' ? 'text-red-700' : 'text-green-700'
                }`}
              >
                {language === 'bn' ? feedback.headlineBn : feedback.headlineEn}
              </h3>
              {(feedback.campusBadgeEn || feedback.campusBadgeBn) && (
                <div className="pt-1 flex justify-center">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-600 text-white text-xs font-extrabold shadow-xs">
                    <MapPin className="w-3.5 h-3.5" />
                    {language === 'bn' ? feedback.campusBadgeBn : feedback.campusBadgeEn}
                  </span>
                </div>
              )}
              <p
                className={`text-sm font-semibold leading-relaxed pt-1 ${
                  feedback.outcome === 'error' ? 'text-red-700/95' : 'text-green-800/90'
                }`}
              >
                {language === 'bn' ? feedback.detailBn : feedback.detailEn}
              </p>
            </div>

            {(feedback.personName || feedback.timeDisplay) && (
              <div className="bg-white rounded-2xl border border-black/10 p-3.5 text-left space-y-1.5 shadow-xs">
                {feedback.personName && (
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-[#65676B] font-semibold">
                      {tx(language, 'Name', 'নাম')}
                    </span>
                    <span className="font-black text-[#050505] text-right truncate">
                      {feedback.personName}
                    </span>
                  </div>
                )}
                {feedback.subLabel && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#65676B] font-semibold">
                      {tx(language, 'Class / Role', 'শ্রেণি / পদবি')}
                    </span>
                    <span className="font-bold text-[#050505] text-right">{feedback.subLabel}</span>
                  </div>
                )}
                {feedback.timeDisplay && (
                  <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-black/5">
                    <span className="text-[#65676B] font-semibold">
                      {tx(language, 'Time', 'সময়')}
                    </span>
                    <span className="font-extrabold text-[#050505] inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#1877F2]" />
                      {feedback.statusLabelEn
                        ? `${language === 'bn' ? feedback.statusLabelBn : feedback.statusLabelEn} · `
                        : ''}
                      {feedback.timeDisplay}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              {feedback.outcome === 'error' && !alreadyCheckedIn && (
                <button
                  type="button"
                  onClick={() => {
                    setShowOverlay(false);
                    retryLiveGps();
                    void handleSelfCheckIn();
                  }}
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#dc2626] hover:bg-red-700 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-md"
                >
                  <RefreshCw className="w-4 h-4" />
                  {tx(language, 'Try Again', 'আবার চেষ্টা করুন')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowOverlay(false)}
                className={`${
                  feedback.outcome === 'error' && !alreadyCheckedIn ? 'px-5' : 'flex-1'
                } min-h-[46px] rounded-xl font-extrabold text-sm ${
                  feedback.outcome === 'error'
                    ? 'bg-white border border-gray-300 hover:bg-gray-50 text-gray-800'
                    : 'bg-[#16a34a] hover:bg-green-700 text-white shadow-md'
                }`}
              >
                {tx(language, 'Close', 'বন্ধ করুন')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
