import {
  CLASS_LIST,
  type ExamResultRecord,
  type ResultPublicationRule,
  type ResultPublicationStatus,
  type SchoolSettings,
} from '../types';
import {
  extractEducationYear,
  extractResultYear,
  formatDateDMY,
  formatTime12h,
  getCurrentHHMM,
  getTodayISO,
  normalizeClassNameKey,
  normalizeExamKey,
} from './utils';
import { fmtDigits } from './i18n';

export const ALL_CLASSES_SCOPE = 'ALL';

export type ResolvedPublicationState = 'published_live' | 'scheduled' | 'unpublished';

export interface ResolvedResultPublication {
  state: ResolvedPublicationState;
  isVisibleToStudent: boolean;
  rule: ResultPublicationRule | null;
  publishAtMs: number | null;
  remainingMs: number;
  formattedDateEn: string;
  formattedDateBn: string;
  formattedTimeEn: string;
  formattedTimeBn: string;
}

export function normalizePublicationClassScope(className: string | undefined | null): string {
  const raw = String(className || '').trim();
  if (!raw || raw.toUpperCase() === ALL_CLASSES_SCOPE || raw.toLowerCase() === 'all classes') {
    return ALL_CLASSES_SCOPE;
  }
  const key = normalizeClassNameKey(raw);
  const matched = CLASS_LIST.find((c) => normalizeClassNameKey(c) === key);
  return matched || raw;
}

export function normalizePublicationExamKey(examKeyOrName: string | undefined | null): string {
  const raw = String(examKeyOrName || '').trim();
  if (!raw) return '';
  if (raw.startsWith('custom:')) return raw.toLowerCase();
  const known = ['tutorial', 'first_terminal', 'second_terminal', 'pre_test', 'annual'];
  if (known.includes(raw.toLowerCase())) return raw.toLowerCase();
  const norm = normalizeExamKey(raw);
  if (norm) return norm;
  return `custom:${raw.toLowerCase()}`;
}

export function buildResultPublicationId(
  session: string,
  examKeyOrName: string,
  className: string
): string {
  const yr = extractEducationYear(session) || '2026';
  const exKey = normalizePublicationExamKey(examKeyOrName) || 'exam';
  const cls = normalizePublicationClassScope(className);
  return `${yr}__${exKey.replace(/[^a-z0-9_:-]/gi, '_')}__${cls.replace(/\s+/g, '_')}`;
}

/**
 * Converts a Bangladesh Standard Time (Asia/Dhaka, UTC+06:00) date (YYYY-MM-DD)
 * and 24-hour time (HH:MM) into an exact UTC ISO timestamp string.
 */
export function composeBangladeshPublishAtIso(publishDate: string, publishTime: string): string {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(publishDate || '').trim())
    ? String(publishDate).trim()
    : getTodayISO();
  const cleanTime = /^\d{2}:\d{2}$/.test(String(publishTime || '').trim())
    ? String(publishTime).trim()
    : '10:00';
  const parsed = Date.parse(`${cleanDate}T${cleanTime}:00+06:00`);
  if (!Number.isFinite(parsed)) {
    return new Date().toISOString();
  }
  return new Date(parsed).toISOString();
}

export function getCurrentBangladeshDateTime(): { date: string; time: string } {
  return {
    date: getTodayISO(),
    time: getCurrentHHMM(),
  };
}

export function sanitizeResultPublicationRule(raw: unknown): ResultPublicationRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const session = extractEducationYear(String(r.session || '2026')) || '2026';
  const examName = String(r.examName || '').trim().slice(0, 120);
  const examKey = normalizePublicationExamKey(String(r.examKey || examName));
  if (!examKey) return null;
  const className = normalizePublicationClassScope(String(r.className || ALL_CLASSES_SCOPE));
  const status: ResultPublicationStatus =
    String(r.status || '').toLowerCase() === 'published' ? 'published' : 'unpublished';
  const publishDate = /^\d{4}-\d{2}-\d{2}$/.test(String(r.publishDate || '').trim())
    ? String(r.publishDate).trim()
    : getTodayISO();
  const publishTime = /^\d{2}:\d{2}$/.test(String(r.publishTime || '').trim())
    ? String(r.publishTime).trim()
    : '10:00';
  const rawIso = String(r.publishAtIso || '').trim();
  const parsedIso = rawIso ? Date.parse(rawIso) : Number.NaN;
  const publishAtIso = Number.isFinite(parsedIso)
    ? new Date(parsedIso).toISOString()
    : composeBangladeshPublishAtIso(publishDate, publishTime);

  return {
    id: buildResultPublicationId(session, examKey, className),
    session,
    examKey,
    examName: examName || examKey,
    className,
    status,
    publishDate,
    publishTime,
    publishAtIso,
    updatedAt: String(r.updatedAt || new Date().toISOString()).slice(0, 40),
    ...(r.updatedBy ? { updatedBy: String(r.updatedBy).slice(0, 128) } : {}),
    ...(r.updatedByName ? { updatedByName: String(r.updatedByName).slice(0, 120) } : {}),
  };
}

