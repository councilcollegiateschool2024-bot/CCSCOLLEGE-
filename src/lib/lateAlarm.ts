import type { AttendanceRecord } from '../types';
import { formatDateDMY } from './utils';

export interface LateStreakResult {
  triggered: boolean;
  streakDates: string[];
  streakKey: string;
}

export function formatLateDateStamp(date: string, inTime?: string): string {
  const dmy = formatDateDMY(date, 'en', date);
  return inTime ? `${dmy} (${inTime})` : dmy;
}

/**
 * Checks whether a student or teacher/staff has been marked 'late' for 3 consecutive
 * school/working days ending on `currentDate`.
 *
 * Uses all distinct active school attendance dates <= currentDate (so weekends/holidays
 * with no school attendance are automatically skipped, while any 'present'/'absent'/'leave'
 * day on an active school day properly resets the consecutive streak).
 */
export function detectThreeDayConsecutiveLate(
  allAttendance: Array<
    Pick<AttendanceRecord, 'date' | 'targetType' | 'targetId' | 'status' | 'inTime'>
  >,
  targetType: 'student' | 'staff',
  targetId: string,
  currentDate: string,
  currentInTime?: string
): LateStreakResult {
  const streakKey = `late3_${targetType}_${targetId}_${currentDate}`;
  if (!currentDate || !targetId) {
    return { triggered: false, streakDates: [], streakKey };
  }

  // Build map of this person's attendance by date up to currentDate
  const personByDate = new Map<string, { status: string; inTime?: string }>();
  const schoolWorkingDateSet = new Set<string>([currentDate]);

  for (const rec of allAttendance) {
    if (!rec.date || rec.date > currentDate) continue;
    schoolWorkingDateSet.add(rec.date);
    if (rec.targetType === targetType && rec.targetId === targetId) {
      personByDate.set(rec.date, { status: rec.status, inTime: rec.inTime });
    }
  }

  // Ensure the newly recorded currentDate 'late' entry is reflected
  personByDate.set(currentDate, {
    status: 'late',
    inTime: currentInTime || personByDate.get(currentDate)?.inTime,
  });

  const sortedSchoolDatesDesc = Array.from(schoolWorkingDateSet).sort((a, b) =>
    b.localeCompare(a)
  );

  if (sortedSchoolDatesDesc.length < 3) {
    return { triggered: false, streakDates: [], streakKey };
  }

  const lastThreeWorkingDates = sortedSchoolDatesDesc.slice(0, 3);
  const allThreeLate = lastThreeWorkingDates.every(
    (d) => personByDate.get(d)?.status === 'late'
  );

  if (!allThreeLate) {
    return { triggered: false, streakDates: [], streakKey };
  }

  // Return chronologically (oldest -> newest)
  const chronological = [...lastThreeWorkingDates].reverse().map((d) => {
    const entry = personByDate.get(d);
    return formatLateDateStamp(d, entry?.inTime);
  });

  return {
    triggered: true,
    streakDates: chronological,
    streakKey,
  };
}

export function buildConsecutiveLatePersonNotice(params: {
  headteacherName: string;
  headteacherNameBn?: string;
  lateDates: string[];
}): {
  title: string;
  message: string;
  senderName: string;
  senderNameBn: string;
} {
  const htEn = (params.headteacherName || 'Md. Sohel Rana').trim();
  const htBn = (params.headteacherNameBn || htEn).trim();
  const dateList = params.lateDates.join(', ');

  return {
    title: '3-Day Consecutive Late Alarm / টানা ৩ দিন বিলম্বে উপস্থিতির সতর্কতা',
    message: `আপনি টানা ৩ দিন বিদ্যালয়ে বিলম্বে উপস্থিত হয়েছেন (${dateList})। অনুগ্রহ করে নিয়মিত দেরি হওয়ার সুস্পষ্ট কারণ জানান। / You have arrived late for 3 consecutive days (${dateList}). Please state the reason for your repeated lateness.`,
    senderName: `${htEn}, Headteacher`,
    senderNameBn: `${htBn}, প্রধান শিক্ষক`,
  };
}

export function buildConsecutiveLateManagementNotice(params: {
  headteacherName: string;
  headteacherNameBn?: string;
  targetType: 'student' | 'staff';
  targetName: string;
  className?: string;
  lateDates: string[];
}): {
  title: string;
  message: string;
  senderName: string;
  senderNameBn: string;
} {
  const htEn = (params.headteacherName || 'Md. Sohel Rana').trim();
  const htBn = (params.headteacherNameBn || htEn).trim();
  const dateList = params.lateDates.join(', ');
  const roleTag =
    params.targetType === 'student'
      ? `Student${params.className ? ` (${params.className})` : ''}`
      : 'Teacher/Staff';

  return {
    title: `3-Day Consecutive Late Alert: ${params.targetName}`,
    message: `${params.targetName} [${roleTag}] arrived late for 3 consecutive days (${dateList}). Alarm sent from ${htEn}, Headteacher. Call now or review explanation.`,
    senderName: `${htEn}, Headteacher`,
    senderNameBn: `${htBn}, প্রধান শিক্ষক`,
  };
}
