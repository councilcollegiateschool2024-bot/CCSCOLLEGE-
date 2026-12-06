import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  GraduationCap,
  Phone,
  Search,
  UserCheck,
  UserMinus,
  UserX,
  Users,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeRole, tx } from '../lib/i18n';
import {
  compareRollAsc,
  formatDateDMY,
  formatDaysHoursMinutes,
  formatHoursMinutes,
  getCurrentHHMM,
  getTodayISO,
  isUserAssignedClassTeacherForClass,
  parseTimeToMinutes,
  resolveAssignedClassTeacher,
  sanitizeTelHref,
  sortPersonnelHeadteacherFirst,
} from '../lib/utils';
import {
  computePersonAttendanceStats,
  evaluateTeacherPerformance,
  findLinkedUserForStaff,
  getPerformanceTierBadgeClass,
} from '../lib/performance';
import { CLASS_LIST, type AttendanceRecord, type LeaveRecord, type SchoolSettings } from '../types';

type ReportPeriod = 'daily' | 'monthly' | 'yearly';
type ReportCategory = 'teacher' | 'student';
type ReportBrowseMode = 'calendar' | 'directory';

/**
 * Classifies an attendance record strictly by check-in time vs school time rules:
 * - On Time (present): inTime <= lateThresholdTime (or authorized Bypass Present)
 * - Late (late): lateThresholdTime < inTime <= attendanceCutoffTime
 * - Absent (absent): inTime > attendanceCutoffTime (without Bypass Present) or explicitly absent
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
    const lateThresholdMin = parseTimeToMinutes(settings.lateThresholdTime || '08:30') ?? 8 * 60 + 30;
    const cutoffMin = parseTimeToMinutes(settings.attendanceCutoffTime || '10:00') ?? 10 * 60;
    const cutoffEnabled = settings.attendanceCutoffEnabled !== false;
    if (cutoffEnabled && inMin > cutoffMin) return 'absent';
    if (inMin > lateThresholdMin) return 'late';
    return 'present';
  }
  return rec.status;
}

function isFridayISO(dateISO: string): boolean {
  const dt = new Date(`${dateISO}T00:00:00`);
  return !Number.isNaN(dt.getTime()) && dt.getDay() === 5;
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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function enumerateDatesBetween(startISO: string, endISO: string, maxDays = 400): string[] {
  if (!startISO) return [];
  const start = new Date(`${startISO}T00:00:00`);
  const end = new Date(`${endISO || startISO}T00:00:00`);
  if (Number.isNaN(start.getTime())) return [];
  const safeEnd = Number.isNaN(end.getTime()) || end < start ? start : end;
  const dates: string[] = [];
  const cur = new Date(start.getTime());
  let count = 0;
  while (cur <= safeEnd && count < maxDays) {
    dates.push(`${cur.getFullYear()}-${pad2(cur.getMonth() + 1)}-${pad2(cur.getDate())}`);
    cur.setDate(cur.getDate() + 1);
    count += 1;
  }
  return dates;
}

function getLeaveMinutesForSingleDay(
  leave: LeaveRecord,
  totalOverlapDays: number,
  minutesPerSchoolDay: number
): number {
  if (leave.leaveMode === 'hourly') {
    const totalHours = Number(leave.hours) || 0;
    return Math.max(0, Math.round((totalHours * 60) / Math.max(1, totalOverlapDays)));
  }
  if (leave.leaveMode === 'half_day') {
    return Math.round(minutesPerSchoolDay / 2);
  }
  return minutesPerSchoolDay;
}

interface StaffDurationSummary {
  key: string;
  staffId?: string;
  name: string;
  roleLabel: string;
  presentDays: number;
  lateDays: number;
  absenceLeaveMinutes: number;
  absentCount: number;
  leaveCount: number;
}

interface DayDetailsItem {
  id: string;
  entityId?: string;
  name: string;
  subtitle: string;
  targetType: 'student' | 'staff';
  status: 'present' | 'late' | 'absent' | 'leave';
  inTime?: string;
  outTime?: string;
  absenceLeaveMinutes: number;
  source: 'attendance' | 'leave' | 'auto_absent';
  autoAbsentReason?: 'cutoff_missed' | 'after_cutoff_checkin';
  isBypassPresent?: boolean;
  bypassReason?: string;
  bypassMarkedByName?: string;
  className?: string;
  phone?: string;
}

export const HomeAttendanceReportSection: React.FC = () => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    language,
    linkedStudent,
    settings,
    attendance,
    leaves,
    staff,
    students,
    users,
    results,
    notices,
    openEntityProfile,
  } = useSchool();
  const isBn = language === 'bn';
  const isStudent = effectiveRole === 'student';
  const todayISO = getTodayISO();

  const isLeadershipCaller =
    effectiveRole === 'admin' ||
    effectiveRole === 'headteacher' ||
    effectiveRole === 'assistant_headteacher';

  const canCallAbsentPerson = (targetType: 'student' | 'staff', className?: string): boolean => {
    if (isLeadershipCaller) return true;
    if (targetType === 'student' && effectiveRole === 'teacher') {
      return isUserAssignedClassTeacherForClass(
        settings,
        className,
        authUser?.uid,
        currentProfile,
        staff
      );
    }
    return false;
  };

  const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const [category, setCategory] = useState<ReportCategory>(isStudent ? 'student' : 'teacher');
  const [browseMode, setBrowseMode] = useState<ReportBrowseMode>('calendar');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [selectedStudentClass, setSelectedStudentClass] = useState<string>(CLASS_LIST[0]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [listSearch, setListSearch] = useState<string>('');

  const [selectedDate, setSelectedDate] = useState<string>(todayISO);
  const [selectedMonth, setSelectedMonth] = useState<string>(todayISO.slice(0, 7)); // YYYY-MM
  const [selectedYear, setSelectedYear] = useState<string>(todayISO.slice(0, 4)); // YYYY
  const [calendarClickedDate, setCalendarClickedDate] = useState<string>(todayISO);
  const [liveHHMM, setLiveHHMM] = useState<string>(() => getCurrentHHMM());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveHHMM(getCurrentHHMM());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const cutoffEnabled = settings.attendanceCutoffEnabled !== false;
  const startTimeStr = settings.attendanceStartTime || '08:00';
  const lateThresholdStr = settings.lateThresholdTime || '08:30';
  const cutoffTimeStr = settings.attendanceCutoffTime || '10:00';
  const cutoffMinutes = parseTimeToMinutes(cutoffTimeStr) ?? 10 * 60;
  const liveNowMinutes = parseTimeToMinutes(liveHHMM) ?? 9 * 60;
  const isTodayPastCutoff = cutoffEnabled && liveNowMinutes > cutoffMinutes;

  // Track all dates on which the school recorded any attendance (so holidays aren't falsely marked absent)
  const schoolActiveDates = useMemo(() => {
    const set = new Set<string>();
    for (const rec of attendance) {
      if (rec.date) set.add(rec.date);
    }
    return set;
  }, [attendance]);

  const fmtNum = (n: number | string) => fmtDigits(n, language);

  // Ordered teachers & staff (Headteacher first)
  const orderedStaff = useMemo(() => sortPersonnelHeadteacherFirst(staff), [staff]);

  // Students in the selected class sorted strictly by Roll Number ascending
  const classStudentsSorted = useMemo(() => {
    return students
      .filter((s) => s.status !== 'alumni' && s.className === selectedStudentClass)
      .sort(
        (a, b) =>
          compareRollAsc(a.rollNumber, b.rollNumber) || a.fullName.localeCompare(b.fullName)
      );
  }, [selectedStudentClass, students]);

  const filteredTeachersList = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return orderedStaff;
    return orderedStaff.filter((m) =>
      [m.fullName, m.fullNameBn, m.designation, m.roleType, m.normalizedPhone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [listSearch, orderedStaff]);

  const filteredClassStudentsList = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return classStudentsSorted;
    return classStudentsSorted.filter((s) =>
      [s.fullName, s.fullNameBn, s.rollNumber, s.guardianName, s.normalizedPhone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [classStudentsSorted, listSearch]);

  const activeTeacher = useMemo(
    () =>
      selectedTeacherId ? orderedStaff.find((m) => m.id === selectedTeacherId) || null : null,
    [orderedStaff, selectedTeacherId]
  );

  const activeTeacherMatchedUserIds = useMemo(() => {
    if (!activeTeacher) return new Set<string>();
    const ids = new Set<string>([activeTeacher.id]);
    if (activeTeacher.ownerId) ids.add(activeTeacher.ownerId);
    for (const u of users) {
      if (
        (activeTeacher.normalizedPhone && u.normalizedPhone === activeTeacher.normalizedPhone) ||
        u.fullName.trim().toLowerCase() === activeTeacher.fullName.trim().toLowerCase()
      ) {
        ids.add(u.uid);
        ids.add(u.id);
      }
    }
    return ids;
  }, [activeTeacher, users]);

  const activeStudent = useMemo(
    () =>
      selectedStudentId
        ? classStudentsSorted.find((s) => s.id === selectedStudentId) || null
        : null,
    [classStudentsSorted, selectedStudentId]
  );

  const isIndividualSelected =
    isStudent || (category === 'teacher' ? Boolean(activeTeacher) : Boolean(activeStudent));
  const showCalendarReportView = isStudent || browseMode === 'calendar' || isIndividualSelected;

  // School scheduled daily duration (e.g. 08:00 to 14:00 = 360 mins = 6 hours)
  const minutesPerSchoolDay = useMemo(() => {
    const startM = parseTimeToMinutes(settings.attendanceStartTime || '08:00');
    const outM = parseTimeToMinutes(settings.standardOutTime || '14:00');
    if (startM !== null && outM !== null && outM > startM) {
      return outM - startM;
    }
    return 360;
  }, [settings.attendanceStartTime, settings.standardOutTime]);

  // Cascading-dropdown filtered attendance records
  const scopedAttendance = useMemo(() => {
    if (isStudent) {
      if (!linkedStudent) return [];
      return attendance.filter(
        (a) => a.targetType === 'student' && a.targetId === linkedStudent.id
      );
    }

    if (category === 'teacher') {
      const staffAtt = attendance.filter((a) => a.targetType === 'staff');
      if (!activeTeacher) return staffAtt;
      const targetNameLower = activeTeacher.fullName.trim().toLowerCase();
      return staffAtt.filter(
        (a) =>
          activeTeacherMatchedUserIds.has(a.targetId) ||
          a.targetName.trim().toLowerCase() === targetNameLower
      );
    }

    // Category === 'student'
    const studentAtt = attendance.filter((a) => a.targetType === 'student');
    if (activeStudent) {
      return studentAtt.filter((a) => a.targetId === activeStudent.id);
    }
    const classStudentIds = new Set(classStudentsSorted.map((s) => s.id));
    return studentAtt.filter(
      (a) => a.className === selectedStudentClass || classStudentIds.has(a.targetId)
    );
  }, [
    activeStudent,
    activeTeacher,
    activeTeacherMatchedUserIds,
    attendance,
    category,
    classStudentsSorted,
    isStudent,
    linkedStudent,
    selectedStudentClass,
  ]);

  // Approved staff/teacher leaves (scoped to selected teacher when Teacher category is active)
  const approvedStaffLeaves = useMemo(() => {
    if (isStudent || category === 'student') return [];
    const approved = leaves.filter((l) => l.status === 'approved');
    if (!activeTeacher) return approved;
    const targetNameLower = activeTeacher.fullName.trim().toLowerCase();
    return approved.filter(
      (l) =>
        activeTeacherMatchedUserIds.has(l.applicantId) ||
        l.applicantName.trim().toLowerCase() === targetNameLower
    );
  }, [activeTeacher, activeTeacherMatchedUserIds, category, isStudent, leaves]);

  // Match helper for currently active Daily / Monthly / Yearly window
  const matchesActivePeriod = (dateISO: string): boolean => {
    if (!dateISO) return false;
    if (period === 'daily') return dateISO === selectedDate;
    if (period === 'monthly') return dateISO.startsWith(selectedMonth);
    return dateISO.startsWith(selectedYear);
  };

  // Period-filtered attendance entries
  const periodAttendance = useMemo(
    () => scopedAttendance.filter((a) => matchesActivePeriod(a.date)),
    [scopedAttendance, period, selectedDate, selectedMonth, selectedYear]
  );

  // Bypass Present records within the active period for transparent reporting
  const bypassPresentRecords = useMemo(
    () =>
      periodAttendance
        .filter((a) => Boolean(a.isBypassPresent))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [periodAttendance]
  );

  // Build deduplicated approved leave date entries for the active period
  const periodLeaveDayEntries = useMemo(() => {
    const existingStaffLeaveKeys = new Set<string>();
    periodAttendance.forEach((a) => {
      if (a.targetType === 'staff' && (a.status === 'leave' || a.status === 'absent')) {
        existingStaffLeaveKeys.add(`${a.targetId}|${a.date}`);
        existingStaffLeaveKeys.add(`${a.targetName.toLowerCase()}|${a.date}`);
      }
    });

    const entries: Array<{
      date: string;
      personKey: string;
      personName: string;
      roleLabel: string;
      minutes: number;
      leave: LeaveRecord;
    }> = [];

    for (const lv of approvedStaffLeaves) {
      const allDays = enumerateDatesBetween(lv.startDate, lv.endDate || lv.startDate);
      const totalDaysCount = Math.max(1, allDays.length);
      for (const d of allDays) {
        if (!matchesActivePeriod(d)) continue;
        const matchedStaff = staff.find(
          (m) =>
            m.id === lv.applicantId ||
            m.ownerId === lv.applicantId ||
            m.fullName.trim().toLowerCase() === lv.applicantName.trim().toLowerCase()
        );
        const personKey = matchedStaff?.id || lv.applicantId || lv.applicantName.toLowerCase();
        if (
          existingStaffLeaveKeys.has(`${personKey}|${d}`) ||
          existingStaffLeaveKeys.has(`${lv.applicantName.toLowerCase()}|${d}`)
        ) {
          continue;
        }
        entries.push({
          date: d,
          personKey,
          personName:
            matchedStaff && isBn
              ? matchedStaff.fullNameBn || matchedStaff.fullName
              : matchedStaff?.fullName || lv.applicantName,
          roleLabel: matchedStaff?.designation || localizeRole(lv.applicantRole, language),
          minutes: getLeaveMinutesForSingleDay(lv, totalDaysCount, minutesPerSchoolDay),
          leave: lv,
        });
      }
    }
    return entries;
  }, [
    approvedStaffLeaves,
    isBn,
    language,
    minutesPerSchoolDay,
    period,
    periodAttendance,
    selectedDate,
    selectedMonth,
    selectedYear,
    staff,
  ]);

  // Target roster for current scope (used for cutoff-time Auto-Absent calculation)
  const scopedRoster = useMemo(() => {
    if (isStudent) {
      return linkedStudent
        ? [{ kind: 'student' as const, student: linkedStudent }]
        : [];
    }
    if (category === 'teacher') {
      const list = activeTeacher
        ? [activeTeacher]
        : orderedStaff.filter((m) => m.status !== 'inactive');
      return list.map((member) => ({ kind: 'staff' as const, member }));
    }
    const list = activeStudent ? [activeStudent] : classStudentsSorted;
    return list.map((student) => ({ kind: 'student' as const, student }));
  }, [activeStudent, activeTeacher, category, classStudentsSorted, isStudent, linkedStudent, orderedStaff]);

  // Helper: should missing check-ins on dateISO be automatically counted as Absent?
  const shouldAutoMarkAbsentOnDate = (dateISO: string): boolean => {
    if (!dateISO || dateISO > todayISO) return false;
    if (dateISO === todayISO) {
      return !isFridayISO(dateISO) && isTodayPastCutoff;
    }
    // Past date: auto-mark missing check-ins as absent whenever school recorded attendance on that date
    return schoolActiveDates.has(dateISO);
  };

  // Helper: check if a staff member has approved leave covering dateISO
  const hasApprovedStaffLeaveOnDate = (
    memberId: string,
    ownerId: string | undefined,
    fullNameLower: string,
    dateISO: string
  ): boolean => {
    return approvedStaffLeaves.some((lv) => {
      const matchesPerson =
        lv.applicantId === memberId ||
        (ownerId && lv.applicantId === ownerId) ||
        lv.applicantName.trim().toLowerCase() === fullNameLower;
      if (!matchesPerson) return false;
      const end = lv.endDate || lv.startDate;
      return dateISO >= lv.startDate && dateISO <= end;
    });
  };

  // Auto-absent count across the active Daily/Monthly/Yearly window for anyone in scopedRoster
  // who failed to check in on an active school day or today after cutoff time
  const periodAutoAbsentCount = useMemo(() => {
    if (scopedRoster.length === 0) return 0;
    const candidateDates = new Set<string>();
    for (const d of schoolActiveDates) {
      if (matchesActivePeriod(d) && d <= todayISO) candidateDates.add(d);
    }
    if (matchesActivePeriod(todayISO) && shouldAutoMarkAbsentOnDate(todayISO)) {
      candidateDates.add(todayISO);
    }

    let missingCount = 0;
    for (const d of candidateDates) {
      if (!shouldAutoMarkAbsentOnDate(d)) continue;
      const dayRecs = periodAttendance.filter((r) => r.date === d);
      for (const target of scopedRoster) {
        if (target.kind === 'student') {
          const stu = target.student;
          const hasRec = dayRecs.some(
            (r) => r.targetType === 'student' && r.targetId === stu.id
          );
          if (!hasRec) missingCount += 1;
        } else {
          const m = target.member;
          const nameLower = m.fullName.trim().toLowerCase();
          const hasRec = dayRecs.some(
            (r) =>
              r.targetType === 'staff' &&
              (r.targetId === m.id ||
                (m.ownerId && r.targetId === m.ownerId) ||
                r.targetName.trim().toLowerCase() === nameLower)
          );
          if (hasRec) continue;
          if (hasApprovedStaffLeaveOnDate(m.id, m.ownerId, nameLower, d)) continue;
          missingCount += 1;
        }
      }
    }
    return missingCount;
  }, [
    approvedStaffLeaves,
    isTodayPastCutoff,
    period,
    periodAttendance,
    schoolActiveDates,
    scopedRoster,
    selectedDate,
    selectedMonth,
    selectedYear,
    todayISO,
  ]);

  // Overall KPI counts for the active period using strict On-Time / Late / Cutoff-Absent classification
  const kpiSummary = useMemo(() => {
    let rightTime = 0;
    let late = 0;
    let absent = periodAutoAbsentCount;
    let leave = periodLeaveDayEntries.length;

    for (const rec of periodAttendance) {
      const effectiveStatus = classifyAttendanceByTime(rec, settings);
      if (effectiveStatus === 'present') rightTime += 1;
      else if (effectiveStatus === 'late') late += 1;
      else if (effectiveStatus === 'absent') absent += 1;
      else if (effectiveStatus === 'leave') leave += 1;
    }

    const present = rightTime + late;
    return {
      rightTime,
      present,
      late,
      absent,
      leave,
      total: present + absent + leave,
    };
  }, [periodAttendance, periodAutoAbsentCount, periodLeaveDayEntries.length, settings]);

  // Teacher & Staff Attendance + Absence/Leave Duration Breakdown (NO overtime / extra work)
  const staffWorkBreakdown = useMemo(() => {
    if (isStudent || category === 'student') {
      return {
        totalAttendedDays: 0,
        totalAbsenceLeaveMinutes: 0,
        rows: [] as StaffDurationSummary[],
      };
    }

    const map = new Map<string, StaffDurationSummary>();
    const ensureRow = (
      key: string,
      name: string,
      roleLabel: string,
      staffId?: string
    ): StaffDurationSummary => {
      const existing = map.get(key);
      if (existing) {
        if (!existing.staffId && staffId) existing.staffId = staffId;
        return existing;
      }
      const created: StaffDurationSummary = {
        key,
        staffId,
        name,
        roleLabel,
        presentDays: 0,
        lateDays: 0,
        absenceLeaveMinutes: 0,
        absentCount: 0,
        leaveCount: 0,
      };
      map.set(key, created);
      return created;
    };

    for (const rec of periodAttendance) {
      if (rec.targetType !== 'staff') continue;
      const matched = staff.find(
        (m) =>
          m.id === rec.targetId ||
          m.ownerId === rec.targetId ||
          m.fullName.trim().toLowerCase() === rec.targetName.trim().toLowerCase()
      );
      const displayName =
        matched && isBn
          ? matched.fullNameBn || matched.fullName
          : matched?.fullName || rec.targetName;
      const row = ensureRow(
        matched?.id || rec.targetId || rec.targetName.toLowerCase(),
        displayName,
        matched?.designation || localizeRole(rec.roleType || 'teacher', language),
        matched?.id || rec.targetId
      );
      const effectiveStatus = classifyAttendanceByTime(rec, settings);
      if (effectiveStatus === 'present') row.presentDays += 1;
      if (effectiveStatus === 'late') row.lateDays += 1;
      if (effectiveStatus === 'absent') {
        row.absentCount += 1;
        row.absenceLeaveMinutes += minutesPerSchoolDay;
      }
      if (effectiveStatus === 'leave') {
        row.leaveCount += 1;
        row.absenceLeaveMinutes += minutesPerSchoolDay;
      }
    }

    for (const lvDay of periodLeaveDayEntries) {
      const row = ensureRow(
        lvDay.personKey,
        lvDay.personName,
        lvDay.roleLabel,
        lvDay.personKey
      );
      row.leaveCount += 1;
      row.absenceLeaveMinutes += lvDay.minutes;
    }

    const rows = Array.from(map.values()).sort(
      (a, b) =>
        b.presentDays + b.lateDays - (a.presentDays + a.lateDays) ||
        a.name.localeCompare(b.name)
    );

    const totalAttendedDays = rows.reduce((sum, r) => sum + r.presentDays + r.lateDays, 0);
    const totalAbsenceLeaveMinutes = rows.reduce((sum, r) => sum + r.absenceLeaveMinutes, 0);

    return { totalAttendedDays, totalAbsenceLeaveMinutes, rows };
  }, [
    category,
    isBn,
    isStudent,
    language,
    minutesPerSchoolDay,
    periodAttendance,
    periodLeaveDayEntries,
    staff,
  ]);

  // Monthly Calendar month/year derived from selectedMonth (YYYY-MM)
  const [calYear, calMonthIndex] = useMemo(() => {
    const parts = selectedMonth.split('-').map(Number);
    const y = parts[0] || Number(todayISO.slice(0, 4));
    const m = (parts[1] || Number(todayISO.slice(5, 7))) - 1;
    return [y, Math.max(0, Math.min(11, m))];
  }, [selectedMonth, todayISO]);

  // Build per-date status summary & click-to-inspect items for the visible calendar month
  const monthCalendarData = useMemo(() => {
    const monthPrefix = `${calYear}-${pad2(calMonthIndex + 1)}`;
    const byDate = new Map<
      string,
      {
        rightTime: number;
        present: number;
        late: number;
        absent: number;
        leave: number;
        items: DayDetailsItem[];
      }
    >();

    const ensureDay = (d: string) => {
      let bucket = byDate.get(d);
      if (!bucket) {
        bucket = { rightTime: 0, present: 0, late: 0, absent: 0, leave: 0, items: [] };
        byDate.set(d, bucket);
      }
      return bucket;
    };

    const staffLeaveSeen = new Set<string>();
    const coveredByDate = new Map<string, Set<string>>();
    const markCovered = (d: string, id: string) => {
      let set = coveredByDate.get(d);
      if (!set) {
        set = new Set<string>();
        coveredByDate.set(d, set);
      }
      set.add(id);
    };

    for (const rec of scopedAttendance) {
      if (!rec.date || !rec.date.startsWith(monthPrefix)) continue;
      const day = ensureDay(rec.date);
      const effectiveStatus = classifyAttendanceByTime(rec, settings);
      const inMin = parseTimeToMinutes(rec.inTime || '');
      const afterCutoffCheckin =
        effectiveStatus === 'absent' &&
        rec.status !== 'absent' &&
        inMin !== null &&
        cutoffEnabled &&
        inMin > cutoffMinutes;

      if (effectiveStatus === 'present') {
        day.rightTime += 1;
        day.present += 1;
      } else if (effectiveStatus === 'late') {
        day.late += 1;
        day.present += 1;
      } else if (effectiveStatus === 'absent') {
        day.absent += 1;
      } else if (effectiveStatus === 'leave') {
        day.leave += 1;
      }

      if (rec.targetType === 'staff' && (effectiveStatus === 'leave' || effectiveStatus === 'absent')) {
        staffLeaveSeen.add(`${rec.targetId}|${rec.date}`);
        staffLeaveSeen.add(`${rec.targetName.toLowerCase()}|${rec.date}`);
      }

      const absenceLeaveMinutes =
        rec.targetType === 'staff' && (effectiveStatus === 'absent' || effectiveStatus === 'leave')
          ? minutesPerSchoolDay
          : 0;

      const matchedStu =
        rec.targetType === 'student' ? students.find((s) => s.id === rec.targetId) : undefined;
      const matchedStf =
        rec.targetType === 'staff'
          ? staff.find(
              (m) =>
                m.id === rec.targetId ||
                m.ownerId === rec.targetId ||
                m.fullName.trim().toLowerCase() === rec.targetName.trim().toLowerCase()
            )
          : undefined;

      if (rec.targetType === 'student') {
        markCovered(rec.date, `stu:${matchedStu?.id || rec.targetId}`);
      } else {
        markCovered(rec.date, `stf:${matchedStf?.id || rec.targetId}`);
        if (matchedStf?.ownerId) markCovered(rec.date, `stf:${matchedStf.ownerId}`);
        markCovered(rec.date, `stf_name:${(matchedStf?.fullName || rec.targetName).trim().toLowerCase()}`);
      }

      const itemDisplayName =
        rec.targetType === 'student'
          ? isBn
            ? matchedStu?.fullNameBn || matchedStu?.fullName || rec.targetName
            : matchedStu?.fullName || rec.targetName
          : isBn
            ? matchedStf?.fullNameBn || matchedStf?.fullName || rec.targetName
            : matchedStf?.fullName || rec.targetName;

      const itemSubtitle =
        rec.targetType === 'student'
          ? `${localizeClassName(rec.className || matchedStu?.className || '', language)}${
              rec.rollNumber || matchedStu?.rollNumber
                ? ` · ${tx(language, 'Roll', 'রোল')} ${fmtNum(rec.rollNumber || matchedStu?.rollNumber || '')}`
                : ''
            }`
          : matchedStf?.designation || localizeRole(rec.roleType || 'teacher', language);

      const itemPhone =
        rec.targetType === 'student'
          ? matchedStu?.normalizedPhone || matchedStu?.phoneNumber || ''
          : matchedStf?.normalizedPhone || matchedStf?.phoneNumber || '';

      day.items.push({
        id: rec.id,
        entityId:
          rec.targetType === 'student'
            ? matchedStu?.id || rec.targetId
            : matchedStf?.id || rec.targetId,
        name: itemDisplayName,
        subtitle: itemSubtitle,
        targetType: rec.targetType,
        status: effectiveStatus,
        inTime: rec.inTime,
        outTime: rec.outTime,
        absenceLeaveMinutes,
        source: 'attendance',
        autoAbsentReason: afterCutoffCheckin ? 'after_cutoff_checkin' : undefined,
        isBypassPresent: Boolean(rec.isBypassPresent),
        bypassReason: rec.bypassReason,
        bypassMarkedByName: rec.bypassMarkedByName,
        className: rec.className || matchedStu?.className,
        phone: itemPhone,
      });
    }

    for (const lv of approvedStaffLeaves) {
      const days = enumerateDatesBetween(lv.startDate, lv.endDate || lv.startDate);
      const totalCount = Math.max(1, days.length);
      for (const d of days) {
        if (!d.startsWith(monthPrefix)) continue;
        const matchedStaff = staff.find(
          (m) =>
            m.id === lv.applicantId ||
            m.ownerId === lv.applicantId ||
            m.fullName.trim().toLowerCase() === lv.applicantName.trim().toLowerCase()
        );
        const key = matchedStaff?.id || lv.applicantId || lv.applicantName.toLowerCase();
        if (
          staffLeaveSeen.has(`${key}|${d}`) ||
          staffLeaveSeen.has(`${lv.applicantName.toLowerCase()}|${d}`)
        ) {
          continue;
        }
        markCovered(d, `stf:${key}`);
        markCovered(d, `stf_name:${(matchedStaff?.fullName || lv.applicantName).trim().toLowerCase()}`);

        const day = ensureDay(d);
        day.leave += 1;
        const leaveModeLabel =
          lv.leaveMode === 'hourly'
            ? `${fmtNum(lv.hours)} ${tx(language, 'hrs Leave', 'ঘণ্টা ছুটি')}`
            : lv.leaveMode === 'half_day'
              ? tx(language, 'Half-Day Leave', 'অর্ধ-দিবস ছুটি')
              : tx(language, 'Approved Leave', 'অনুমোদিত ছুটি');
        day.items.push({
          id: `${lv.id}_${d}`,
          entityId: matchedStaff?.id || lv.applicantId,
          name:
            matchedStaff && isBn
              ? matchedStaff.fullNameBn || matchedStaff.fullName
              : matchedStaff?.fullName || lv.applicantName,
          subtitle: `${matchedStaff?.designation || localizeRole(lv.applicantRole, language)} · ${leaveModeLabel}`,
          targetType: 'staff',
          status: 'leave',
          absenceLeaveMinutes: getLeaveMinutesForSingleDay(lv, totalCount, minutesPerSchoolDay),
          source: 'leave',
        });
      }
    }

    // Auto-Absent synthesis: on any active school day in this month (and Today once past cutoff time),
    // every person in scopedRoster without a check-in or approved leave is marked Absent (Red).
    const daysInMonth = new Date(calYear, calMonthIndex + 1, 0).getDate();
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const dateISO = `${monthPrefix}-${pad2(dayNum)}`;
      if (!shouldAutoMarkAbsentOnDate(dateISO)) continue;
      const covered = coveredByDate.get(dateISO) || new Set<string>();

      for (const target of scopedRoster) {
        if (target.kind === 'student') {
          const stu = target.student;
          if (covered.has(`stu:${stu.id}`)) continue;
          const day = ensureDay(dateISO);
          day.absent += 1;
          day.items.push({
            id: `auto_abs_stu_${stu.id}_${dateISO}`,
            entityId: stu.id,
            name: isBn ? stu.fullNameBn || stu.fullName : stu.fullName,
            subtitle: `${localizeClassName(stu.className, language)} · ${tx(language, 'Roll', 'রোল')} ${fmtNum(stu.rollNumber)}`,
            targetType: 'student',
            status: 'absent',
            absenceLeaveMinutes: 0,
            source: 'auto_absent',
            autoAbsentReason: 'cutoff_missed',
            className: stu.className,
            phone: stu.normalizedPhone || stu.phoneNumber || '',
          });
        } else {
          const member = target.member;
          const nameLower = member.fullName.trim().toLowerCase();
          if (
            covered.has(`stf:${member.id}`) ||
            (member.ownerId && covered.has(`stf:${member.ownerId}`)) ||
            covered.has(`stf_name:${nameLower}`)
          ) {
            continue;
          }
          if (hasApprovedStaffLeaveOnDate(member.id, member.ownerId, nameLower, dateISO)) {
            continue;
          }
          const day = ensureDay(dateISO);
          day.absent += 1;
          day.items.push({
            id: `auto_abs_stf_${member.id}_${dateISO}`,
            entityId: member.id,
            name: isBn ? member.fullNameBn || member.fullName : member.fullName,
            subtitle: member.designation || localizeRole(member.roleType, language),
            targetType: 'staff',
            status: 'absent',
            absenceLeaveMinutes: minutesPerSchoolDay,
            source: 'auto_absent',
            autoAbsentReason: 'cutoff_missed',
            phone: member.normalizedPhone || member.phoneNumber || '',
          });
        }
      }
    }

    return byDate;
  }, [
    approvedStaffLeaves,
    calMonthIndex,
    calYear,
    cutoffEnabled,
    cutoffMinutes,
    isBn,
    isTodayPastCutoff,
    language,
    minutesPerSchoolDay,
    schoolActiveDates,
    scopedAttendance,
    scopedRoster,
    settings,
    staff,
    students,
    todayISO,
  ]);

  // Build calendar grid cells
  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(calYear, calMonthIndex, 1).getDay();
    const daysInMonth = new Date(calYear, calMonthIndex + 1, 0).getDate();
    const cells: Array<{ dateISO: string | null; dayNumber: number | null }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ dateISO: null, dayNumber: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateISO: `${calYear}-${pad2(calMonthIndex + 1)}-${pad2(d)}`,
        dayNumber: d,
      });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ dateISO: null, dayNumber: null });
    }
    return cells;
  }, [calMonthIndex, calYear]);

  const shiftMonth = (delta: number) => {
    const next = new Date(calYear, calMonthIndex + delta, 1);
    const nextMonthStr = `${next.getFullYear()}-${pad2(next.getMonth() + 1)}`;
    setSelectedMonth(nextMonthStr);
    setSelectedYear(String(next.getFullYear()));
    setCalendarClickedDate(`${nextMonthStr}-01`);
  };

  const shiftPeriod = (delta: number) => {
    if (period === 'daily') {
      const dt = new Date(`${selectedDate}T00:00:00`);
      dt.setDate(dt.getDate() + delta);
      const nextDate = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
      setSelectedDate(nextDate);
      setSelectedMonth(nextDate.slice(0, 7));
      setSelectedYear(nextDate.slice(0, 4));
      setCalendarClickedDate(nextDate);
    } else if (period === 'monthly') {
      shiftMonth(delta);
    } else {
      const nextY = String(Number(selectedYear || todayISO.slice(0, 4)) + delta);
      setSelectedYear(nextY);
      setSelectedMonth(`${nextY}-${pad2(calMonthIndex + 1)}`);
    }
  };

  const clickedDayBucket = monthCalendarData.get(calendarClickedDate) || null;
  const activeAbsenceDate = period === 'daily' ? selectedDate : calendarClickedDate;

  const assignedClassTeacherForSelected = useMemo(
    () =>
      category === 'student'
        ? resolveAssignedClassTeacher(settings, selectedStudentClass, staff, users)
        : null,
    [category, selectedStudentClass, settings, staff, users]
  );

  // Build Daily Absence Report list for the active date (explicitly marked 'absent' OR not present/late/leave)
  const dailyAbsenceEntries = useMemo(() => {
    if (isStudent) return [];
    const entries: Array<{
      id: string;
      entityId: string;
      name: string;
      subtitle: string;
      targetType: 'student' | 'staff';
      className?: string;
      phone: string;
      markedAbsentExplicitly: boolean;
    }> = [];

    const dayRecs = attendance.filter((a) => a.date === activeAbsenceDate);

    if (category === 'student') {
      const targetStudents = activeStudent ? [activeStudent] : classStudentsSorted;
      for (const stu of targetStudents) {
        const rec = dayRecs.find((a) => a.targetType === 'student' && a.targetId === stu.id);
        const eff = rec ? classifyAttendanceByTime(rec, settings) : null;
        if (eff === 'present' || eff === 'late' || eff === 'leave') {
          continue;
        }
        const stuName = isBn ? stu.fullNameBn || stu.fullName : stu.fullName;
        const guardianTxt = stu.guardianName
          ? ` · ${tx(language, 'Guardian:', 'অভিভাবক:')} ${stu.guardianName}`
          : '';
        entries.push({
          id: `abs_stu_${stu.id}`,
          entityId: stu.id,
          name: stuName,
          subtitle: `${localizeClassName(stu.className, language)} · ${tx(language, 'Roll', 'রোল')} ${fmtNum(stu.rollNumber)}${guardianTxt}`,
          targetType: 'student',
          className: stu.className,
          phone: stu.normalizedPhone || stu.phoneNumber || '',
          markedAbsentExplicitly: eff === 'absent',
        });
      }
    } else {
      const targetStaff = activeTeacher ? [activeTeacher] : orderedStaff;
      for (const member of targetStaff) {
        if (member.status === 'inactive') continue;
        const memberNameLower = member.fullName.trim().toLowerCase();
        const rec = dayRecs.find(
          (a) =>
            a.targetType === 'staff' &&
            (a.targetId === member.id ||
              (member.ownerId && a.targetId === member.ownerId) ||
              a.targetName.trim().toLowerCase() === memberNameLower)
        );
        const eff = rec ? classifyAttendanceByTime(rec, settings) : null;
        if (eff === 'present' || eff === 'late' || eff === 'leave') {
          continue;
        }
        const onApprovedLeave = approvedStaffLeaves.some((lv) => {
          const matchesPerson =
            lv.applicantId === member.id ||
            (member.ownerId && lv.applicantId === member.ownerId) ||
            lv.applicantName.trim().toLowerCase() === memberNameLower;
          if (!matchesPerson) return false;
          const end = lv.endDate || lv.startDate;
          return activeAbsenceDate >= lv.startDate && activeAbsenceDate <= end;
        });
        if (onApprovedLeave) continue;

        const stfName = isBn ? member.fullNameBn || member.fullName : member.fullName;
        entries.push({
          id: `abs_stf_${member.id}`,
          entityId: member.id,
          name: stfName,
          subtitle: member.designation || localizeRole(member.roleType, language),
          targetType: 'staff',
          phone: member.normalizedPhone || member.phoneNumber || '',
          markedAbsentExplicitly: eff === 'absent',
        });
      }
    }
    return entries;
  }, [
    activeAbsenceDate,
    activeStudent,
    activeTeacher,
    approvedStaffLeaves,
    attendance,
    category,
    classStudentsSorted,
    isBn,
    isStudent,
    language,
    orderedStaff,
    settings,
  ]);
  const activePeriodLabel =
    period === 'daily'
      ? formatDateDMY(selectedDate, language)
      : period === 'monthly'
        ? `${(isBn ? MONTHS_BN : MONTHS_EN)[calMonthIndex]} ${fmtNum(calYear)}`
        : `${tx(language, 'Year', 'বছর')} ${fmtNum(selectedYear)}`;

  const activeFilterSummaryLabel = useMemo(() => {
    if (isStudent) {
      return linkedStudent
        ? isBn
          ? linkedStudent.fullNameBn || linkedStudent.fullName
          : linkedStudent.fullName
        : tx(language, 'My Attendance', 'আমার উপস্থিতি');
    }
    if (category === 'teacher') {
      if (!activeTeacher) {
        return tx(language, 'All Teachers & Staff', 'সকল শিক্ষক ও কর্মচারী');
      }
      return isBn ? activeTeacher.fullNameBn || activeTeacher.fullName : activeTeacher.fullName;
    }
    const clsText = localizeClassName(selectedStudentClass, language);
    if (!activeStudent) {
      return `${clsText} · ${tx(language, 'All Students', 'সকল শিক্ষার্থী')}`;
    }
    const stuName = isBn ? activeStudent.fullNameBn || activeStudent.fullName : activeStudent.fullName;
    return `${clsText} · ${tx(language, 'Roll', 'রোল')} ${fmtNum(activeStudent.rollNumber)} - ${stuName}`;
  }, [activeStudent, activeTeacher, category, isBn, isStudent, language, linkedStudent, selectedStudentClass]);

  const statusBadgeClass = (status: DayDetailsItem['status']) => {
    if (status === 'present') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    if (status === 'late') return 'bg-amber-100 text-amber-800 border-amber-200';
    if (status === 'absent') return 'bg-rose-100 text-rose-800 border-rose-200';
    return 'bg-sky-100 text-sky-800 border-sky-200';
  };

  const statusLabel = (status: DayDetailsItem['status']) => {
    if (isBn) {
      if (status === 'present') return 'সঠিক সময় (উপস্থিত)';
      if (status === 'late') return 'বিলম্ব (উপস্থিত)';
      if (status === 'absent') return 'অনুপস্থিত';
      return 'ছুটি';
    }
    if (status === 'present') return 'Right Time';
    if (status === 'late') return 'Late (Present)';
    if (status === 'absent') return 'Absent';
    return 'Leave';
  };

  return (
    <section className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
            <CalendarIcon className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-[#050505] leading-snug">
              {isStudent
                ? tx(language, 'My Attendance Report & Calendar', 'আমার উপস্থিতি রিপোর্ট ও ক্যালেন্ডার')
                : tx(language, 'Attendance Reports & Visual Calendar', 'উপস্থিতি রিপোর্ট ও ভিজ্যুয়াল ক্যালেন্ডার')}
            </h2>
            <p className="text-xs text-[#65676B]">
              {isStudent
                ? tx(
                    language,
                    'Daily, Monthly & Yearly personal attendance record',
                    'দৈনিক, মাসিক ও বার্ষিক ব্যক্তিগত উপস্থিতি বিবরণী'
                  )
                : tx(
                    language,
                    'Click any teacher or student name to view Daily, Monthly & Yearly attendance',
                    'যেকোনো শিক্ষক বা শিক্ষার্থীর নামে ক্লিক করে দৈনিক, মাসিক ও বার্ষিক উপস্থিতি দেখুন'
                  )}
            </p>
          </div>
        </div>

        {/* Category + Browse Mode Switchers for Non-student roles */}
        {!isStudent ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-[#F0F2F5] p-1 gap-1">
              <button
                type="button"
                onClick={() => {
                  setCategory('teacher');
                  setSelectedTeacherId('');
                  setListSearch('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
                  category === 'teacher'
                    ? 'bg-[#1877F2] text-white shadow-xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                {tx(language, 'Teacher Attendance', 'শিক্ষক উপস্থিতি')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCategory('student');
                  setSelectedStudentId('');
                  setListSearch('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
                  category === 'student'
                    ? 'bg-[#1877F2] text-white shadow-xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
                {tx(language, 'Student Attendance', 'শিক্ষার্থী উপস্থিতি')}
              </button>
            </div>

            <div className="inline-flex rounded-xl bg-[#F0F2F5] p-1 gap-1">
              <button
                type="button"
                onClick={() => {
                  setBrowseMode('calendar');
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
                  browseMode === 'calendar' && !isIndividualSelected
                    ? 'bg-[#0B3B8C] text-white shadow-xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" />
                {tx(language, 'Calendar', 'ক্যালেন্ডার')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedTeacherId('');
                  setSelectedStudentId('');
                  setBrowseMode('directory');
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
                  browseMode === 'directory' && !isIndividualSelected
                    ? 'bg-[#0B3B8C] text-white shadow-xs'
                    : 'text-[#65676B] hover:text-[#050505]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                {tx(language, 'By Person', 'ব্যক্তিগত তালিকা')}
              </button>
            </div>
          </div>
        ) : (
          <div className="inline-flex rounded-xl bg-[#F0F2F5] p-1 gap-1">
            {(['daily', 'monthly', 'yearly'] as ReportPeriod[]).map((p) => {
              const active = period === p;
              const label = isBn
                ? p === 'daily'
                  ? 'দৈনিক'
                  : p === 'monthly'
                    ? 'মাসিক'
                    : 'বার্ষিক'
                : p === 'daily'
                  ? 'Daily'
                  : p === 'monthly'
                    ? 'Monthly'
                    : 'Yearly';
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#1877F2] text-white shadow-xs'
                      : 'text-[#65676B] hover:text-[#050505]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* DIRECTORY VIEW: CLICKABLE NAME LIST VIEW (When "By Person" is active and no individual is selected) */}
      {!showCalendarReportView ? (
        <div className="p-4 space-y-3.5">
          {category === 'teacher' ? (
            <>
              {/* Teachers List Header + Search */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-sm font-extrabold text-[#050505]">
                    {tx(language, 'All Teachers & Staff', 'সকল শিক্ষক ও কর্মচারী')} (
                    {fmtNum(filteredTeachersList.length)})
                  </h3>
                  <p className="text-xs text-[#65676B]">
                    {tx(
                      language,
                      'Tap any name to open their Daily, Monthly & Yearly attendance report',
                      'দৈনিক, মাসিক ও বার্ষিক উপস্থিতি রিপোর্ট দেখতে যেকোনো নামে ট্যাপ করুন'
                    )}
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#65676B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={listSearch}
                    onChange={(e) => setListSearch(e.target.value)}
                    placeholder={tx(language, 'Search teacher name...', 'শিক্ষকের নাম খুঁজুন...')}
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#F0F2F5] text-xs font-medium text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </div>

              {filteredTeachersList.length === 0 ? (
                <div className="rounded-xl border border-[#E4E6EB] bg-[#FAFBFD] p-6 text-center text-xs text-[#65676B]">
                  {tx(language, 'No teachers found.', 'কোনো শিক্ষক পাওয়া যায়নি।')}
                </div>
              ) : (
                <div className="divide-y divide-[#E4E6EB] rounded-2xl border border-[#E4E6EB] bg-white overflow-hidden">
                  {filteredTeachersList.map((member) => {
                    const linkedUser = findLinkedUserForStaff(member, users);
                    const perf = evaluateTeacherPerformance({
                      staffMember: member,
                      linkedUser,
                      attendance,
                      leaves,
                      results,
                      notices,
                      settings,
                    });
                    const attStats = computePersonAttendanceStats(
                      attendance,
                      leaves,
                      'staff',
                      [member.id, linkedUser?.uid || ''].filter(Boolean)
                    );
                    const roleText = member.designation || localizeRole(member.roleType, language);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => {
                          setSelectedTeacherId(member.id);
                          setPeriod('monthly');
                        }}
                        className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8FA] transition-colors group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {member.avatarUrl ? (
                            <img
                              src={member.avatarUrl}
                              alt={member.fullName}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center font-extrabold text-sm shrink-0">
                              {(member.fullNameBn || member.fullName || 'T').charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-bold text-[#050505] group-hover:text-[#1877F2] transition-colors">
                                {member.fullNameBn || member.fullName}
                              </span>
                              {perf && (
                                <span
                                  className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-md ${getPerformanceTierBadgeClass(perf.tier)}`}
                                >
                                  {perf.bracketTitle}
                                </span>
                              )}
                            </div>
                            {member.fullNameBn && (
                              <p className="text-xs font-medium text-[#65676B] truncate">
                                {member.fullName}
                              </p>
                            )}
                            <p className="text-[11px] text-[#65676B] truncate">{roleText}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold font-mono-num ${
                              attStats.totalDays === 0
                                ? 'bg-slate-100 text-slate-600'
                                : attStats.presentPercent >= 80
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : attStats.presentPercent >= 60
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {fmtNum(attStats.presentPercent)}%
                          </span>
                          <ChevronRight className="w-4 h-4 text-[#65676B] group-hover:text-[#1877F2] group-hover:translate-x-0.5 transition-all" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Student Attendance Panel: Class Dropdown + Roll-Sorted Clickable Student List */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 bg-[#F7F8FA] p-3 rounded-xl border border-[#E4E6EB]">
                <div className="w-full sm:w-56">
                  <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                    {tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
                  </label>
                  <select
                    value={selectedStudentClass}
                    onChange={(e) => {
                      setSelectedStudentClass(e.target.value);
                      setSelectedStudentId('');
                    }}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    {CLASS_LIST.map((cls) => (
                      <option key={cls} value={cls}>
                        {localizeClassName(cls, language)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="w-3.5 h-3.5 text-[#65676B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={listSearch}
                    onChange={(e) => setListSearch(e.target.value)}
                    placeholder={tx(language, 'Search student name or roll...', 'নাম বা রোল দিয়ে খুঁজুন...')}
                    className="w-full h-10 pl-8 pr-3 rounded-xl bg-white border border-[#CED0D4] text-xs font-medium text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <p className="font-extrabold text-[#050505]">
                  {localizeClassName(selectedStudentClass, language)} ·{' '}
                  {tx(language, 'Students (Roll Order)', 'শিক্ষার্থী তালিকা (রোল ক্রমানুসারে)')} (
                  {fmtNum(filteredClassStudentsList.length)})
                </p>
                {assignedClassTeacherForSelected && (
                  <span className="text-[11px] font-semibold text-[#0B3B8C] bg-[#E7F3FF] px-2.5 py-0.5 rounded-lg">
                    {tx(language, 'Class Teacher:', 'শ্রেণি শিক্ষক:')}{' '}
                    {isBn
                      ? assignedClassTeacherForSelected.nameBn || assignedClassTeacherForSelected.name
                      : assignedClassTeacherForSelected.name}
                  </span>
                )}
              </div>

              {filteredClassStudentsList.length === 0 ? (
                <div className="rounded-xl border border-[#E4E6EB] bg-[#FAFBFD] p-6 text-center text-xs text-[#65676B]">
                  {tx(
                    language,
                    `No active students found in ${selectedStudentClass}.`,
                    `${localizeClassName(selectedStudentClass, 'bn')} শ্রেণিতে কোনো শিক্ষার্থী পাওয়া যায়নি।`
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#E4E6EB] rounded-2xl border border-[#E4E6EB] bg-white overflow-hidden">
                  {filteredClassStudentsList.map((stu) => {
                    const attStats = computePersonAttendanceStats(attendance, leaves, 'student', [
                      stu.id,
                    ]);
                    const paddedRoll = /^\d+$/.test(stu.rollNumber.trim())
                      ? stu.rollNumber.trim().padStart(2, '0')
                      : stu.rollNumber.trim();
                    return (
                      <button
                        key={stu.id}
                        type="button"
                        onClick={() => {
                          setSelectedStudentId(stu.id);
                          setPeriod('monthly');
                        }}
                        className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8FA] transition-colors group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#1877F2] font-mono-num font-extrabold text-xs flex items-center justify-center shrink-0">
                            {fmtNum(paddedRoll)}
                          </span>
                          {stu.avatarUrl ? (
                            <img
                              src={stu.avatarUrl}
                              alt={stu.fullName}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-slate-100 text-[#050505] flex items-center justify-center font-bold text-xs shrink-0">
                              {(stu.fullNameBn || stu.fullName || 'S').charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#050505] group-hover:text-[#1877F2] truncate transition-colors">
                              {stu.fullNameBn || stu.fullName}
                            </p>
                            {stu.fullNameBn && (
                              <p className="text-xs font-medium text-[#65676B] truncate">
                                {stu.fullName}
                              </p>
                            )}
                            <p className="text-[11px] text-[#65676B] font-mono-num">
                              {tx(language, 'Roll', 'রোল')} {fmtNum(stu.rollNumber)} ·{' '}
                              {tx(language, 'Sec', 'শাখা')} {stu.section || 'A'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold font-mono-num ${
                              attStats.totalDays === 0
                                ? 'bg-slate-100 text-slate-600'
                                : attStats.presentPercent >= 80
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : attStats.presentPercent >= 60
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {fmtNum(attStats.presentPercent)}%
                          </span>
                          <ChevronRight className="w-4 h-4 text-[#65676B] group-hover:text-[#1877F2] group-hover:translate-x-0.5 transition-all" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {/* REPORT & CALENDAR SUB-HEADER (Shows Overview Scope + Class selector OR Individual Back Button + Period Switcher) */}
          {!isStudent && (
            <div className="px-4 py-3 bg-[#F7F8FA] border-b border-[#E4E6EB] flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                {isIndividualSelected ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (category === 'teacher') {
                        setSelectedTeacherId('');
                      } else {
                        setSelectedStudentId('');
                      }
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-white hover:bg-[#E4E6EB] border border-[#CED0D4] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    {category === 'teacher'
                      ? tx(language, 'All Teachers', 'সকল শিক্ষক')
                      : tx(
                          language,
                          `All ${selectedStudentClass}`,
                          `${localizeClassName(selectedStudentClass, 'bn')} সকল`
                        )}
                  </button>
                ) : category === 'student' ? (
                  <select
                    value={selectedStudentClass}
                    onChange={(e) => {
                      setSelectedStudentClass(e.target.value);
                      setSelectedStudentId('');
                    }}
                    aria-label={tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
                    className="h-9 px-3 rounded-xl bg-white border border-[#CED0D4] text-xs font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    {CLASS_LIST.map((cls) => (
                      <option key={cls} value={cls}>
                        {localizeClassName(cls, language)}
                      </option>
                    ))}
                  </select>
                ) : null}

                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#050505] truncate">
                    {activeFilterSummaryLabel}
                  </p>
                  {activeTeacher ? (
                    <p className="text-[11px] text-[#65676B] truncate">
                      {activeTeacher.designation || localizeRole(activeTeacher.roleType, language)}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[#65676B] font-mono-num">
                      {tx(
                        language,
                        `On Time ≤ ${lateThresholdStr} · Late ≤ ${cutoffTimeStr} · Absent > ${cutoffTimeStr}`,
                        `সঠিক সময় ≤ ${fmtNum(lateThresholdStr)} · বিলম্ব ≤ ${fmtNum(cutoffTimeStr)} · অনুপস্থিত > ${fmtNum(cutoffTimeStr)}`
                      )}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {isIndividualSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      if (category === 'teacher' && activeTeacher) {
                        openEntityProfile({
                          kind: 'staff',
                          staffId: activeTeacher.id,
                          userId: findLinkedUserForStaff(activeTeacher, users)?.uid,
                        });
                      } else if (category === 'student' && activeStudent) {
                        openEntityProfile({
                          kind: 'student',
                          studentId: activeStudent.id,
                        });
                      }
                    }}
                    className="min-h-[34px] px-2.5 rounded-lg bg-white hover:bg-[#E7F3FF] border border-[#CED0D4] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {tx(language, 'Full Profile', 'পূর্ণ প্রোফাইল')}
                  </button>
                )}

                {/* Daily / Monthly / Yearly Switcher */}
                <div className="inline-flex rounded-xl bg-white border border-[#E4E6EB] p-1 gap-1">
                  {(['daily', 'monthly', 'yearly'] as ReportPeriod[]).map((p) => {
                    const active = period === p;
                    const label = isBn
                      ? p === 'daily'
                        ? 'দৈনিক'
                        : p === 'monthly'
                          ? 'মাসিক'
                          : 'বার্ষিক'
                      : p === 'daily'
                        ? 'Daily'
                        : p === 'monthly'
                          ? 'Monthly'
                          : 'Yearly';
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPeriod(p)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                          active
                            ? 'bg-[#1877F2] text-white shadow-xs'
                            : 'text-[#65676B] hover:text-[#050505]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Period Navigation Bar */}
          <div className="px-4 py-2.5 bg-white border-b border-[#E4E6EB] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftPeriod(-1)}
                className="w-8 h-8 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#050505]"
                aria-label={tx(language, 'Previous period', 'পূর্ববর্তী সময়')}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              {period === 'daily' ? (
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    const v = e.target.value || todayISO;
                    setSelectedDate(v);
                    setSelectedMonth(v.slice(0, 7));
                    setSelectedYear(v.slice(0, 4));
                    setCalendarClickedDate(v);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-white border border-[#CED0D4] text-xs font-bold font-mono-num text-[#050505]"
                />
              ) : period === 'monthly' ? (
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => {
                    const v = e.target.value || todayISO.slice(0, 7);
                    setSelectedMonth(v);
                    setSelectedYear(v.slice(0, 4));
                    setCalendarClickedDate(`${v}-01`);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-white border border-[#CED0D4] text-xs font-bold font-mono-num text-[#050505]"
                />
              ) : (
                <select
                  value={selectedYear}
                  onChange={(e) => {
                    setSelectedYear(e.target.value);
                    setSelectedMonth(`${e.target.value}-${pad2(calMonthIndex + 1)}`);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-white border border-[#CED0D4] text-xs font-bold font-mono-num text-[#050505]"
                >
                  {[2024, 2025, 2026, 2027, 2028].map((y) => (
                    <option key={y} value={String(y)}>
                      {fmtNum(y)}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => shiftPeriod(1)}
                className="w-8 h-8 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#050505]"
                aria-label={tx(language, 'Next period', 'পরবর্তী সময়')}
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedDate(todayISO);
                  setSelectedMonth(todayISO.slice(0, 7));
                  setSelectedYear(todayISO.slice(0, 4));
                  setCalendarClickedDate(todayISO);
                }}
                className="h-8 px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D8E9FF] text-xs font-bold text-[#1877F2]"
              >
                {tx(language, 'Today', 'আজ')}
              </button>
            </div>

            <span className="text-xs font-bold text-[#1877F2] bg-[#E7F3FF] px-2.5 py-1 rounded-lg">
              {activePeriodLabel}
            </span>
          </div>

          <div className="p-4 space-y-5">
        {/* 1. Status Summary Strip */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#65676B]">
            <span className="font-bold text-[#050505]">
              {tx(language, 'Summary:', 'সারাংশ:')} {activePeriodLabel}
            </span>
            <span className="font-mono-num">
              {fmtNum(kpiSummary.total)} {tx(language, 'records', 'টি রেকর্ড')}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
              <div className="flex items-center justify-between text-emerald-700">
                <span className="text-xs font-bold">{tx(language, 'Present', 'মোট উপস্থিত')}</span>
                <UserCheck className="w-4 h-4" />
              </div>
              <p className="text-2xl font-extrabold font-mono-num text-emerald-800 mt-1">
                {fmtNum(kpiSummary.present)}
              </p>
              <p className="text-[10px] font-semibold text-emerald-700/90 mt-0.5 font-mono-num">
                {tx(language, 'Right Time', 'সঠিক সময়')}: {fmtNum(kpiSummary.rightTime)}
                {kpiSummary.late > 0
                  ? ` · ${tx(language, 'Late', 'বিলম্ব')}: ${fmtNum(kpiSummary.late)}`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
              <div className="flex items-center justify-between text-amber-700">
                <span className="text-xs font-bold">{tx(language, 'Late', 'বিলম্ব')}</span>
                <Clock className="w-4 h-4" />
              </div>
              <p className="text-2xl font-extrabold font-mono-num text-amber-800 mt-1">
                {fmtNum(kpiSummary.late)}
              </p>
              <p className="text-[10px] font-semibold text-amber-700/90 mt-0.5">
                {tx(language, 'Included in Present', 'মোট উপস্থিতের অন্তর্ভুক্ত')}
              </p>
            </div>

            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
              <div className="flex items-center justify-between text-rose-700">
                <span className="text-xs font-bold">{tx(language, 'Absent', 'অনুপস্থিত')}</span>
                <UserX className="w-4 h-4" />
              </div>
              <p className="text-2xl font-extrabold font-mono-num text-rose-800 mt-1">
                {fmtNum(kpiSummary.absent)}
              </p>
            </div>

            <div className="rounded-xl bg-sky-50 border border-sky-200 p-3">
              <div className="flex items-center justify-between text-sky-700">
                <span className="text-xs font-bold">{tx(language, 'On Leave', 'ছুটি')}</span>
                <UserMinus className="w-4 h-4" />
              </div>
              <p className="text-2xl font-extrabold font-mono-num text-sky-800 mt-1">
                {fmtNum(kpiSummary.leave)}
              </p>
            </div>
          </div>

          {/* Transparent Bypass Present Log for Active Period */}
          {bypassPresentRecords.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-amber-700" />
                  {tx(language, 'Bypass Present Records', 'বিশেষ উপস্থিতির বিবরণী')} (
                  {fmtNum(bypassPresentRecords.length)})
                </p>
                <span className="text-[11px] font-semibold text-amber-800">
                  {tx(language, 'Approved after Cutoff Time', 'নির্ধারিত সময়ের পর অনুমোদিত')}
                </span>
              </div>
              <div className="divide-y divide-amber-200/70 rounded-xl border border-amber-200 bg-white overflow-hidden">
                {bypassPresentRecords.map((rec) => {
                  const matchedStu =
                    rec.targetType === 'student'
                      ? students.find((s) => s.id === rec.targetId)
                      : undefined;
                  const matchedStf =
                    rec.targetType === 'staff'
                      ? staff.find(
                          (m) =>
                            m.id === rec.targetId ||
                            m.ownerId === rec.targetId ||
                            m.fullName.trim().toLowerCase() === rec.targetName.trim().toLowerCase()
                        )
                      : undefined;
                  const personName =
                    rec.targetType === 'student'
                      ? isBn
                        ? matchedStu?.fullNameBn || matchedStu?.fullName || rec.targetName
                        : matchedStu?.fullName || rec.targetName
                      : isBn
                        ? matchedStf?.fullNameBn || matchedStf?.fullName || rec.targetName
                        : matchedStf?.fullName || rec.targetName;
                  return (
                    <div
                      key={rec.id}
                      className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              rec.targetType === 'student'
                                ? openEntityProfile({
                                    kind: 'student',
                                    studentId: matchedStu?.id || rec.targetId,
                                  })
                                : openEntityProfile({
                                    kind: 'staff',
                                    staffId: matchedStf?.id || rec.targetId,
                                  })
                            }
                            className="font-bold text-[#050505] hover:text-[#1877F2] hover:underline text-left cursor-pointer"
                          >
                            {personName}
                          </button>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            {tx(language, 'Bypass Present', 'বিশেষ উপস্থিতি')}
                          </span>
                          <span className="text-[11px] font-mono-num text-[#65676B]">
                            {formatDateDMY(rec.date, language)}
                            {rec.inTime ? ` · ${fmtNum(rec.inTime)}` : ''}
                          </span>
                        </div>
                        <p className="text-[11px] font-semibold text-amber-900">
                          {tx(language, 'Reason:', 'কারণ:')}{' '}
                          <span className="font-medium text-[#050505]">
                            {rec.bypassReason || tx(language, 'Not specified', 'উল্লেখ নেই')}
                          </span>
                        </p>
                        {rec.bypassMarkedByName && (
                          <p className="text-[10px] text-[#65676B]">
                            {tx(language, 'Authorized by:', 'অনুমোদনকারী:')} {rec.bypassMarkedByName}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 1B. Daily Absence Report with Role-Gated Direct Call Button */}
          {!isStudent && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-800">
                    <UserX className="w-4 h-4 text-rose-600" />
                    {tx(language, 'Daily Absence Report', 'দৈনিক অনুপস্থিতি রিপোর্ট')} (
                    {formatDateDMY(activeAbsenceDate, language)})
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold font-mono-num">
                    {fmtNum(dailyAbsenceEntries.length)} {tx(language, 'Absent', 'জন অনুপস্থিত')}
                  </span>
                </div>
                {category === 'student' && assignedClassTeacherForSelected && (
                  <span className="text-[11px] font-semibold text-[#0B3B8C] bg-[#E7F3FF] px-2.5 py-0.5 rounded-full">
                    {tx(language, 'Class Teacher:', 'শ্রেণি শিক্ষক:')}{' '}
                    {isBn
                      ? assignedClassTeacherForSelected.nameBn || assignedClassTeacherForSelected.name
                      : assignedClassTeacherForSelected.name}
                  </span>
                )}
              </div>

              {dailyAbsenceEntries.length === 0 ? (
                <p className="text-xs text-emerald-700 font-semibold">
                  {tx(
                    language,
                    'No absences recorded for this date.',
                    'এই তারিখে কোনো অনুপস্থিতি নেই।'
                  )}
                </p>
              ) : (
                <div className="divide-y divide-rose-200/70 bg-white rounded-xl border border-rose-200/80 overflow-hidden">
                  {dailyAbsenceEntries.map((entry) => {
                    const allowedToCall = canCallAbsentPerson(entry.targetType, entry.className);
                    const telHref = allowedToCall ? sanitizeTelHref(entry.phone) : null;
                    return (
                      <div
                        key={entry.id}
                        className="px-3 py-2.5 flex items-center justify-between gap-2.5 flex-wrap text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                entry.targetType === 'student'
                                  ? openEntityProfile({ kind: 'student', studentId: entry.entityId })
                                  : openEntityProfile({ kind: 'staff', staffId: entry.entityId })
                              }
                              className="font-bold text-[#050505] hover:text-[#1877F2] hover:underline text-left cursor-pointer"
                            >
                              {entry.name}
                            </button>
                            {telHref && (
                              <a
                                href={telHref}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-2xs transition-colors"
                                title={tx(
                                  language,
                                  `Call ${entry.phone}`,
                                  `কল করুন ${fmtNum(entry.phone)}`
                                )}
                              >
                                <Phone className="w-3 h-3" />
                                {tx(language, 'Call', 'কল')}
                              </a>
                            )}
                          </div>
                          <p className="text-[11px] text-[#65676B] mt-0.5">
                            {entry.subtitle}
                            {allowedToCall && entry.phone
                              ? ` · ${fmtNum(entry.phone)}`
                              : ''}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${
                            entry.markedAbsentExplicitly
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {entry.markedAbsentExplicitly
                            ? tx(language, 'Absent', 'অনুপস্থিত')
                            : tx(language, 'Not Checked In', 'হাজিরা দেয়নি')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. Teacher & Staff Attendance & Absence/Leave Duration Panel (Zero Overtime / Extra Work) */}
        {!isStudent && category === 'teacher' && (
          <div className="rounded-2xl border border-[#E4E6EB] bg-[#FAFBFD] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#1877F2]" />
                {tx(
                  language,
                  'Teacher & Staff Attendance & Leave Duration',
                  'শিক্ষক ও কর্মচারীদের উপস্থিতি ও ছুটি/অনুপস্থিতির বিবরণী'
                )}
              </h3>
              <span className="text-[11px] text-[#65676B] font-mono-num">
                {tx(language, 'School Day:', 'কর্মঘণ্টা:')}{' '}
                {fmtNum(settings.attendanceStartTime || '08:00')}–
                {fmtNum(settings.standardOutTime || '14:00')} (
                {formatHoursMinutes(minutesPerSchoolDay, language)})
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-white border border-emerald-200 p-3 flex items-start gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#65676B]">
                    {tx(language, 'Total Attended Days', 'মোট উপস্থিত দিন')}
                  </p>
                  <p className="text-base sm:text-lg font-extrabold text-emerald-700 font-mono-num mt-0.5 leading-snug">
                    {fmtNum(staffWorkBreakdown.totalAttendedDays)}{' '}
                    {tx(language, 'Days', 'দিন')}
                  </p>
                  <p className="text-[11px] text-[#65676B]">
                    {tx(language, 'Includes on-time and late check-ins', 'সময়মতো ও বিলম্বিত উপস্থিতি সহ')}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-white border border-rose-200 p-3 flex items-start gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <CalendarClock className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#65676B]">
                    {tx(
                      language,
                      'Total Absence & Leave Duration',
                      'মোট অনুপস্থিতি ও ছুটির সময়কাল'
                    )}
                  </p>
                  <p className="text-base sm:text-lg font-extrabold text-rose-700 font-mono-num mt-0.5 leading-snug">
                    {formatDaysHoursMinutes(
                      staffWorkBreakdown.totalAbsenceLeaveMinutes,
                      minutesPerSchoolDay,
                      language
                    )}
                  </p>
                  <p className="text-[11px] text-[#65676B]">
                    {tx(
                      language,
                      'Calculated in Days, Hours & Minutes',
                      'দিন, ঘণ্টা ও মিনিটে হিসাবকৃত'
                    )}
                  </p>
                </div>
              </div>
            </div>

            {staffWorkBreakdown.rows.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-[#E4E6EB] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F0F2F5] text-[#65676B] font-bold">
                    <tr>
                      <th className="px-3 py-2">{tx(language, 'Teacher / Staff', 'শিক্ষক / কর্মচারী')}</th>
                      <th className="px-3 py-2 text-center">{tx(language, 'Present', 'উপস্থিত')}</th>
                      <th className="px-3 py-2 text-center">{tx(language, 'Late', 'বিলম্ব')}</th>
                      <th className="px-3 py-2">{tx(language, 'Absence & Leave', 'অনুপস্থিতি ও ছুটি')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E6EB]">
                    {staffWorkBreakdown.rows.map((row) => {
                      const matchedMember = staff.find(
                        (m) => m.id === row.staffId || m.id === row.key
                      );
                      const rowPerf = matchedMember
                        ? evaluateTeacherPerformance({
                            staffMember: matchedMember,
                            linkedUser: findLinkedUserForStaff(matchedMember, users),
                            attendance,
                            leaves,
                            results,
                            notices,
                            settings,
                          })
                        : null;
                      return (
                      <tr key={row.key} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                openEntityProfile({
                                  kind: 'staff',
                                  staffId: matchedMember?.id || row.staffId || row.key,
                                })
                              }
                              className="font-bold text-[#050505] hover:text-[#1877F2] hover:underline text-left cursor-pointer"
                            >
                              {row.name}
                            </button>
                            {rowPerf && (
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${getPerformanceTierBadgeClass(rowPerf.tier)}`}
                              >
                                {rowPerf.bracketTitle}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#65676B]">{row.roleLabel}</p>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono-num">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold">
                            {fmtNum(row.presentDays + row.lateDays)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono-num">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-bold">
                            {fmtNum(row.lateDays)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono-num font-bold text-rose-700 whitespace-nowrap">
                          {formatDaysHoursMinutes(
                            row.absenceLeaveMinutes,
                            minutesPerSchoolDay,
                            language
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-[#65676B] text-center py-2">
                {tx(
                  language,
                  'No teacher/staff attendance or leave records logged for this period yet.',
                  'এই সময়কালে কোনো শিক্ষক বা কর্মচারীর উপস্থিতি বা ছুটির রেকর্ড পাওয়া যায়নি।'
                )}
              </p>
            )}
          </div>
        )}

        {/* 3. Interactive Monthly Color-Coded Attendance Calendar */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-[#050505]">
                {(isBn ? MONTHS_BN : MONTHS_EN)[calMonthIndex]} {fmtNum(calYear)}
              </h3>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="w-7 h-7 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#050505]"
                  aria-label={tx(language, 'Previous month', 'পূর্ববর্তী মাস')}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="w-7 h-7 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#050505]"
                  aria-label={tx(language, 'Next month', 'পরবর্তী মাস')}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Color Legend + Active Time Rule Strip */}
            <div className="flex items-center gap-3 flex-wrap text-[11px] font-semibold text-[#65676B]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                {tx(language, `On Time (≤${lateThresholdStr})`, `সঠিক সময় (≤${fmtNum(lateThresholdStr)})`)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                {tx(language, `Late (≤${cutoffTimeStr})`, `বিলম্ব (≤${fmtNum(cutoffTimeStr)})`)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                {tx(language, `Absent (>${cutoffTimeStr})`, `অনুপস্থিত (>${fmtNum(cutoffTimeStr)})`)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                {tx(language, 'Leave', 'ছুটি')}
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-[#F4F8FF] border border-[#D8E5FA] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-bold text-[#0B3B8C] font-mono-num">
              {tx(
                language,
                `Start: ${startTimeStr} · Grace (On Time): ≤ ${lateThresholdStr} · Cutoff (Absent after): ${cutoffTimeStr}`,
                `শুরু: ${fmtNum(startTimeStr)} · সঠিক সময়: ≤ ${fmtNum(lateThresholdStr)} · শেষ সময় (এরপর অনুপস্থিত): ${fmtNum(cutoffTimeStr)}`
              )}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full font-extrabold text-[10px] ${
                isTodayPastCutoff
                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              }`}
            >
              {isTodayPastCutoff
                ? tx(language, 'Cutoff Passed · Unchecked Marked Absent', 'সময় শেষ · অনুপস্থিত গণ্য হয়েছে')
                : tx(language, `Live Clock: ${liveHHMM}`, `বর্তমান সময়: ${fmtNum(liveHHMM)}`)}
            </span>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {(isBn ? WEEKDAYS_BN : WEEKDAYS_EN).map((dayLabel) => (
              <div
                key={dayLabel}
                className="py-1.5 text-[11px] font-bold text-[#65676B] uppercase tracking-wide"
              >
                {dayLabel}
              </div>
            ))}
          </div>

          {/* Calendar Grid Cells */}
          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) => {
              if (!cell.dateISO || cell.dayNumber === null) {
                return <div key={`empty_${idx}`} className="min-h-[56px] rounded-xl bg-[#F7F8FA]/60" />;
              }

              const bucket = monthCalendarData.get(cell.dateISO);
              const isToday = cell.dateISO === todayISO;
              const isSelected = cell.dateISO === calendarClickedDate;

              let cellBg = 'bg-white border-[#E4E6EB] hover:bg-[#F7F8FA]';
              if (bucket) {
                if (bucket.absent > 0 && bucket.rightTime === 0 && bucket.late === 0) {
                  cellBg = 'bg-rose-50 border-rose-300 hover:bg-rose-100/70';
                } else if (bucket.late > 0 && bucket.rightTime === 0 && bucket.absent === 0) {
                  cellBg = 'bg-amber-50 border-amber-300 hover:bg-amber-100/70';
                } else if (bucket.rightTime > 0 && bucket.late === 0 && bucket.absent === 0) {
                  cellBg = 'bg-emerald-50 border-emerald-300 hover:bg-emerald-100/70';
                } else if (bucket.leave > 0 && bucket.present === 0 && bucket.absent === 0) {
                  cellBg = 'bg-sky-50 border-sky-300 hover:bg-sky-100/70';
                } else if (bucket.present > 0 || bucket.absent > 0) {
                  cellBg = 'bg-emerald-50/50 border-emerald-200 hover:bg-emerald-50';
                }
              }

              return (
                <button
                  key={cell.dateISO}
                  type="button"
                  onClick={() => setCalendarClickedDate(cell.dateISO!)}
                  className={`min-h-[62px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all ${cellBg} ${
                    isSelected
                      ? 'ring-2 ring-[#1877F2] ring-offset-1'
                      : isToday
                        ? 'border-[#1877F2]'
                        : ''
                  }`}
                >
                  <div className="flex items-center justify-between w-full gap-0.5">
                    <span
                      className={`text-xs font-bold font-mono-num leading-none ${
                        isToday
                          ? 'px-1.5 py-0.5 rounded-full bg-[#1877F2] text-white'
                          : 'text-[#050505]'
                      }`}
                    >
                      {fmtNum(cell.dayNumber)}
                    </span>
                    {bucket && bucket.late > 0 && (
                      <span
                        title={`${tx(language, 'Late Arrival', 'বিলম্বে আগমন')}: ${fmtNum(bucket.late)}`}
                        className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-amber-950 text-[9px] font-black leading-none shadow-2xs"
                      >
                        {tx(language, 'L', 'বি')}
                      </span>
                    )}
                  </div>

                  {bucket ? (
                    <div className="flex items-center gap-0.5 flex-wrap mt-1">
                      {bucket.rightTime > 0 && (
                        <span
                          title={`${tx(language, 'On Time', 'সঠিক সময়')}: ${fmtNum(bucket.rightTime)}`}
                          className="px-1 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold font-mono-num leading-none"
                        >
                          {fmtNum(bucket.rightTime)}
                        </span>
                      )}
                      {bucket.late > 0 && (
                        <span
                          title={`${tx(language, 'Late', 'বিলম্ব')}: ${fmtNum(bucket.late)}`}
                          className="px-1 py-0.5 rounded bg-amber-500 text-white text-[9px] font-bold font-mono-num leading-none"
                        >
                          {tx(language, 'L', 'বি')}:{fmtNum(bucket.late)}
                        </span>
                      )}
                      {bucket.absent > 0 && (
                        <span
                          title={`${tx(language, 'Absent', 'অনুপস্থিত')}: ${fmtNum(bucket.absent)}`}
                          className="px-1 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold font-mono-num leading-none"
                        >
                          {tx(language, 'A', 'অনু')}:{fmtNum(bucket.absent)}
                        </span>
                      )}
                      {bucket.leave > 0 && (
                        <span
                          title={`${tx(language, 'Leave', 'ছুটি')}: ${fmtNum(bucket.leave)}`}
                          className="px-1 py-0.5 rounded bg-sky-500 text-white text-[9px] font-bold font-mono-num leading-none"
                        >
                          {fmtNum(bucket.leave)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-[9px] text-[#CED0D4]">—</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Click-to-Inspect Selected Date Details — Grouped into On Time, Late, Absent & On Leave */}
          <div className="rounded-xl border border-[#E4E6EB] bg-[#FAFBFD] p-3 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs font-extrabold text-[#050505] font-mono-num">
                {tx(language, 'Selected Date Details:', 'তারিখের বিস্তারিত:')}{' '}
                {formatDateDMY(calendarClickedDate, language)}
              </p>
              {clickedDayBucket && (
                <div className="flex items-center gap-2 text-[11px] font-extrabold font-mono-num flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                    {tx(language, 'On Time:', 'সঠিক সময়:')} {fmtNum(clickedDayBucket.rightTime)}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">
                    {tx(language, 'Late:', 'বিলম্ব:')} {fmtNum(clickedDayBucket.late)}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800">
                    {tx(language, 'Absent:', 'অনুপস্থিত:')} {fmtNum(clickedDayBucket.absent)}
                  </span>
                  {clickedDayBucket.leave > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-800">
                      {tx(language, 'Leave:', 'ছুটি:')} {fmtNum(clickedDayBucket.leave)}
                    </span>
                  )}
                </div>
              )}
            </div>

            {clickedDayBucket && clickedDayBucket.items.length > 0 ? (
              <div className="space-y-3">
                {(
                  [
                    {
                      key: 'present' as const,
                      title: tx(language, 'On Time (Present)', 'সঠিক সময়ে উপস্থিত'),
                      headerCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                      dotCls: 'bg-emerald-500',
                    },
                    {
                      key: 'late' as const,
                      title: tx(language, 'Late Arrivals', 'বিলম্বে উপস্থিত'),
                      headerCls: 'bg-amber-50 text-amber-800 border-amber-200',
                      dotCls: 'bg-amber-500',
                    },
                    {
                      key: 'absent' as const,
                      title: tx(language, 'Absent (Cutoff / No Check-In)', 'অনুপস্থিত (সময় অতিক্রান্ত / হাজিরা দেয়নি)'),
                      headerCls: 'bg-rose-50 text-rose-800 border-rose-200',
                      dotCls: 'bg-rose-500',
                    },
                    {
                      key: 'leave' as const,
                      title: tx(language, 'Approved Leave', 'অনুমোদিত ছুটি'),
                      headerCls: 'bg-sky-50 text-sky-800 border-sky-200',
                      dotCls: 'bg-sky-500',
                    },
                  ] as const
                ).map((group) => {
                  const groupItems = clickedDayBucket.items.filter(
                    (it) => it.status === group.key
                  );
                  if (groupItems.length === 0) return null;
                  return (
                    <div
                      key={group.key}
                      className="rounded-xl border border-[#E4E6EB] bg-white overflow-hidden"
                    >
                      <div
                        className={`px-3 py-1.5 border-b text-[11px] font-extrabold flex items-center justify-between ${group.headerCls}`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className={`w-2 h-2 rounded-full ${group.dotCls}`} />
                          {group.title}
                        </span>
                        <span className="font-mono-num">{fmtNum(groupItems.length)}</span>
                      </div>
                      <div className="divide-y divide-[#E4E6EB]">
                        {groupItems.map((item) => {
                          const showItemCall =
                            item.status === 'absent' &&
                            canCallAbsentPerson(item.targetType, item.className);
                          const itemTelHref = showItemCall ? sanitizeTelHref(item.phone) : null;
                          return (
                            <div
                              key={item.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs flex-wrap"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!item.entityId) return;
                                      if (item.targetType === 'student') {
                                        openEntityProfile({
                                          kind: 'student',
                                          studentId: item.entityId,
                                        });
                                      } else {
                                        openEntityProfile({
                                          kind: 'staff',
                                          staffId: item.entityId,
                                        });
                                      }
                                    }}
                                    className="font-bold text-[#050505] hover:text-[#1877F2] hover:underline text-left cursor-pointer"
                                  >
                                    {item.name}
                                  </button>
                                  {itemTelHref && (
                                    <a
                                      href={itemTelHref}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition-colors"
                                      title={tx(
                                        language,
                                        `Call ${item.phone || ''}`,
                                        `কল করুন ${fmtNum(item.phone || '')}`
                                      )}
                                    >
                                      <Phone className="w-3 h-3" />
                                      {tx(language, 'Call', 'কল')}
                                    </a>
                                  )}
                                </div>
                                <p className="text-[11px] text-[#65676B]">
                                  {item.subtitle}
                                  {item.inTime
                                    ? ` · ${tx(language, 'Check-in', 'আগমন')} ${fmtNum(item.inTime)}`
                                    : item.autoAbsentReason === 'cutoff_missed'
                                      ? ` · ${tx(language, `No check-in by ${cutoffTimeStr}`, `${fmtNum(cutoffTimeStr)}-এর মধ্যে হাজিরা দেয়নি`)}`
                                      : ''}
                                  {item.outTime
                                    ? ` · ${tx(language, 'Out', 'প্রস্থান')} ${fmtNum(item.outTime)}`
                                    : ''}
                                </p>
                                {item.autoAbsentReason === 'after_cutoff_checkin' && (
                                  <p className="text-[10px] font-bold text-rose-700 mt-0.5">
                                    {tx(
                                      language,
                                      `Checked in after cutoff time (${cutoffTimeStr}) — Counted Absent`,
                                      `নির্ধারিত শেষ সময় (${fmtNum(cutoffTimeStr)}) অতিক্রান্ত হওয়ায় অনুপস্থিত হিসেবে গণ্য`
                                    )}
                                  </p>
                                )}
                                {item.isBypassPresent && item.bypassReason && (
                                  <p className="text-[11px] font-semibold text-amber-800 mt-0.5">
                                    {tx(language, 'Reason:', 'কারণ:')} {item.bypassReason}
                                    {item.bypassMarkedByName
                                      ? ` (${item.bypassMarkedByName})`
                                      : ''}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-2 flex-wrap">
                                {item.isBypassPresent && (
                                  <span className="px-2 py-0.5 rounded-full border border-amber-300 bg-amber-100 text-amber-900 text-[10px] font-bold">
                                    {tx(language, 'Bypass Present', 'বিশেষ উপস্থিতি')}
                                  </span>
                                )}
                                {item.absenceLeaveMinutes > 0 && (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold font-mono-num text-[11px]">
                                    {formatDaysHoursMinutes(
                                      item.absenceLeaveMinutes,
                                      minutesPerSchoolDay,
                                      language
                                    )}
                                  </span>
                                )}
                                <span
                                  className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${statusBadgeClass(
                                    item.status
                                  )}`}
                                >
                                  {statusLabel(item.status)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#65676B]">
                {tx(
                  language,
                  'No attendance records logged for this date.',
                  'এই তারিখে কোনো উপস্থিতি রেকর্ড সংরক্ষিত নেই।'
                )}
              </p>
            )}
          </div>
        </div>
        </div>
        </>
      )}
    </section>
  );
};