export function sanitizeResultPublicationRules(raw: unknown): ResultPublicationRule[] {
  if (!Array.isArray(raw)) return [];
  const dedup = new Map<string, ResultPublicationRule>();
  for (const item of raw.slice(0, 200)) {
    const clean = sanitizeResultPublicationRule(item);
    if (!clean) continue;
    dedup.set(clean.id, clean);
  }
  return Array.from(dedup.values()).sort((a, b) =>
    `${b.session}_${b.publishAtIso}`.localeCompare(`${a.session}_${a.publishAtIso}`)
  );
}

/**
 * Resolves the authoritative publication status for a given (session, exam, class) scope.
 * Checks a class-specific rule first; if none exists, falls back to the 'ALL' (All Classes) rule.
 * Default when no rule exists is strictly 'unpublished' (locked for Students & Guardians).
 */
export function resolveResultPublicationStatus(
  params: {
    session: string;
    examKey?: string;
    examName?: string;
    className?: string;
  },
  rules: ResultPublicationRule[] | undefined,
  nowMs: number = Date.now()
): ResolvedResultPublication {
  const list = Array.isArray(rules) ? rules : [];
  const targetYear = extractEducationYear(params.session || '2026') || '2026';
  const targetExamKey = normalizePublicationExamKey(params.examKey || params.examName);
  const targetClass = normalizePublicationClassScope(params.className || ALL_CLASSES_SCOPE);

  const exactClassRule =
    targetClass !== ALL_CLASSES_SCOPE
      ? list.find(
          (rule) =>
            extractEducationYear(rule.session) === targetYear &&
            normalizePublicationExamKey(rule.examKey || rule.examName) === targetExamKey &&
            normalizePublicationClassScope(rule.className) === targetClass
        ) || null
      : null;

  const allClassesRule =
    list.find(
      (rule) =>
        extractEducationYear(rule.session) === targetYear &&
        normalizePublicationExamKey(rule.examKey || rule.examName) === targetExamKey &&
        normalizePublicationClassScope(rule.className) === ALL_CLASSES_SCOPE
    ) || null;

  const matchedRule = exactClassRule || allClassesRule;

  if (!matchedRule || matchedRule.status !== 'published') {
    return {
      state: 'unpublished',
      isVisibleToStudent: false,
      rule: matchedRule,
      publishAtMs: null,
      remainingMs: 0,
      formattedDateEn: matchedRule ? formatDateDMY(matchedRule.publishDate, 'en') : '',
      formattedDateBn: matchedRule ? formatDateDMY(matchedRule.publishDate, 'bn') : '',
      formattedTimeEn: matchedRule ? formatTime12h(matchedRule.publishTime, 'en') : '',
      formattedTimeBn: matchedRule ? formatTime12h(matchedRule.publishTime, 'bn') : '',
    };
  }

  const publishAtMs = Date.parse(
    matchedRule.publishAtIso ||
      composeBangladeshPublishAtIso(matchedRule.publishDate, matchedRule.publishTime)
  );
  const formattedDateEn = formatDateDMY(matchedRule.publishDate, 'en');
  const formattedDateBn = formatDateDMY(matchedRule.publishDate, 'bn');
  const formattedTimeEn = formatTime12h(matchedRule.publishTime, 'en');
  const formattedTimeBn = formatTime12h(matchedRule.publishTime, 'bn');

  if (!Number.isFinite(publishAtMs) || nowMs >= publishAtMs) {
    return {
      state: 'published_live',
      isVisibleToStudent: true,
      rule: matchedRule,
      publishAtMs: Number.isFinite(publishAtMs) ? publishAtMs : null,
      remainingMs: 0,
      formattedDateEn,
      formattedDateBn,
      formattedTimeEn,
      formattedTimeBn,
    };
  }

  return {
    state: 'scheduled',
    isVisibleToStudent: false,
    rule: matchedRule,
    publishAtMs,
    remainingMs: Math.max(0, publishAtMs - nowMs),
    formattedDateEn,
    formattedDateBn,
    formattedTimeEn,
    formattedTimeBn,
  };
}

