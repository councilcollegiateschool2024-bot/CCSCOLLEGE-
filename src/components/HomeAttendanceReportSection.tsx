import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  GraduationCap,
  Loader2,
  Phone,
  Search,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { exportDocumentToPDF, sanitizeDownloadFilename } from '../lib/universalDownload';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeRole, tx } from '../lib/i18n';
import {
  compareRollAsc,
  evaluateAttendanceCutoffState,
  extractEducationYear,
  formatDateDMY,
  formatDisplayMobile,
  formatTime12h,
  getCurrentHHMM,
  getEducationYearOptions,
  getTodayISO,
  isStudentEnrolledInYear,
  matchesPhoneSearchQuery,
  normalizeLocalDateISO,
  parseTimeToMinutes,
  sanitizeTelHref,
  sortPersonnelHeadteacherFirst,
  toLocalDateISO,
} from '../lib/utils';
import { getSchoolHolidayInfoForDate } from '../lib/governmentHolidays';
import { findLinkedUserForStaff } from '../lib/performance';
import {
  CLASS_LIST,
  type AttendanceRecord,
  type LeaveRecord,
  type SchoolSettings,
  type StaffMember,
  type StudentRecord,
} from '../types';
import { useDebouncedValue } from '../lib/useDebouncedValue';

type ReportPeriod = 'daily' | 'monthly' | 'yearly';
type LookupRole = '' | 'teacher' | 'student';
type AbsentListFilter = 'all' | 'student' | 'staff';
type DayAttendanceStatus =
  | 'present'
  | 'late'
  | 'absent'
  | 'leave'
  | 'pending'
  | 'holiday'
  | 'no_record';

/**
 * Classifies an attendance record strictly by check-in time vs school time rules:
 * - On Time (present): inTime <= lateThresholdTime (or authorized Bypass Present)
 * - Late (late): lateThresholdTime < inTime <= attendanceCutoffTime
 * - Absent (absent): inTime > attendanceCutoffTime (when schedule is valid and without Bypass Present) or explicitly absent
 */
export function classifyAttendanceByTime(
  rec: Pick<AttendanceRecord, 'status' | 'inTime' | 'isBypassPresent'>,
  settings: Pick<
    SchoolSettings,
    'attendanceStartTime' | 'lateThresholdTime' | 'attendanceCutoffTime' | 'attendanceCutoffEnabled'
  >
): 'present' | 'late' | 'absent' | 'leave' {
  if (rec.status === 'leave') return 'leave';
  if (rec.status === 'absent') return 'absent';
  if (rec.isBypassPresent) return rec.status === 'late' ? 'late' : 'present';

  const inMin = parseTimeToMinutes(rec.inTime || '');
  if (inMin !== null) {
    const startMin = parseTimeToMinutes(settings.attendanceStartTime || '08:00');
    const lateThresholdMin =
      parseTimeToMinutes(settings.lateThresholdTime || '08:30') ?? 8 * 60 + 30;
    const cutoffMin = parseTimeToMinutes(settings.attendanceCutoffTime || '10:30');
    const cutoffEnabled = settings.attendanceCutoffEnabled !== false;
    const hasValidCutoff =
      cutoffEnabled && cutoffMin !== null && (startMin === null || cutoffMin > startMin);
    if (hasValidCutoff && inMin > cutoffMin) return 'absent';
    if (inMin > lateThresholdMin) return 'late';
    return 'present';
  }
  return rec.status;
}

