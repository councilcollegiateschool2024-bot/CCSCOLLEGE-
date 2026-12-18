import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, CalendarRange, Lock, QrCode, UserCheck } from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { getSchoolHolidayInfoForDate } from '../../lib/governmentHolidays';
import { fmtDigits, localizeClassName, localizeStatus, tx } from '../../lib/i18n';
import {
  evaluateAttendanceCutoffState,
  formatDateDMY,
  formatMonthYearMY,
  formatTime12h,
  getCurrentHHMM,
  getTodayISO,
} from '../../lib/utils';
import { BypassPresentModal, type BypassTargetPreset } from '../BypassPresentModal';
import { CampusSelfCheckInCard } from '../CampusSelfCheckInCard';
import { GovernmentLeaveListSection } from '../GovernmentLeaveListSection';
import {
  classifyAttendanceByTime,
  HomeAttendanceReportSection,
} from '../HomeAttendanceReportSection';
import { QrScannerPage } from '../pages/QrScannerPage';
import { TodayHolidayBanner } from '../TodayHolidayBanner';

export type AttendanceSubView = 'qr' | 'report' | 'holidays';

interface AttendanceTabProps {
  initialView?: AttendanceSubView;
  viewNonce?: number;
}

export const AttendanceTab: React.FC<AttendanceTabProps> = ({
  initialView = 'qr',
  viewNonce = 0,
}) => {
  const {
    currentProfile,
    effectiveRole,
    language,
    settings,
    linkedStudent,
    attendance,
  } = useSchool();

  const [mode, setMode] = useState<AttendanceSubView>(initialView);
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [liveHHMM, setLiveHHMM] = useState<string>(() => getCurrentHHMM());
  const [bypassModalOpen, setBypassModalOpen] = useState(false);
  const [bypassPreset, setBypassPreset] = useState<BypassTargetPreset | null>(null);

  useEffect(() => {
    setMode(initialView);
  }, [initialView, viewNonce]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setLiveHHMM(getCurrentHHMM());
    }, 10000);
    return () => window.clearInterval(interval);
  }, []);

  const canBypassPresent = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const cutoffState = evaluateAttendanceCutoffState(settings, liveHHMM);
  const cutoffTimeStr = cutoffState.cutoffTimeStr;
  const isTimeUpNow = cutoffState.isPastCutoff;
  const today = getTodayISO();
  const todayHolidayInfo = useMemo(
    () => getSchoolHolidayInfoForDate(today, settings),
    [today, settings]
  );

  const openBypassModal = (preset: BypassTargetPreset | null = null) => {
    setBypassPreset(preset);
    setBypassModalOpen(true);
  };

  const studentPersonalAttendance = useMemo(() => {
    if (effectiveRole !== 'student' || !linkedStudent) return [];
    return attendance
      .filter((a) => a.targetType === 'student' && a.targetId === linkedStudent.id)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [attendance, effectiveRole, linkedStudent]);

  const studentAvailableMonths = useMemo(() => {
    const set = new Set<string>();
    studentPersonalAttendance.forEach((rec) => {
      if (rec.date && rec.date.length >= 7) set.add(rec.date.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [studentPersonalAttendance]);

  const filteredPersonalAttendance = useMemo(() => {
    if (selectedMonth === 'all') return studentPersonalAttendance;
    return studentPersonalAttendance.filter((r) => r.date.startsWith(selectedMonth));
  }, [selectedMonth, studentPersonalAttendance]);

  const [visiblePersonalCount, setVisiblePersonalCount] = useState(25);

  const personalAttendanceMetrics = useMemo(() => {
    const classifiedRecords = filteredPersonalAttendance.map((r) => ({
      rec: r,
      effectiveStatus: classifyAttendanceByTime(r, settings),
    }));
    const myPresent = classifiedRecords.filter((x) => x.effectiveStatus === 'present').length;
    const myLate = classifiedRecords.filter((x) => x.effectiveStatus === 'late').length;
    const myAbsent = classifiedRecords.filter((x) => x.effectiveStatus === 'absent').length;
    const myRate =
      classifiedRecords.length > 0
        ? Math.round(((myPresent + myLate) / classifiedRecords.length) * 100)
        : 0;
    return { classifiedRecords, myPresent, myLate, myAbsent, myRate };
  }, [filteredPersonalAttendance, settings]);

  // Student / Guardian Personal Attendance View (Strictly No QR Scanner / No QR Code)
  if (effectiveRole === 'student') {
    const { classifiedRecords, myPresent, myLate, myAbsent, myRate } = personalAttendanceMetrics;
    const studentName =
      language === 'bn'
        ? linkedStudent?.fullNameBn ||
          linkedStudent?.fullName ||
          currentProfile?.fullNameBn ||
          currentProfile?.fullName ||
          'শিক্ষার্থী'
        : linkedStudent?.fullName || currentProfile?.fullName || 'Student';

    const studentView = mode === 'holidays' ? 'holidays' : 'report';

    return (
      <div className="space-y-4 pb-28">
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setMode('report')}
            className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
              studentView === 'report'
                ? 'bg-[#1877F2] text-white shadow-xs'
                : 'text-[#65676B] hover:bg-[#F0F2F5]'
            }`}
          >
            <CalendarRange className="w-4 h-4 shrink-0" />
            <span className="truncate">{tx(language, 'My Attendance', 'আমার হাজিরা')}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('holidays')}
            className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
              studentView === 'holidays'
                ? 'bg-[#1877F2] text-white shadow-xs'
                : 'text-[#65676B] hover:bg-[#F0F2F5]'
            }`}
          >
            <CalendarDays className="w-4 h-4 shrink-0" />
            <span className="truncate">{tx(language, 'Gov. Holidays', 'সরকারি ছুটি')}</span>
          </button>
        </div>

        <TodayHolidayBanner
          onOpenHolidayList={studentView !== 'holidays' ? () => setMode('holidays') : undefined}
        />

        {studentView === 'holidays' ? (
          <GovernmentLeaveListSection />
        ) : (
          <>
        <CampusSelfCheckInCard />
        <HomeAttendanceReportSection />

        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#1877F2] uppercase tracking-wide">
              {tx(language, 'Personal Attendance Record', 'ব্যক্তিগত হাজিরা বিবরণী')}
            </p>
            <h2 className="text-base font-extrabold text-[#050505] mt-0.5">{studentName}</h2>
            {linkedStudent && (
              <p className="text-xs text-[#65676B]">
                {localizeClassName(linkedStudent.className, language)} ·{' '}
                {tx(language, 'Section', 'শাখা')} {linkedStudent.section || 'A'} ·{' '}
                {tx(language, 'Roll', 'রোল')}{' '}
                <span className="font-mono-num font-semibold text-[#050505]">
                  {fmtDigits(linkedStudent.rollNumber, language)}
                </span>
              </p>
            )}
          </div>

          <select
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              setVisiblePersonalCount(25);
            }}
            aria-label={tx(language, 'Filter attendance by month', 'মাস অনুযায়ী হাজিরা ফিল্টার করুন')}
            className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
          >
            <option value="all">{tx(language, 'All Recorded Months', 'সকল মাস')}</option>
            {studentAvailableMonths.map((ym) => (
              <option key={ym} value={ym}>
                {formatMonthYearMY(ym, language)}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 text-center">
            <p className="text-xs text-[#65676B]">
              {tx(language, 'Attendance Rate', 'উপস্থিতির হার')}
            </p>
            <p className="text-2xl font-extrabold font-mono-num text-[#1877F2] mt-1">
              {filteredPersonalAttendance.length > 0 ? `${fmtDigits(myRate, language)}%` : '—'}
            </p>
          </div>
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 text-center">
            <p className="text-xs text-[#65676B]">{tx(language, 'Present', 'উপস্থিত')}</p>
            <p className="text-2xl font-extrabold font-mono-num text-emerald-700 mt-1">
              {fmtDigits(myPresent, language)}
            </p>
          </div>
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 text-center">
            <p className="text-xs text-[#65676B]">{tx(language, 'Late', 'বিলম্ব')}</p>
            <p className="text-2xl font-extrabold font-mono-num text-amber-600 mt-1">
              {fmtDigits(myLate, language)}
            </p>
          </div>
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 text-center">
            <p className="text-xs text-[#65676B]">{tx(language, 'Absent', 'অনুপস্থিত')}</p>
            <p className="text-2xl font-extrabold font-mono-num text-[#E41E3F] mt-1">
              {fmtDigits(myAbsent, language)}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E4E6EB]">
            <h3 className="text-sm font-bold text-[#050505]">
              {tx(language, 'Daily Attendance History', 'দৈনিক হাজিরার ইতিহাস')} (
              {fmtDigits(filteredPersonalAttendance.length, language)})
            </h3>
          </div>
          {filteredPersonalAttendance.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#65676B]">
              {tx(
                language,
                'No daily attendance entries recorded for this period yet.',
                'এই সময়ের জন্য এখনো কোনো হাজিরা তথ্য পাওয়া যায়নি।'
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#E4E6EB]">
              {classifiedRecords.slice(0, visiblePersonalCount).map(({ rec, effectiveStatus }) => (
                <div
                  key={rec.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold font-mono-num text-[#050505]">
                      {formatDateDMY(rec.date, language)}
                    </p>
                    <p className="text-xs text-[#65676B]">
                      {localizeClassName(rec.className || linkedStudent?.className, language)} ·{' '}
                      {tx(language, 'Roll', 'রোল')}{' '}
                      {fmtDigits(rec.rollNumber || linkedStudent?.rollNumber || '', language)}
                      {rec.inTime ? ` · ${tx(language, 'In', 'আগমন')} ${fmtDigits(rec.inTime, language)}` : ''}
                    </p>
                    {rec.isBypassPresent && rec.bypassReason && (
                      <p className="text-[11px] font-semibold text-amber-800 mt-0.5">
                        {tx(language, 'Bypass Reason:', 'বিশেষ উপস্থিতির কারণ:')}{' '}
                        {rec.bypassReason}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {rec.isBypassPresent && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                        {tx(language, 'Bypass Present', 'বিশেষ উপস্থিতি')}
                      </span>
                    )}
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-bold ${
                        effectiveStatus === 'present'
                          ? 'bg-emerald-50 text-emerald-700'
                          : effectiveStatus === 'late'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-[#E41E3F]'
                      }`}
                    >
                      {localizeStatus(effectiveStatus, language)}
                    </span>
                  </div>
                </div>
              ))}
              {classifiedRecords.length > visiblePersonalCount && (
                <div className="p-3 flex justify-center bg-[#FAFBFD]">
                  <button
                    type="button"
                    onClick={() => setVisiblePersonalCount((prev) => prev + 25)}
                    className="min-h-[38px] px-4 rounded-xl bg-white hover:bg-[#F0F2F5] border border-[#CED0D4] text-xs font-extrabold text-[#1877F2] transition-colors cursor-pointer"
                  >
                    {tx(
                      language,
                      `Load More (${classifiedRecords.length - visiblePersonalCount} remaining)`,
                      `আরও দেখুন (বাকি ${fmtDigits(classifiedRecords.length - visiblePersonalCount, 'bn')}টি)`
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-28">
      {/* 3-Option Attendance Switcher: 1. QR Scanner | 2. Report & Calendar | 3. Gov. Holidays */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setMode('qr')}
          className={`min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors ${
            mode === 'qr'
              ? 'bg-[#1877F2] text-white shadow-xs'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <QrCode className="w-4 h-4 shrink-0" />
          <span className="truncate">{tx(language, 'QR Scanner', 'QR স্ক্যানার')}</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('report')}
          className={`min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors ${
            mode === 'report'
              ? 'bg-[#1877F2] text-white shadow-xs'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <CalendarRange className="w-4 h-4 shrink-0" />
          <span className="truncate">{tx(language, 'Report & Calendar', 'রিপোর্ট ও ক্যালেন্ডার')}</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('holidays')}
          className={`min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors ${
            mode === 'holidays'
              ? 'bg-[#1877F2] text-white shadow-xs'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <CalendarDays className="w-4 h-4 shrink-0" />
          <span className="truncate">{tx(language, 'Gov. Holidays', 'সরকারি ছুটি')}</span>
        </button>
      </div>

      {/* Holiday Status Banner on Official Holiday Dates */}
      <TodayHolidayBanner
        onOpenHolidayList={mode !== 'holidays' ? () => setMode('holidays') : undefined}
      />

      {/* Cutoff Status Banner when Time Up on Report & Calendar view (Suppressed on Holidays) */}
      {isTimeUpNow && !todayHolidayInfo.isHoliday && mode === 'report' && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </span>
            <div>
              <p className="text-xs font-black text-rose-800">
                {tx(language, 'Cutoff Time Passed — Regular Attendance Locked', 'হাজিরার শেষ সময় অতিক্রান্ত — সাধারণ হাজিরা বন্ধ রয়েছে')}
              </p>
              <p className="text-[11px] font-medium text-rose-700">
                {tx(
                  language,
                  `Cutoff Time Passed: QR Scanner is locked after ${formatTime12h(cutoffTimeStr, 'en')}. Contact Admin/Headteacher for Bypass.`,
                  `সময় শেষ: ${formatTime12h(cutoffTimeStr, 'bn')}-এর পর QR স্ক্যানার লক করা হয়েছে। বিশেষ উপস্থিতির জন্য অ্যাডমিন বা প্রধান শিক্ষকের সাথে যোগাযোগ করুন।`
                )}
              </p>
            </div>
          </div>
          {canBypassPresent && (
            <button
              type="button"
              onClick={() => openBypassModal(null)}
              className="min-h-[38px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <UserCheck className="w-4 h-4" />
              {tx(language, 'Bypass Present', 'বিলম্বিত / বিশেষ উপস্থিতি')}
            </button>
          )}
        </div>
      )}

      {mode === 'qr' ? (
        <div className="space-y-4">
          <CampusSelfCheckInCard />
          <QrScannerPage defaultMode="scanner" />
        </div>
      ) : mode === 'holidays' ? (
        <GovernmentLeaveListSection />
      ) : (
        <HomeAttendanceReportSection />
      )}

      <BypassPresentModal
        open={bypassModalOpen}
        onClose={() => {
          setBypassModalOpen(false);
          setBypassPreset(null);
        }}
        date={today}
        presetTarget={bypassPreset}
      />
    </div>
  );
};