/**
 * Returns true ONLY if the given exam result is officially published by the Headteacher
 * AND its scheduled Bangladesh Publish Date & Time has already arrived.
 * Marks newly entered or edited by Teachers/Staff remain strictly locked by default.
 */
export function isExamResultPublishedForStudent(
  result: Pick<ExamResultRecord, 'session' | 'examName' | 'className'>,
  settings: Pick<SchoolSettings, 'academicSession' | 'resultPublications'> | undefined,
  nowMs: number = Date.now()
): boolean {
  const year = extractResultYear(result, extractEducationYear(settings?.academicSession || '2026'));
  const resolved = resolveResultPublicationStatus(
    {
      session: year,
      examName: result.examName,
      className: result.className,
    },
    settings?.resultPublications,
    nowMs
  );
  return resolved.isVisibleToStudent;
}

/**
 * Finds all future-scheduled publication rules applicable to a student's class (or All Classes),
 * sorted soonest-first so students & guardians see live countdown banners.
 */
export function getScheduledPublicationsForStudent(
  studentClass: string | undefined | null,
  settings: Pick<SchoolSettings, 'resultPublications'> | undefined,
  nowMs: number = Date.now()
): Array<{
  rule: ResultPublicationRule;
  resolved: ResolvedResultPublication;
}> {
  const list = Array.isArray(settings?.resultPublications) ? settings!.resultPublications : [];
  const normStuClass = studentClass ? normalizePublicationClassScope(studentClass) : '';
  const seenKeys = new Map<string, ResultPublicationRule>();

  // Class-specific rules take priority over ALL rules for the same (session, examKey)
  for (const rule of list) {
    const scope = normalizePublicationClassScope(rule.className);
    if (scope !== ALL_CLASSES_SCOPE && normStuClass && scope !== normStuClass) continue;
    const dedupKey = `${extractEducationYear(rule.session)}__${normalizePublicationExamKey(rule.examKey || rule.examName)}`;
    const existing = seenKeys.get(dedupKey);
    if (!existing || (normalizePublicationClassScope(existing.className) === ALL_CLASSES_SCOPE && scope !== ALL_CLASSES_SCOPE)) {
      seenKeys.set(dedupKey, rule);
    }
  }

  const upcoming: Array<{ rule: ResultPublicationRule; resolved: ResolvedResultPublication }> = [];
  for (const rule of seenKeys.values()) {
    const resolved = resolveResultPublicationStatus(
      {
        session: rule.session,
        examKey: rule.examKey,
        examName: rule.examName,
        className: normStuClass || rule.className,
      },
      list,
      nowMs
    );
    if (resolved.state === 'scheduled') {
      upcoming.push({ rule, resolved });
    }
  }

  return upcoming.sort((a, b) => (a.resolved.publishAtMs ?? 0) - (b.resolved.publishAtMs ?? 0));
}

export function formatCountdown(remainingMs: number, language: 'en' | 'bn'): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (language === 'bn') {
    const parts: string[] = [];
    if (days > 0) parts.push(`${fmtDigits(days, 'bn')} দিন`);
    parts.push(`${fmtDigits(pad(hours), 'bn')} ঘঃ`);
    parts.push(`${fmtDigits(pad(minutes), 'bn')} মিঃ`);
    parts.push(`${fmtDigits(pad(seconds), 'bn')} সেঃ`);
    return parts.join(' ');
  }
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  parts.push(`${pad(hours)}h`);
  parts.push(`${pad(minutes)}m`);
  parts.push(`${pad(seconds)}s`);
  return parts.join(' ');
}