function parseLocalDate(dateISO: string): Date | null {
  const clean = normalizeLocalDateISO(dateISO);
  if (!clean) return null;
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(y, m - 1, d);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addDaysISO(dateISO: string, delta: number): string {
  const dt = parseLocalDate(dateISO);
  if (!dt) return getTodayISO();
  dt.setDate(dt.getDate() + delta);
  return toLocalDateISO(dt);
}

function shiftMonthYYYYMM(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 1;
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
}

const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTHS_BN = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

interface ResolvedDayCell {
  dateISO: string;
  status: DayAttendanceStatus;
  inTime?: string;
  outTime?: string;
  isBypassPresent?: boolean;
  bypassReason?: string;
  holidayTitle?: string;
  holidayTitleBn?: string;
  source: 'attendance' | 'leave' | 'auto_absent' | 'pending' | 'holiday' | 'none';
}

interface SelectedPersonInfo {
  kind: 'staff' | 'student';
  id: string;
  name: string;
  subtitle: string;
  className?: string;
  phoneDisplay: string;
  telHref: string | null;
  avatarUrl?: string;
  staffMember?: StaffMember;
  studentRecord?: StudentRecord;
  matchIds: Set<string>;
  matchNameLower: string;
}

interface AbsentTodayEntry {
  key: string;
  kind: 'staff' | 'student';
  entityId: string;
  name: string;
  subtitle: string;
  className?: string;
  rollNumber?: string;
  phoneDisplay: string;
  telHref: string | null;
  consecutiveAbsentDays: number;
  reasonEn: string;
  reasonBn: string;
}

function rankAttendanceStatus(status: 'present' | 'late' | 'absent' | 'leave'): number {
  if (status === 'present') return 4;
  if (status === 'late') return 3;
  if (status === 'leave') return 2;
  return 1;
}

function resolvePersonDayStatus(
  person: {
    kind: 'staff' | 'student';
    className?: string;
    matchIds: Set<string>;
    matchNameLower: string;
  },
  dateISO: string,
  recordsByDate: Map<string, AttendanceRecord[]>,
  approvedLeaves: LeaveRecord[],
  schoolActiveDates: Set<string>,
  todayISO: string,
  isTodayPastCutoff: boolean,
  settings: SchoolSettings
): ResolvedDayCell {
  const dayRecs = recordsByDate.get(dateISO) || [];
  let bestRec: AttendanceRecord | null = null;
  let bestStatus: 'present' | 'late' | 'absent' | 'leave' = 'absent';
  let bestRank = 0;

  for (const r of dayRecs) {
    if (r.targetType !== person.kind) continue;
    let isMatch = person.matchIds.has(r.targetId);
    if (!isMatch && r.targetName && r.targetName.trim().toLowerCase() === person.matchNameLower) {
      if (person.kind === 'staff') {
        isMatch = true;
      } else if (
        person.className &&
        r.className &&
        r.className.trim().toLowerCase() === person.className.trim().toLowerCase()
      ) {
        isMatch = true;
      }
    }
    if (!isMatch) continue;
    const classified = classifyAttendanceByTime(r, settings);
    const rnk = rankAttendanceStatus(classified);
    if (!bestRec || rnk >= bestRank) {
      bestRec = r;
      bestStatus = classified;
      bestRank = rnk;
    }
  }

  const holidayCheck = getSchoolHolidayInfoForDate(dateISO, settings);

  if (bestRec) {
    // If cutoff was later extended on the same day or today was added as a holiday,
    // don't show a stale auto-absent entry as Absent.
    if (bestRec.isAutoAbsent && bestStatus === 'absent') {
      if (holidayCheck.isHoliday) {
        return {
          dateISO,
          status: 'holiday',
          holidayTitle: holidayCheck.holidayTitle,
          holidayTitleBn: holidayCheck.holidayTitleBn,
          source: 'holiday',
        };
      }
      if (dateISO === todayISO && !isTodayPastCutoff) {
        return { dateISO, status: 'pending', source: 'pending' };
      }
    }
    return {
      dateISO,
      status: bestStatus,
      inTime: bestRec.inTime,
      outTime: bestRec.outTime,
      isBypassPresent: bestRec.isBypassPresent,
      bypassReason: bestRec.bypassReason,
      source: bestRec.isAutoAbsent && bestStatus === 'absent' ? 'auto_absent' : 'attendance',
    };
  }

  // Approved Leave applies to BOTH staff and students
  const matchedLeave = approvedLeaves.find((lv) => {
    const start = normalizeLocalDateISO(lv.startDate);
    const end = normalizeLocalDateISO(lv.endDate || lv.startDate);
    if (!start || dateISO < start || dateISO > end) return false;
    if (lv.applicantId && person.matchIds.has(lv.applicantId)) return true;
    if (
      lv.applicantName &&
      lv.applicantName.trim().toLowerCase() === person.matchNameLower
    ) {
      return true;
    }
    return false;
  });
  if (matchedLeave) {
    return {
      dateISO,
      status: 'leave',
      source: 'leave',
    };
  }

  if (holidayCheck.isHoliday) {
    return {
      dateISO,
      status: 'holiday',
      holidayTitle: holidayCheck.holidayTitle,
      holidayTitleBn: holidayCheck.holidayTitleBn,
      source: 'holiday',
    };
  }

  if (dateISO > todayISO) {
    return {
      dateISO,
      status: 'no_record',
      source: 'none',
    };
  }

  // TODAY: NEVER mark unchecked-in persons as Absent before the configured Cutoff Time passes
  if (dateISO === todayISO) {
    if (!isTodayPastCutoff) {
      return {
        dateISO,
        status: 'pending',
        source: 'pending',
      };
    }
    return {
      dateISO,
      status: 'absent',
      source: 'auto_absent',
    };
  }

  // PAST WORKING DAY: Only mark Absent if school actually took attendance on that date
  if (schoolActiveDates.has(dateISO)) {
    return {
      dateISO,
      status: 'absent',
      source: 'auto_absent',
    };
  }

  return {
    dateISO,
    status: 'no_record',
    source: 'none',
  };
}

export const HomeAttendanceReportSection: React.FC = () => {
  const {
    effectiveRole,
    language,
    linkedStudent,
    settings,
    attendance,
    leaves,
    staff,
    students,
    users,
    openEntityProfile,
    pushToast,
  } = useSchool();

  const [downloadingReportPdf, setDownloadingReportPdf] = useState(false);

  const isBn = language === 'bn';
  const isStudent = effectiveRole === 'student';

  const [liveClock, setLiveClock] = useState<{ todayISO: string; hhmm: string }>(() => ({
    todayISO: getTodayISO(),
    hhmm: getCurrentHHMM(),
  }));
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveClock({ todayISO: getTodayISO(), hhmm: getCurrentHHMM() });
    }, 20000);
    return () => window.clearInterval(timer);
  }, []);

  const todayISO = liveClock.todayISO;
  const liveHHMM = liveClock.hhmm;

  // Cascading Role-Based Lookup State (Strictly empty by default — no default individual report)
  const defaultSessionYear = useMemo(
    () => extractEducationYear(settings.academicSession) || todayISO.slice(0, 4),
    [settings.academicSession, todayISO]
  );
  const educationYearOptions = useMemo(
    () =>
      getEducationYearOptions(
        settings.academicSession,
        settings.feeStructure,
        students.map((s) => s.session || s.admissionYear)
      ),
    [settings.academicSession, settings.feeStructure, students]
  );
  const [lookupRole, setLookupRole] = useState<LookupRole>('');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [studentSessionYear, setStudentSessionYear] = useState<string>(defaultSessionYear);
  const [selectedStudentClass, setSelectedStudentClass] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const debouncedStudentSearch = useDebouncedValue(studentSearch, 250);
  const [visibleClassStudentsCount, setVisibleClassStudentsCount] = useState<number>(25);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');

  // Individual Report Period Navigation State
  const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const [selectedDate, setSelectedDate] = useState<string>(todayISO);
  const [selectedMonth, setSelectedMonth] = useState<string>(todayISO.slice(0, 7));
  const [selectedYear, setSelectedYear] = useState<string>(todayISO.slice(0, 4));
  const [calendarClickedDate, setCalendarClickedDate] = useState<string>(todayISO);

  // Today's Daily Absence List Filter & Search State
  const [absentFilter, setAbsentFilter] = useState<AbsentListFilter>('all');
  const [absentSearch, setAbsentSearch] = useState<string>('');
  const debouncedAbsentSearch = useDebouncedValue(absentSearch, 250);
  const [visibleAbsentCount, setVisibleAbsentCount] = useState<number>(25);

  const cutoffState = useMemo(
    () => evaluateAttendanceCutoffState(settings, liveHHMM),
    [settings, liveHHMM]
  );
  const lateThresholdStr = formatTime12h(settings.lateThresholdTime || '08:30');
  const cutoffTimeStr = formatTime12h(cutoffState.cutoffTimeStr || '10:30');
  const isTodayPastCutoff = cutoffState.isPastCutoff;
  const todayHolidayInfo = useMemo(
    () => getSchoolHolidayInfoForDate(todayISO, settings),
    [todayISO, settings]
  );

  const fmtNum = (val: number | string) => fmtDigits(val, language);

  // Active staff (Headteacher first) and active students (sorted by class & roll)
  const activeStaff = useMemo(
    () =>
      sortPersonnelHeadteacherFirst(staff.filter((s) => s.status !== 'inactive')),
    [staff]
  );

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => s.status !== 'alumni' && s.status !== 'left')
        .slice()
        .sort((a, b) => {
          const classesOrder: readonly string[] = CLASS_LIST;
          const ci = classesOrder.indexOf(a.className) - classesOrder.indexOf(b.className);
          if (ci !== 0) return ci;
          return compareRollAsc(a.rollNumber, b.rollNumber);
        }),
    [students]
  );

  // Pre-index attendance records by strict local YYYY-MM-DD date for instant lookup
  const recordsByDate = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    for (const rec of attendance) {
      const cleanDate = normalizeLocalDateISO(rec.date);
      if (!cleanDate) continue;
      const list = map.get(cleanDate);
      if (list) list.push(rec);
      else map.set(cleanDate, [rec]);
    }
    return map;
  }, [attendance]);

  const schoolActiveDates = useMemo(() => {
    const set = new Set<string>();
    for (const rec of attendance) {
      const cleanDate = normalizeLocalDateISO(rec.date);
      if (cleanDate) set.add(cleanDate);
    }
    return set;
  }, [attendance]);

  const approvedLeaves = useMemo(
    () => leaves.filter((lv) => lv.status === 'approved'),
    [leaves]
  );

  // Sorted descending list of finalized working school dates <= todayISO (for Consecutive Absence calculation)
  const workingDatesDesc = useMemo(() => {
    const set = new Set<string>();
    for (const d of schoolActiveDates) {
      if (d < todayISO && !getSchoolHolidayInfoForDate(d, settings).isHoliday) {
        set.add(d);
      }
    }
    if (!todayHolidayInfo.isHoliday && isTodayPastCutoff) {
      set.add(todayISO);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [isTodayPastCutoff, schoolActiveDates, settings, todayHolidayInfo.isHoliday, todayISO]);

  // Helper to construct match descriptors for any staff member or student
  const buildStaffPerson = (st: StaffMember): SelectedPersonInfo => {
    const linked = findLinkedUserForStaff(st, users);
    const matchIds = new Set<string>([st.id]);
    if (linked?.uid) matchIds.add(linked.uid);
    if (linked?.id) matchIds.add(linked.id);
    const rawPhone =
      st.normalizedPhone || st.phoneNumber || linked?.normalizedPhone || linked?.phoneNumber || '';
    const phoneDisplay = formatDisplayMobile(
      st.normalizedPhone || linked?.normalizedPhone,
      st.phoneNumber || linked?.phoneNumber
    );
    return {
      kind: 'staff',
      id: st.id,
      name: (isBn && st.fullNameBn ? st.fullNameBn : st.fullName) || st.fullName,
      subtitle: localizeRole(st.roleType, language),
      phoneDisplay,
      telHref: sanitizeTelHref(rawPhone),
      avatarUrl: st.avatarUrl || linked?.avatarUrl,
      staffMember: st,
      matchIds,
      matchNameLower: (st.fullName || '').trim().toLowerCase(),
    };
  };

  const buildStudentPerson = (stu: StudentRecord): SelectedPersonInfo => {
    const rawPhone =
      stu.guardianNormalizedPhone ||
      stu.guardianPhoneNumber ||
      stu.normalizedPhone ||
      stu.phoneNumber ||
      '';
    const phoneDisplay = formatDisplayMobile(
      stu.guardianNormalizedPhone || stu.normalizedPhone,
      stu.guardianPhoneNumber || stu.phoneNumber
    );
    return {
      kind: 'student',
      id: stu.id,
      name: (isBn && stu.fullNameBn ? stu.fullNameBn : stu.fullName) || stu.fullName,
      subtitle: `${localizeClassName(stu.className, language)} · ${tx(language, 'Roll', 'রোল')} ${fmtNum(stu.rollNumber)}`,
      className: stu.className,
      phoneDisplay,
      telHref: sanitizeTelHref(rawPhone),
      avatarUrl: stu.avatarUrl,
      studentRecord: stu,
      matchIds: new Set<string>([stu.id]),
      matchNameLower: (stu.fullName || '').trim().toLowerCase(),
    };
  };

  // ============================================================================
  // 1. TODAY'S OVERALL SUMMARY COUNTS + TODAY'S DAILY ABSENCE LIST
  // ============================================================================
  const { todaySummary, todayAbsenceList } = useMemo(() => {
    let staffPresent = 0;
    let staffLate = 0;
    let staffAbsent = 0;
    let staffPending = 0;
    let studentPresent = 0;
    let studentLate = 0;
    let studentAbsent = 0;
    let studentPending = 0;

    const absentees: AbsentTodayEntry[] = [];

    const computeConsecutiveAbsentDays = (person: SelectedPersonInfo): number => {
      const datesToWalk =
        workingDatesDesc[0] === todayISO ? workingDatesDesc : [todayISO, ...workingDatesDesc];
      let streak = 0;
      const limit = Math.min(datesToWalk.length, 60);
      for (let i = 0; i < limit; i++) {
        const d = datesToWalk[i];
        const cell = resolvePersonDayStatus(
          person,
          d,
          recordsByDate,
          approvedLeaves,
          schoolActiveDates,
          todayISO,
          isTodayPastCutoff,
          settings
        );
        if (cell.status === 'absent') {
          streak += 1;
        } else if (cell.status === 'present' || cell.status === 'late' || cell.status === 'leave') {
          break;
        }
      }
      return Math.max(1, streak);
    };

    for (const st of activeStaff) {
      const person = buildStaffPerson(st);
      const cell = resolvePersonDayStatus(
        person,
        todayISO,
        recordsByDate,
        approvedLeaves,
        schoolActiveDates,
        todayISO,
        isTodayPastCutoff,
        settings
      );

      if (cell.status === 'present') {
        staffPresent += 1;
      } else if (cell.status === 'late') {
        staffLate += 1;
      } else if (cell.status === 'pending') {
        staffPending += 1;
      } else if (cell.status === 'absent') {
        staffAbsent += 1;
        const streak = computeConsecutiveAbsentDays(person);
        const reasonEn =
          cell.source === 'attendance'
            ? cell.inTime
              ? `Checked in after ${cutoffTimeStr} (${cell.inTime})`
              : 'Marked Absent'
            : `No check-in before ${cutoffTimeStr}`;
        const reasonBn =
          cell.source === 'attendance'
            ? cell.inTime
              ? `${fmtDigits(cutoffTimeStr, 'bn')}-এর পরে প্রবেশ (${fmtDigits(cell.inTime, 'bn')})`
              : 'অনুপস্থিত চিহ্নিত'
            : `${fmtDigits(cutoffTimeStr, 'bn')}-এর আগে হাজিরা নেই`;
        absentees.push({
          key: `staff_${st.id}`,
          kind: 'staff',
          entityId: st.id,
          name: person.name,
          subtitle: person.subtitle,
          phoneDisplay: person.phoneDisplay,
          telHref: person.telHref,
          consecutiveAbsentDays: streak,
          reasonEn,
          reasonBn,
        });
      }
    }

    for (const stu of activeStudents) {
      if (!isStudentEnrolledInYear(stu, defaultSessionYear, settings.academicSession)) {
        continue;
      }
      const person = buildStudentPerson(stu);
      const cell = resolvePersonDayStatus(
        person,
        todayISO,
        recordsByDate,
        approvedLeaves,
        schoolActiveDates,
        todayISO,
        isTodayPastCutoff,
        settings
      );

      if (cell.status === 'present') {
        studentPresent += 1;
      } else if (cell.status === 'late') {
        studentLate += 1;
      } else if (cell.status === 'pending') {
        studentPending += 1;
      } else if (cell.status === 'absent') {
        studentAbsent += 1;
        const streak = computeConsecutiveAbsentDays(person);
        const reasonEn =
          cell.source === 'attendance'
            ? cell.inTime
              ? `Checked in after ${cutoffTimeStr} (${cell.inTime})`
              : 'Marked Absent'
            : `No check-in before ${cutoffTimeStr}`;
        const reasonBn =
          cell.source === 'attendance'
            ? cell.inTime
              ? `${fmtDigits(cutoffTimeStr, 'bn')}-এর পরে প্রবেশ (${fmtDigits(cell.inTime, 'bn')})`
              : 'অনুপস্থিত চিহ্নিত'
            : `${fmtDigits(cutoffTimeStr, 'bn')}-এর আগে হাজিরা নেই`;
        absentees.push({
          key: `student_${stu.id}`,
          kind: 'student',
          entityId: stu.id,
          name: person.name,
          subtitle: person.subtitle,
          className: stu.className,
          rollNumber: stu.rollNumber,
          phoneDisplay: person.phoneDisplay,
          telHref: person.telHref,
          consecutiveAbsentDays: streak,
          reasonEn,
          reasonBn,
        });
      }
    }

    // Sort absentees: highest consecutive absent days first, then staff, then class & roll
    absentees.sort((a, b) => {
      if (b.consecutiveAbsentDays !== a.consecutiveAbsentDays) {
        return b.consecutiveAbsentDays - a.consecutiveAbsentDays;
      }
      if (a.kind !== b.kind) return a.kind === 'staff' ? -1 : 1;
      if (a.kind === 'student' && b.kind === 'student') {
        const classesOrder: readonly string[] = CLASS_LIST;
        const ci =
          classesOrder.indexOf(a.className || '') - classesOrder.indexOf(b.className || '');
        if (ci !== 0) return ci;
        return compareRollAsc(a.rollNumber || '', b.rollNumber || '');
      }
      return a.name.localeCompare(b.name);
    });

    return {
      todaySummary: {
        totalPresent: staffPresent + studentPresent,
        staffPresent,
        studentPresent,
        totalLate: staffLate + studentLate,
        staffLate,
        studentLate,
        totalAbsent: staffAbsent + studentAbsent,
        staffAbsent,
        studentAbsent,
        totalPending: staffPending + studentPending,
      },
      todayAbsenceList: absentees,
    };
  }, [
    activeStaff,
    activeStudents,
    approvedLeaves,
    cutoffTimeStr,
    defaultSessionYear,
    isBn,
    isTodayPastCutoff,
    language,
    recordsByDate,
    schoolActiveDates,
    settings,
    todayISO,
    users,
    workingDatesDesc,
  ]);

  // Filtered students for Step 3 (Student Search Box inside selected Education Year + Class)
  const matchingClassStudents = useMemo(() => {
    if (!selectedStudentClass) return [];
    const q = debouncedStudentSearch.trim().toLowerCase();
    return activeStudents.filter((stu) => {
      if (stu.className !== selectedStudentClass) return false;
      if (!isStudentEnrolledInYear(stu, studentSessionYear, settings.academicSession)) return false;
      if (!q) return true;
      return (
        (stu.fullName || '').toLowerCase().includes(q) ||
        (stu.fullNameBn || '').toLowerCase().includes(q) ||
        String(stu.rollNumber || '').toLowerCase().includes(q) ||
        (stu.guardianName || '').toLowerCase().includes(q) ||
        (stu.normalizedPhone || '').includes(q) ||
        matchesPhoneSearchQuery(
          debouncedStudentSearch,
          stu.normalizedPhone,
          stu.phoneNumber,
          stu.guardianNormalizedPhone,
          stu.guardianPhoneNumber
        )
      );
    });
  }, [
    activeStudents,
    debouncedStudentSearch,
    selectedStudentClass,
    settings.academicSession,
    studentSessionYear,
  ]);

  useEffect(() => {
    setVisibleClassStudentsCount(25);
  }, [selectedStudentClass, studentSessionYear, debouncedStudentSearch]);

  // Resolve the currently selected individual (if any)
  const selectedPerson: SelectedPersonInfo | null = useMemo(() => {
    if (isStudent) {
      return linkedStudent ? buildStudentPerson(linkedStudent) : null;
    }
    if (lookupRole === 'teacher' && selectedTeacherId) {
      const st = activeStaff.find((s) => s.id === selectedTeacherId);
      return st ? buildStaffPerson(st) : null;
    }
    if (lookupRole === 'student' && selectedStudentId) {
      const stu = activeStudents.find((s) => s.id === selectedStudentId);
      return stu ? buildStudentPerson(stu) : null;
    }
    return null;
  }, [
    activeStaff,
    activeStudents,
    isBn,
    isStudent,
    language,
    linkedStudent,
    lookupRole,
    selectedStudentId,
    selectedTeacherId,
    users,
  ]);

  // Compute Daily, Monthly, and Yearly data ONLY when an individual person is selected
  const individualReportData = useMemo(() => {
    if (!selectedPerson) return null;

    // Daily status
    const dailyCell = resolvePersonDayStatus(
      selectedPerson,
      selectedDate,
      recordsByDate,
      approvedLeaves,
      schoolActiveDates,
      todayISO,
      isTodayPastCutoff,
      settings
    );

    // Monthly grid & totals
    const [mYearStr, mMonStr] = selectedMonth.split('-');
    const mYear = Number(mYearStr) || new Date().getFullYear();
    const mMon = Number(mMonStr) || 1;
    const daysInMonth = new Date(mYear, mMon, 0).getDate();
    const firstWeekday = new Date(mYear, mMon - 1, 1).getDay();

    const monthCells: ResolvedDayCell[] = [];
    let mPresent = 0;
    let mLate = 0;
    let mAbsent = 0;
    let mLeave = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${mYear}-${pad2(mMon)}-${pad2(day)}`;
      const cell = resolvePersonDayStatus(
        selectedPerson,
        iso,
        recordsByDate,
        approvedLeaves,
        schoolActiveDates,
        todayISO,
        isTodayPastCutoff,
        settings
      );
      monthCells.push(cell);
      if (cell.status === 'present') mPresent += 1;
      else if (cell.status === 'late') mLate += 1;
      else if (cell.status === 'absent') mAbsent += 1;
      else if (cell.status === 'leave') mLeave += 1;
    }

    const monthWorking = mPresent + mLate + mAbsent + mLeave;
    const monthRate =
      monthWorking > 0 ? Math.round(((mPresent + mLate) / monthWorking) * 100) : 0;

    // Yearly 12-month breakdown
    const yNum = Number(selectedYear) || new Date().getFullYear();
    const yearlyMonths: Array<{
      ym: string;
      monthIndex: number;
      present: number;
      late: number;
      absent: number;
      leave: number;
      rate: number;
    }> = [];
    let yPresent = 0;
    let yLate = 0;
    let yAbsent = 0;
    let yLeave = 0;

    for (let mIdx = 0; mIdx < 12; mIdx++) {
      const dim = new Date(yNum, mIdx + 1, 0).getDate();
      let mp = 0;
      let ml = 0;
      let ma = 0;
      let mlv = 0;
      for (let d = 1; d <= dim; d++) {
        const iso = `${yNum}-${pad2(mIdx + 1)}-${pad2(d)}`;
        if (iso > todayISO) break;
        const cell = resolvePersonDayStatus(
          selectedPerson,
          iso,
          recordsByDate,
          approvedLeaves,
          schoolActiveDates,
          todayISO,
          isTodayPastCutoff,
          settings
        );
        if (cell.status === 'present') mp += 1;
        else if (cell.status === 'late') ml += 1;
        else if (cell.status === 'absent') ma += 1;
        else if (cell.status === 'leave') mlv += 1;
      }
      yPresent += mp;
      yLate += ml;
      yAbsent += ma;
      yLeave += mlv;
      const tot = mp + ml + ma + mlv;
      yearlyMonths.push({
        ym: `${yNum}-${pad2(mIdx + 1)}`,
        monthIndex: mIdx,
        present: mp,
        late: ml,
        absent: ma,
        leave: mlv,
        rate: tot > 0 ? Math.round(((mp + ml) / tot) * 100) : 0,
      });
    }

    const yWorking = yPresent + yLate + yAbsent + yLeave;
    const yRate = yWorking > 0 ? Math.round(((yPresent + yLate) / yWorking) * 100) : 0;

    const clickedCell =
      monthCells.find((c) => c.dateISO === calendarClickedDate) ||
      monthCells.find((c) => c.dateISO === todayISO) ||
      monthCells[0] ||
      null;

    return {
      dailyCell,
      firstWeekday,
      monthCells,
      mPresent,
      mLate,
      mAbsent,
      mLeave,
      monthRate,
      clickedCell,
      yearlyMonths,
      yPresent,
      yLate,
      yAbsent,
      yLeave,
      yRate,
    };
  }, [
    approvedLeaves,
    calendarClickedDate,
    isTodayPastCutoff,
    recordsByDate,
    schoolActiveDates,
    selectedDate,
    selectedMonth,
    selectedPerson,
    selectedYear,
    settings,
    todayISO,
  ]);

  // Filtered Today's Daily Absence List
  const filteredAbsenceList = useMemo(() => {
    const q = debouncedAbsentSearch.trim().toLowerCase();
    return todayAbsenceList.filter((item) => {
      if (absentFilter !== 'all' && item.kind !== absentFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.phoneDisplay.toLowerCase().includes(q) ||
        matchesPhoneSearchQuery(debouncedAbsentSearch, item.phoneDisplay)
      );
    });
  }, [absentFilter, debouncedAbsentSearch, todayAbsenceList]);

  useEffect(() => {
    setVisibleAbsentCount(25);
  }, [absentFilter, debouncedAbsentSearch]);

  const statusLabel = (st: DayAttendanceStatus): { text: string; colorClass: string; cellBg: string } => {
    switch (st) {
      case 'present':
        return {
          text: tx(language, 'On Time / Present', 'সময়মতো উপস্থিত'),
          colorClass: 'text-emerald-700',
          cellBg: 'bg-emerald-50 border-emerald-200 text-emerald-800',
        };
      case 'late':
        return {
          text: tx(language, 'Late', 'বিলম্বিত'),
          colorClass: 'text-amber-700',
          cellBg: 'bg-amber-50 border-amber-200 text-amber-800',
        };
      case 'absent':
        return {
          text: tx(language, 'Absent', 'অনুপস্থিত'),
          colorClass: 'text-rose-700',
          cellBg: 'bg-rose-50 border-rose-200 text-rose-800',
        };
      case 'leave':
        return {
          text: tx(language, 'Approved Leave', 'অনুমোদিত ছুটি'),
          colorClass: 'text-[#1877F2]',
          cellBg: 'bg-[#E7F3FF] border-blue-200 text-[#0B3B8C]',
        };
      case 'pending':
        return {
          text: tx(language, 'Pending / Not Yet Checked In', 'অপেক্ষমাণ / এখনো হাজিরা দেননি'),
          colorClass: 'text-slate-600',
          cellBg: 'bg-slate-50 border-slate-200 text-slate-700',
        };
      case 'holiday':
        return {
          text: tx(language, 'Holiday', 'সরকারি / সাপ্তাহিক ছুটি'),
          colorClass: 'text-emerald-700',
          cellBg: 'bg-emerald-50/70 border-emerald-200 text-emerald-800',
        };
      default:
        return {
          text: tx(language, 'No School Record', 'কোনো রেকর্ড নেই'),
          colorClass: 'text-[#65676B]',
          cellBg: 'bg-white border-[#E4E6EB] text-[#8A8D91]',
        };
    }
  };

  const formatCellStatusText = (cell: ResolvedDayCell): string => {
    if (cell.status === 'holiday' && (cell.holidayTitle || cell.holidayTitleBn)) {
      return tx(
        language,
        `Holiday: ${cell.holidayTitle || cell.holidayTitleBn}`,
        `ছুটি: ${cell.holidayTitleBn || cell.holidayTitle}`
      );
    }
    return statusLabel(cell.status).text;
  };

  const renderIndividualReportPanel = () => {
    if (!selectedPerson || !individualReportData) return null;

    const {
      dailyCell,
      firstWeekday,
      monthCells,
      mPresent,
      mLate,
      mAbsent,
      mLeave,
      monthRate,
      clickedCell,
      yearlyMonths,
      yPresent,
      yLate,
      yAbsent,
      yLeave,
      yRate,
    } = individualReportData;

    const [mYearStr, mMonStr] = selectedMonth.split('-');
    const monthTitle = `${(isBn ? MONTHS_BN : MONTHS_EN)[(Number(mMonStr) || 1) - 1]} ${fmtNum(
      mYearStr
    )}`;

    const activeStats =
      period === 'daily'
        ? {
            present: dailyCell.status === 'present' ? 1 : 0,
            late: dailyCell.status === 'late' ? 1 : 0,
            absent: dailyCell.status === 'absent' ? 1 : 0,
            leave: dailyCell.status === 'leave' ? 1 : 0,
            rate: dailyCell.status === 'present' || dailyCell.status === 'late' ? 100 : 0,
          }
        : period === 'monthly'
          ? {
              present: mPresent,
              late: mLate,
              absent: mAbsent,
              leave: mLeave,
              rate: monthRate,
            }
          : {
              present: yPresent,
              late: yLate,
              absent: yAbsent,
              leave: yLeave,
              rate: yRate,
            };

    return (
      <div className="mt-4 pt-4 border-t border-[#E4E6EB] space-y-4">
        {/* Selected Person Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F7F8FA] rounded-xl p-3.5 border border-[#E4E6EB]">
          <div className="flex items-center gap-3 min-w-0">
            {selectedPerson.avatarUrl ? (
              <img
                src={selectedPerson.avatarUrl}
                alt={selectedPerson.name}
                loading="lazy"
                decoding="async"
                className="w-11 h-11 rounded-full object-cover border border-[#E4E6EB] shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-[#0B3B8C] text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                {selectedPerson.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                {selectedPerson.name}
              </p>
              <p className="text-xs text-[#65676B] flex flex-wrap items-center gap-x-1.5">
                <span>{selectedPerson.subtitle}</span>
                {selectedPerson.phoneDisplay && (
                  <>
                    <span>·</span>
                    <span className="font-mono-num tabular-nums">{selectedPerson.phoneDisplay}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {selectedPerson.telHref && !isStudent && (
              <a
                href={selectedPerson.telHref}
                className="min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Phone className="w-3.5 h-3.5 shrink-0" />
                {tx(language, 'Call', 'কল করুন')}
              </a>
            )}
            <button
              type="button"
              onClick={() =>
                openEntityProfile(
                  selectedPerson.kind === 'staff'
                    ? { kind: 'staff', staffId: selectedPerson.id }
                    : { kind: 'student', studentId: selectedPerson.id }
                )
              }
              className="min-h-[38px] px-3 rounded-lg bg-white hover:bg-[#E4E6EB] border border-[#CED0D4] text-[#050505] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              {tx(language, 'Profile', 'প্রোফাইল')}
            </button>
            {!isStudent && (
              <button
                type="button"
                onClick={() => {
                  if (lookupRole === 'teacher') setSelectedTeacherId('');
                  else setSelectedStudentId('');
                }}
                className="min-h-[38px] px-2.5 rounded-lg bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                {tx(language, 'Close', 'বন্ধ করুন')}
              </button>
            )}
          </div>
        </div>

        {/* Period Tabs & Date/Month/Year Navigator */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="inline-flex bg-[#F0F2F5] rounded-xl p-1 gap-1 self-start">
            {(
              [
                ['daily', tx(language, 'Daily', 'দৈনিক')],
                ['monthly', tx(language, 'Monthly', 'মাসিক')],
                ['yearly', tx(language, 'Yearly', 'বার্ষিক')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                  period === key
                    ? 'bg-[#0B3B8C] text-white shadow-xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {period === 'daily' && (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedDate((d) => addDaysISO(d, -1))}
                  className="w-9 h-9 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] inline-flex items-center justify-center text-[#050505]"
                  aria-label="Previous Day"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  value={selectedDate}
                  max={todayISO}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="h-9 px-2.5 rounded-lg bg-[#F0F2F5] border border-[#E4E6EB] text-xs font-bold text-[#050505]"
                />
                <button
                  type="button"
                  disabled={selectedDate >= todayISO}
                  onClick={() => setSelectedDate((d) => addDaysISO(d, 1))}
                  className="w-9 h-9 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-40 inline-flex items-center justify-center text-[#050505]"
                  aria-label="Next Day"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}

            {period === 'monthly' && (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthYYYYMM(m, -1))}
                  className="w-9 h-9 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] inline-flex items-center justify-center text-[#050505]"
                  aria-label="Previous Month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="min-w-[132px] text-center text-xs sm:text-sm font-extrabold text-[#050505]">
                  {monthTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthYYYYMM(m, 1))}
                  className="w-9 h-9 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] inline-flex items-center justify-center text-[#050505]"
                  aria-label="Next Month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}

            {period === 'yearly' && (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedYear((y) => String((Number(y) || 2026) - 1))}
                  className="w-9 h-9 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] inline-flex items-center justify-center text-[#050505]"
                  aria-label="Previous Year"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="min-w-[76px] text-center text-xs sm:text-sm font-extrabold font-mono-num tabular-nums text-[#050505]">
                  {fmtNum(selectedYear)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedYear((y) => String((Number(y) || 2026) + 1))}
                  className="w-9 h-9 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] inline-flex items-center justify-center text-[#050505]"
                  aria-label="Next Year"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Individual Period Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3">
            <p className="text-[11px] font-bold text-emerald-700">
              {tx(language, 'On Time', 'সময়মতো')}
            </p>
            <p className="text-xl font-extrabold font-mono-num tabular-nums text-emerald-800 mt-0.5">
              {fmtNum(activeStats.present)}
            </p>
          </div>
          <div className="rounded-xl bg-amber-50 border border-amber-100 p-3">
            <p className="text-[11px] font-bold text-amber-700">
              {tx(language, 'Late', 'বিলম্বিত')}
            </p>
            <p className="text-xl font-extrabold font-mono-num tabular-nums text-amber-800 mt-0.5">
              {fmtNum(activeStats.late)}
            </p>
          </div>
          <div className="rounded-xl bg-rose-50 border border-rose-100 p-3">
            <p className="text-[11px] font-bold text-rose-700">
              {tx(language, 'Absent', 'অনুপস্থিত')}
            </p>
            <p className="text-xl font-extrabold font-mono-num tabular-nums text-rose-800 mt-0.5">
              {fmtNum(activeStats.absent)}
            </p>
          </div>
          <div className="rounded-xl bg-[#E7F3FF] border border-blue-100 p-3">
            <p className="text-[11px] font-bold text-[#0B3B8C]">
              {tx(language, 'Leave', 'ছুটি')}
            </p>
            <p className="text-xl font-extrabold font-mono-num tabular-nums text-[#0B3B8C] mt-0.5">
              {fmtNum(activeStats.leave)}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] p-3">
            <p className="text-[11px] font-bold text-[#65676B]">
              {tx(language, 'Attendance %', 'উপস্থিতির হার')}
            </p>
            <p className="text-xl font-extrabold font-mono-num tabular-nums text-[#050505] mt-0.5">
              {fmtNum(activeStats.rate)}%
            </p>
          </div>
        </div>

        {/* DAILY DETAIL VIEW */}
        {period === 'daily' && (
          <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#65676B]">
                {tx(language, 'Selected Date', 'নির্বাচিত তারিখ')}:{' '}
                <span className="text-[#050505] font-mono-num">
                  {formatDateDMY(dailyCell.dateISO, language)}
                </span>
              </p>
              <span className={`text-sm font-extrabold ${statusLabel(dailyCell.status).colorClass}`}>
                {formatCellStatusText(dailyCell)}
              </span>
            </div>
            <div className="text-xs text-[#65676B] flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                {tx(language, 'Check-in', 'প্রবেশ')}:{' '}
                <strong className="text-[#050505] font-mono-num">
                  {dailyCell.inTime ? fmtNum(dailyCell.inTime) : '—'}
                </strong>
              </span>
              <span>·</span>
              <span>
                {tx(language, 'Check-out', 'প্রস্থান')}:{' '}
                <strong className="text-[#050505] font-mono-num">
                  {dailyCell.outTime ? fmtNum(dailyCell.outTime) : '—'}
                </strong>
              </span>
              {dailyCell.isBypassPresent && (
                <>
                  <span>·</span>
                  <span className="text-[#1877F2] font-semibold">
                    {tx(language, 'Authorized Bypass Present', 'অনুমোদিত বিশেষ উপস্থিতি')}
                    {dailyCell.bypassReason ? ` (${dailyCell.bypassReason})` : ''}
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        {/* MONTHLY CALENDAR VIEW */}
        {period === 'monthly' && (
          <div className="space-y-3">
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-[#65676B]">
              {(isBn ? WEEKDAYS_BN : WEEKDAYS_EN).map((dayLabel, idx) => (
                <div
                  key={dayLabel}
                  className={`py-1 ${idx === 5 ? 'text-rose-600' : ''}`}
                >
                  {dayLabel}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: firstWeekday }).map((_, idx) => (
                <div key={`blank_${idx}`} className="h-11 rounded-lg bg-[#F7F8FA]/60" />
              ))}
              {monthCells.map((cell) => {
                const dayNum = Number(cell.dateISO.slice(8, 10));
                const meta = statusLabel(cell.status);
                const isSelectedDay = clickedCell?.dateISO === cell.dateISO;
                const dotColor =
                  cell.status === 'present'
                    ? 'bg-emerald-600'
                    : cell.status === 'late'
                      ? 'bg-amber-500'
                      : cell.status === 'absent'
                        ? 'bg-rose-600'
                        : cell.status === 'leave'
                          ? 'bg-[#1877F2]'
                          : 'bg-transparent';
                return (
                  <button
                    key={cell.dateISO}
                    type="button"
                    onClick={() => setCalendarClickedDate(cell.dateISO)}
                    className={`h-11 rounded-lg border text-xs font-bold font-mono-num tabular-nums flex flex-col items-center justify-center gap-0.5 transition-all ${
                      meta.cellBg
                    } ${isSelectedDay ? 'ring-2 ring-[#0B3B8C] ring-offset-1' : ''}`}
                    title={`${formatDateDMY(cell.dateISO, language)} — ${formatCellStatusText(cell)}`}
                  >
                    <span>{fmtNum(dayNum)}</span>
                    <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
                  </button>
                );
              })}
            </div>

            {/* Legend & Selected Calendar Day Detail */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#65676B] pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-600" />
                  {tx(language, 'On Time', 'সময়মতো')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  {tx(language, 'Late', 'বিলম্বিত')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-600" />
                  {tx(language, 'Absent', 'অনুপস্থিত')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#1877F2]" />
                  {tx(language, 'Leave', 'ছুটি')}
                </span>
              </div>
              {clickedCell && (
                <div className="font-semibold text-[#050505]">
                  {formatDateDMY(clickedCell.dateISO, language)}:{' '}
                  <span className={statusLabel(clickedCell.status).colorClass}>
                    {formatCellStatusText(clickedCell)}
                  </span>
                  {clickedCell.inTime ? ` (${fmtNum(clickedCell.inTime)})` : ''}
                </div>
              )}
            </div>
          </div>
        )}

        {/* YEARLY 12-MONTH BREAKDOWN TABLE */}
        {period === 'yearly' && (
          <div className="overflow-x-auto rounded-xl border border-[#E4E6EB]">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F0F2F5] text-[#65676B] font-bold">
                <tr>
                  <th className="px-3 py-2.5">{tx(language, 'Month', 'মাস')}</th>
                  <th className="px-2.5 py-2.5 text-right">{tx(language, 'On Time', 'সময়মতো')}</th>
                  <th className="px-2.5 py-2.5 text-right">{tx(language, 'Late', 'বিলম্বিত')}</th>
                  <th className="px-2.5 py-2.5 text-right">{tx(language, 'Absent', 'অনুপস্থিত')}</th>
                  <th className="px-2.5 py-2.5 text-right">{tx(language, 'Leave', 'ছুটি')}</th>
                  <th className="px-3 py-2.5 text-right">{tx(language, 'Rate', 'হার')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E6EB] bg-white">
                {yearlyMonths.map((row) => (
                  <tr
                    key={row.ym}
                    onClick={() => {
                      setSelectedMonth(row.ym);
                      setPeriod('monthly');
                    }}
                    className="hover:bg-[#F7F8FA] cursor-pointer transition-colors"
                  >
                    <td className="px-3 py-2 font-bold text-[#050505]">
                      {(isBn ? MONTHS_BN : MONTHS_EN)[row.monthIndex]}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono-num tabular-nums text-emerald-700 font-bold">
                      {fmtNum(row.present)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono-num tabular-nums text-amber-700 font-bold">
                      {fmtNum(row.late)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono-num tabular-nums text-rose-700 font-bold">
                      {fmtNum(row.absent)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono-num tabular-nums text-[#0B3B8C] font-bold">
                      {fmtNum(row.leave)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num tabular-nums font-extrabold text-[#050505]">
                      {fmtNum(row.rate)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  // ============================================================================
  // STUDENT / GUARDIAN PERSONAL SELF-SERVICE VIEW
  // ============================================================================
  if (isStudent) {
    return (
      <section className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[#050505] flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-[#0B3B8C]" />
              {tx(language, 'My Attendance Report', 'আমার উপস্থিতি প্রতিবেদন')}
            </h2>
            <p className="text-xs text-[#65676B] mt-0.5">
              {tx(
                language,
                `Today: ${formatDateDMY(todayISO, 'en')} · On Time ≤ ${lateThresholdStr} · Late ≤ ${cutoffTimeStr}`,
                `আজ: ${formatDateDMY(todayISO, 'bn')} · সময়মতো ≤ ${fmtNum(lateThresholdStr)} · বিলম্ব ≤ ${fmtNum(cutoffTimeStr)}`
              )}
            </p>
          </div>
        </div>
        {selectedPerson ? (
          renderIndividualReportPanel()
        ) : (
          <p className="text-xs text-[#65676B] py-4 text-center">
            {tx(
              language,
              'Your student attendance profile is not linked yet.',
              'আপনার শিক্ষার্থীর উপস্থিতি প্রোফাইল এখনো যুক্ত হয়নি।'
            )}
          </p>
        )}
      </section>
    );
  }

  const handleDownloadAttendanceReportPdf = async () => {
    if (downloadingReportPdf) return;
    setDownloadingReportPdf(true);
    try {
      const filename = `${sanitizeDownloadFilename(
        `Attendance_Report_${todayISO}`,
        'Attendance_Report'
      )}.pdf`;
      const outcome = await exportDocumentToPDF('attendance-report-export-area', filename, {
        orientation: 'portrait',
        marginMm: 6,
        multiPage: true,
        scale: 2,
        settleMs: 300,
        dialogTitle: `Attendance Report (${formatDateDMY(todayISO, 'en')})`,
      });
      if (outcome !== 'cancelled') {
        pushToast(
          'success',
          outcome === 'shared'
            ? tx(language, 'Attendance Report PDF ready to save or share!', 'উপস্থিতি প্রতিবেদন PDF সংরক্ষণ বা শেয়ারের জন্য প্রস্তুত!')
            : tx(language, `Downloaded ${filename}`, `${filename} ডাউনলোড হয়েছে`)
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not generate Attendance Report PDF.', 'উপস্থিতি প্রতিবেদন PDF তৈরি করা যায়নি।')
      );
    } finally {
      setDownloadingReportPdf(false);
    }
  };

  // ============================================================================
  // ADMIN / HEADTEACHER / ASSISTANT HEADTEACHER / TEACHER DASHBOARD
  // ============================================================================
  return (
    <div id="attendance-report-export-area" className="space-y-4">
      {/* 1. TOP DASHBOARD SUMMARY CARDS ONLY (NO DEFAULT INDIVIDUAL REPORTS) */}
      <section className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#050505] flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-[#0B3B8C]" />
              {tx(language, 'Attendance Report', 'উপস্থিতি প্রতিবেদন')}
            </h2>
            <p className="text-xs text-[#65676B] mt-0.5 flex flex-wrap items-center gap-x-2">
              <span className="font-semibold text-[#050505]">
                {tx(language, 'Today', 'আজ')}: {formatDateDMY(todayISO, language)}
              </span>
              <span>·</span>
              <span>
                {tx(
                  language,
                  `On Time ≤ ${lateThresholdStr} · Late ≤ ${cutoffTimeStr}`,
                  `সময়মতো ≤ ${fmtNum(lateThresholdStr)} · বিলম্ব ≤ ${fmtNum(cutoffTimeStr)}`
                )}
              </span>
            </p>
          </div>
          <button
            type="button"
            disabled={downloadingReportPdf}
            onClick={() => void handleDownloadAttendanceReportPdf()}
            className="no-print min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors self-start sm:self-auto shrink-0 cursor-pointer"
          >
            {downloadingReportPdf ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Download className="w-4 h-4 shrink-0" />
            )}
            <span>
              {downloadingReportPdf
                ? tx(language, 'Preparing PDF...', 'PDF তৈরি হচ্ছে...')
                : tx(language, 'Download Report (PDF)', 'রিপোর্ট ডাউনলোড (PDF)')}
            </span>
          </button>
        </div>

        {/* 3 Clean Overall Today Attendance Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Present / On Time */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-emerald-800">
                {tx(language, 'Total Present / On Time', 'মোট উপস্থিত / সময়মতো')}
              </p>
              <p className="text-3xl font-extrabold font-mono-num tabular-nums text-emerald-700 mt-1">
                {fmtNum(todaySummary.totalPresent)}
              </p>
              <p className="text-[11px] font-semibold text-emerald-700/80 mt-1">
                {fmtNum(todaySummary.staffPresent)} {tx(language, 'Teachers', 'শিক্ষক')} ·{' '}
                {fmtNum(todaySummary.studentPresent)} {tx(language, 'Students', 'শিক্ষার্থী')}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-emerald-600/10 text-emerald-700 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
          </div>

          {/* Late */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-800">
                {tx(language, 'Total Late', 'মোট বিলম্বিত')}
              </p>
              <p className="text-3xl font-extrabold font-mono-num tabular-nums text-amber-700 mt-1">
                {fmtNum(todaySummary.totalLate)}
              </p>
              <p className="text-[11px] font-semibold text-amber-700/80 mt-1">
                {fmtNum(todaySummary.staffLate)} {tx(language, 'Teachers', 'শিক্ষক')} ·{' '}
                {fmtNum(todaySummary.studentLate)} {tx(language, 'Students', 'শিক্ষার্থী')}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-700 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
          </div>

          {/* Absent */}
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-rose-800">
                {tx(language, 'Total Absent', 'মোট অনুপস্থিত')}
              </p>
              <p className="text-3xl font-extrabold font-mono-num tabular-nums text-rose-700 mt-1">
                {fmtNum(todaySummary.totalAbsent)}
              </p>
              <p className="text-[11px] font-semibold text-rose-700/80 mt-1">
                {!isTodayPastCutoff && todaySummary.totalPending > 0
                  ? tx(
                      language,
                      `Pending check-in: ${todaySummary.totalPending} (Cutoff ${cutoffTimeStr})`,
                      `অপেক্ষমাণ: ${fmtNum(todaySummary.totalPending)} জন (কাট-অফ ${fmtNum(cutoffTimeStr)})`
                    )
                  : `${fmtNum(todaySummary.staffAbsent)} ${tx(language, 'Teachers', 'শিক্ষক')} · ${fmtNum(todaySummary.studentAbsent)} ${tx(language, 'Students', 'শিক্ষার্থী')}`}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-rose-600/10 text-rose-700 flex items-center justify-center shrink-0">
              <UserX className="w-5 h-5" />
            </div>
          </div>
        </div>
      </section>

      {/* 2. ROLE-BASED CONDITIONAL LOOKUP (HIDDEN BY DEFAULT UNTIL PERSON SELECTED) */}
      <section className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-[#050505]">
              {tx(language, 'Individual Attendance Lookup', 'ব্যক্তিগত উপস্থিতি অনুসন্ধান')}
            </h3>
            <p className="text-xs text-[#65676B] mt-0.5">
              {tx(
                language,
                'Choose Role first, then select a specific Teacher or Student to view their Daily, Monthly, and Yearly report.',
                'প্রথমে ভূমিকা নির্বাচন করুন, এরপর নির্দিষ্ট শিক্ষক বা শিক্ষার্থী বেছে নিয়ে দৈনিক, মাসিক ও বার্ষিক প্রতিবেদন দেখুন।'
              )}
            </p>
          </div>
        </div>

        {/* Cascading Controls Grid */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            lookupRole === 'student' ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
          } gap-3`}
        >
          {/* STEP 1: Role Dropdown */}
          <div>
            <label className="block text-[11px] font-bold text-[#65676B] mb-1">
              {tx(language, 'Step 1 · Select Role', 'ধাপ ১ · ভূমিকা নির্বাচন')}
            </label>
            <select
              value={lookupRole}
              onChange={(e) => {
                const next = e.target.value as LookupRole;
                setLookupRole(next);
                setSelectedTeacherId('');
                setSelectedStudentClass('');
                setStudentSearch('');
                setSelectedStudentId('');
              }}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              <option value="">
                {tx(language, 'Select Role (Teacher / Student)', 'ভূমিকা নির্বাচন করুন (শিক্ষক / শিক্ষার্থী)')}
              </option>
              <option value="teacher">{tx(language, 'Teacher', 'শিক্ষক')}</option>
              <option value="student">{tx(language, 'Student', 'শিক্ষার্থী')}</option>
            </select>
          </div>

          {/* STEP 2A: Teacher Name Dropdown (Visible ONLY when Role = Teacher) */}
          {lookupRole === 'teacher' && (
            <div className="sm:col-span-1 lg:col-span-2">
              <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                {tx(language, 'Step 2 · Select Teacher Name', 'ধাপ ২ · শিক্ষকের নাম নির্বাচন করুন')}
              </label>
              <select
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              >
                <option value="">
                  {tx(language, 'Select Teacher...', 'শিক্ষক নির্বাচন করুন...')}
                </option>
                {activeStaff.map((st) => {
                  const displayName = isBn && st.fullNameBn ? st.fullNameBn : st.fullName;
                  const roleText = localizeRole(st.roleType, language);
                  return (
                    <option key={st.id} value={st.id}>
                      {displayName} — {roleText}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* STEP 2B: Education Year Dropdown (Visible ONLY when Role = Student) */}
          {lookupRole === 'student' && (
            <div>
              <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                {tx(language, 'Step 2 · Education Year', 'ধাপ ২ · শিক্ষাবর্ষ')}
              </label>
              <select
                value={studentSessionYear}
                onChange={(e) => {
                  const nextYr = e.target.value;
                  setStudentSessionYear(nextYr);
                  setSelectedStudentId('');
                  setSelectedYear(nextYr);
                }}
                className="w-full min-h-[44px] px-3 rounded-xl bg-amber-50 border border-amber-300 text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              >
                {educationYearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {fmtNum(yr)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* STEP 3B: Class Dropdown (Visible ONLY when Role = Student) */}
          {lookupRole === 'student' && (
            <div>
              <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                {tx(language, 'Step 3 · Select Class', 'ধাপ ৩ · শ্রেণি নির্বাচন করুন')}
              </label>
              <select
                value={selectedStudentClass}
                onChange={(e) => {
                  setSelectedStudentClass(e.target.value);
                  setStudentSearch('');
                  setSelectedStudentId('');
                }}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              >
                <option value="">
                  {tx(language, 'Select Class (Play–Five)...', 'শ্রেণি নির্বাচন করুন (প্লে–পঞ্চম)...')}
                </option>
                {CLASS_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    {localizeClassName(cls, language)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* STEP 4B: Student Search Box (Visible ONLY after Class is selected) */}
          {lookupRole === 'student' && selectedStudentClass && (
            <div>
              <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                {tx(language, 'Step 4 · Search Student', 'ধাপ ৪ · শিক্ষার্থী খুঁজুন')}
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#65676B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder=""
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505] placeholder:text-[#8A8D91] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Clickable Student Match Picker (Shown ONLY after a Class is selected and before/while picking a student) */}
        {lookupRole === 'student' && selectedStudentClass && !selectedStudentId && (
          <div className="mt-3 rounded-xl border border-[#E4E6EB] overflow-hidden">
            <div className="px-3.5 py-2 bg-[#F7F8FA] border-b border-[#E4E6EB] flex items-center justify-between text-xs font-bold text-[#65676B]">
              <span className="inline-flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5 text-[#0B3B8C]" />
                {localizeClassName(selectedStudentClass, language)} ·{' '}
                {tx(language, 'Session', 'সেশন')} {fmtNum(studentSessionYear)} ·{' '}
                {fmtNum(matchingClassStudents.length)}{' '}
                {tx(language, 'student(s) — tap a student to open report', 'জন শিক্ষার্থী — প্রতিবেদন দেখতে ক্লিক করুন')}
              </span>
            </div>
            {matchingClassStudents.length === 0 ? (
              <p className="p-4 text-center text-xs text-[#65676B]">
                {tx(
                  language,
                  `No matching students found in this class for Session ${studentSessionYear}.`,
                  `সেশন ${fmtNum(studentSessionYear)}-এর এই শ্রেণিতে কোনো শিক্ষার্থী পাওয়া যায়নি।`
                )}
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-auto divide-y divide-[#E4E6EB]">
                {matchingClassStudents.slice(0, visibleClassStudentsCount).map((stu) => {
                  const displayName = isBn && stu.fullNameBn ? stu.fullNameBn : stu.fullName;
                  return (
                    <button
                      key={stu.id}
                      type="button"
                      onClick={() => setSelectedStudentId(stu.id)}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-[#E7F3FF]/60 transition-colors flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#050505] truncate">{displayName}</p>
                        <p className="text-[11px] text-[#65676B] font-mono-num">
                          {tx(language, 'Roll', 'রোল')} {fmtNum(stu.rollNumber)}
                          {stu.guardianName ? ` · ${stu.guardianName}` : ''}
                        </p>
                      </div>
                      <span className="text-xs font-bold text-[#1877F2] shrink-0 whitespace-nowrap">
                        {tx(language, 'View Report', 'প্রতিবেদন দেখুন')}
                      </span>
                    </button>
                  );
                })}
                {matchingClassStudents.length > visibleClassStudentsCount && (
                  <div className="p-2.5 flex justify-center bg-[#F7F8FA]">
                    <button
                      type="button"
                      onClick={() => setVisibleClassStudentsCount((prev) => prev + 25)}
                      className="min-h-[36px] px-4 rounded-lg bg-white hover:bg-[#E7F3FF] border border-[#CED0D4] text-xs font-bold text-[#1877F2]"
                    >
                      {tx(
                        language,
                        `Load More (${matchingClassStudents.length - visibleClassStudentsCount} remaining)`,
                        `আরও দেখুন (${fmtNum(matchingClassStudents.length - visibleClassStudentsCount)} জন বাকি)`
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Render Individual Report ONLY when a specific Teacher or Student is selected */}
        {selectedPerson && renderIndividualReportPanel()}
      </section>

      {/* 3. TODAY'S DAILY ABSENCE LIST (HIDDEN COMPLETELY WHEN AN INDIVIDUAL REPORT IS OPEN) */}
      {!selectedPerson && (
        <section className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-x-hidden overflow-y-visible">
          <div className="p-4 sm:p-5 border-b border-[#E4E6EB] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-[#050505] flex items-center gap-2">
                  <Users className="w-4 h-4 text-rose-600" />
                  {tx(
                    language,
                    "Today's Daily Absence List",
                    'আজকের অনুপস্থিত তালিকা'
                  )}
                  <span className="text-xs font-extrabold font-mono-num tabular-nums text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2 py-0.5">
                    {fmtNum(todayAbsenceList.length)}
                  </span>
                </h3>
                <p className="text-xs text-[#65676B] mt-0.5">
                  {!isTodayPastCutoff
                    ? tx(
                        language,
                        `Cutoff time (${cutoffTimeStr}) not reached yet — automatic absent marking starts after ${cutoffTimeStr}.`,
                        `কাট-অফ সময় (${fmtNum(cutoffTimeStr)}) এখনো শেষ হয়নি — ${fmtNum(cutoffTimeStr)}-এর পর স্বয়ংক্রিয় অনুপস্থিত তালিকা তৈরি হবে।`
                      )
                    : tx(
                        language,
                        'Students and teachers absent today with consecutive absence alerts and direct one-tap calling.',
                        'আজ অনুপস্থিত সকল শিক্ষার্থী ও শিক্ষকের তালিকা — ধারাবাহিক অনুপস্থিতির সতর্কতা ও সরাসরি কল করার সুবিধা সহ।'
                      )}
                </p>
              </div>

              {/* Category Filter Buttons */}
              <div className="inline-flex bg-[#F0F2F5] rounded-xl p-1 gap-1 self-start sm:self-auto">
                {(
                  [
                    ['all', `${tx(language, 'All', 'সকল')} (${fmtNum(todayAbsenceList.length)})`],
                    [
                      'student',
                      `${tx(language, 'Students', 'শিক্ষার্থী')} (${fmtNum(todaySummary.studentAbsent)})`,
                    ],
                    [
                      'staff',
                      `${tx(language, 'Teachers', 'শিক্ষক')} (${fmtNum(todaySummary.staffAbsent)})`,
                    ],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAbsentFilter(key)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                      absentFilter === key
                        ? 'bg-[#0B3B8C] text-white'
                        : 'text-[#65676B] hover:text-[#050505]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {todayAbsenceList.length > 0 && (
              <div className="relative">
                <Search className="w-4 h-4 text-[#65676B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={absentSearch}
                  onChange={(e) => setAbsentSearch(e.target.value)}
                  placeholder=""
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-xs sm:text-sm font-semibold text-[#050505] placeholder:text-[#8A8D91] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>
            )}
          </div>

          {todayHolidayInfo.isHoliday && todayAbsenceList.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-emerald-700 font-bold">
              {tx(
                language,
                `Holiday: ${todayHolidayInfo.holidayTitle || 'School Holiday'} — Auto-absence marking is suspended and no absences are recorded today.`,
                `ছুটি: ${todayHolidayInfo.holidayTitleBn || todayHolidayInfo.holidayTitle || 'বিদ্যালয় ছুটি'} — আজ স্বয়ংক্রিয় অনুপস্থিতি বন্ধ রয়েছে এবং কোনো অনুপস্থিতি নেই।`
              )}
            </div>
          ) : !isTodayPastCutoff && todayAbsenceList.length === 0 ? (
            <div className="p-6 text-center space-y-1">
              <p className="text-xs sm:text-sm text-[#050505] font-bold">
                {tx(
                  language,
                  `Cutoff time (${cutoffTimeStr}) has not been reached yet.`,
                  `কাট-অফ সময় (${fmtNum(cutoffTimeStr)}) এখনো অতিক্রম করেনি।`
                )}
              </p>
              <p className="text-xs text-[#65676B]">
                {tx(
                  language,
                  `${todaySummary.totalPending} student(s)/teacher(s) are currently Pending check-in and are not marked Absent yet.`,
                  `বর্তমানে ${fmtNum(todaySummary.totalPending)} জন শিক্ষার্থী/শিক্ষকের হাজিরা অপেক্ষমাণ রয়েছে এবং এখনো অনুপস্থিত হিসেবে গণ্য করা হয়নি।`
                )}
              </p>
            </div>
          ) : filteredAbsenceList.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-[#65676B] font-semibold">
              {todayAbsenceList.length === 0
                ? tx(
                    language,
                    'Everyone is present or on approved leave today.',
                    'আজ সকল শিক্ষক ও শিক্ষার্থী উপস্থিত অথবা অনুমোদিত ছুটিতে আছেন।'
                  )
                : tx(
                    language,
                    'No absent person matches your search filter.',
                    'আপনার অনুসন্ধানের সাথে মিলে এমন কেউ পাওয়া যায়নি।'
                  )}
            </div>
          ) : (
            <div className="divide-y divide-[#E4E6EB]">
              {filteredAbsenceList.slice(0, visibleAbsentCount).map((entry) => (
                <div
                  key={entry.key}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[#F7F8FA] transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openEntityProfile(
                            entry.kind === 'staff'
                              ? { kind: 'staff', staffId: entry.entityId }
                              : { kind: 'student', studentId: entry.entityId }
                          )
                        }
                        className="text-sm font-extrabold text-[#050505] hover:text-[#1877F2] text-left truncate max-w-full"
                      >
                        {entry.name}
                      </button>

                      {/* Prominent Red Consecutive Absence Counter Badge for >= 2 consecutive days */}
                      {entry.consecutiveAbsentDays >= 2 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-extrabold font-mono-num tabular-nums whitespace-nowrap shrink-0">
                          {isBn
                            ? `${fmtDigits(entry.consecutiveAbsentDays, 'bn')} দিন অনুপস্থিত`
                            : `${entry.consecutiveAbsentDays} Days Absent`}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#65676B] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="font-semibold text-[#050505]">
                        {entry.kind === 'staff'
                          ? tx(language, 'Teacher/Staff', 'শিক্ষক/কর্মচারী')
                          : tx(language, 'Student', 'শিক্ষার্থী')}
                      </span>
                      <span>·</span>
                      <span>{entry.subtitle}</span>
                      <span>·</span>
                      <span className="text-rose-700 font-medium">
                        {isBn ? entry.reasonBn : entry.reasonEn}
                      </span>
                    </p>
                  </div>

                  {/* Mobile Number + Direct One-Tap Call Action */}
                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    <span className="text-xs font-mono-num tabular-nums font-bold text-[#050505]">
                      {entry.phoneDisplay || tx(language, 'No phone', 'নম্বর নেই')}
                    </span>
                    {entry.telHref ? (
                      <a
                        href={entry.telHref}
                        className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 shrink-0" />
                        {tx(language, 'Call', 'কল করুন')}
                      </a>
                    ) : (
                      <span className="min-h-[40px] px-3 rounded-xl bg-[#F0F2F5] text-[#8A8D91] text-xs font-bold inline-flex items-center whitespace-nowrap shrink-0">
                        {tx(language, 'No Phone', 'ফোন নেই')}
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {filteredAbsenceList.length > visibleAbsentCount && (
                <div className="p-3 flex justify-center bg-[#F7F8FA]">
                  <button
                    type="button"
                    onClick={() => setVisibleAbsentCount((prev) => prev + 25)}
                    className="min-h-[38px] px-5 rounded-xl bg-white hover:bg-[#E7F3FF] border border-[#CED0D4] text-xs font-bold text-[#1877F2] transition-colors"
                  >
                    {tx(
                      language,
                      `Load More (${filteredAbsenceList.length - visibleAbsentCount} remaining)`,
                      `আরও দেখুন (${fmtNum(filteredAbsenceList.length - visibleAbsentCount)} জন বাকি)`
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
