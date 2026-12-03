import {
  CLASS_LIST,
  OFFICIAL_EXAMINATIONS,
  OFFICIAL_SUBJECTS,
  type ExamRoutineDateRow,
  type MarkSystemConfig,
  type MasterExamRoutineRecord,
  type SchoolSettings,
} from '../types';
import { fmtDigits, localizeClassName, type AppLang } from './i18n';
import {
  formatDateDMY,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
  resolveOfficialSubject,
} from './utils';

const WEEKDAYS_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const WEEKDAYS_BN = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
] as const;

export function getDayNameFromISO(isoDate: string): { en: string; bn: string } {
  const match = String(isoDate || '')
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return { en: '', bn: '' };
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day);
  if (Number.isNaN(dt.getTime())) return { en: '', bn: '' };
  const idx = dt.getDay();
  return {
    en: WEEKDAYS_EN[idx] || '',
    bn: WEEKDAYS_BN[idx] || '',
  };
}

export function localizeDayName(dayNameEn: string, language: AppLang): string {
  if (!dayNameEn) return '—';
  const idx = WEEKDAYS_EN.findIndex((d) => d.toLowerCase() === dayNameEn.trim().toLowerCase());
  if (idx === -1) return dayNameEn;
  return language === 'bn' ? WEEKDAYS_BN[idx] : WEEKDAYS_EN[idx];
}

export function formatTime12h(hhmm: string, language: AppLang): string {
  const match = String(hhmm || '')
    .trim()
    .match(/^(\d{1,2}):(\d{2})/);
  if (!match) return hhmm ? fmtDigits(hhmm, language) : '';
  const h24 = Number(match[1]);
  const min = match[2];
  if (!Number.isFinite(h24)) return fmtDigits(hhmm, language);
  const period = h24 >= 12 ? (language === 'bn' ? 'অপরাহ্ন' : 'PM') : language === 'bn' ? 'পূর্বাহ্ন' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const formatted = `${String(h12).padStart(2, '0')}:${min} ${period}`;
  return fmtDigits(formatted, language);
}

export function formatExamTimeRange(
  startTime: string,
  endTime: string,
  language: AppLang
): string {
  const start = formatTime12h(startTime, language);
  const end = formatTime12h(endTime, language);
  if (start && end) return `${start} – ${end}`;
  return start || end || '—';
}

export function localizeMasterExamTitle(
  examKey: string,
  examName: string,
  session: string,
  language: AppLang
): string {
  const official = OFFICIAL_EXAMINATIONS.find((o) => o.key === examKey);
  if (!official) return fmtDigits(examName, language);
  return language === 'bn'
    ? `${official.nameBn} ${fmtDigits(session, 'bn')}`
    : `${official.nameEn} ${session}`;
}

export interface ClassSubjectChoice {
  code: string;
  name: string;
  enabled: boolean;
}

/**
 * Returns the subject list configured for a specific class (`Play`..`Five`),
 * placing active/enabled subjects first and falling back to official subjects.
 */
export function getClassSubjectChoices(
  markSystem: MarkSystemConfig,
  className: string
): ClassSubjectChoice[] {
  const rules = markSystem.classes?.[className] || [];
  if (rules.length > 0) {
    const enabled = rules
      .filter((r) => r.enabled)
      .map((r) => ({ code: r.code, name: r.name, enabled: true }));
    if (enabled.length > 0) return enabled;
    return rules.map((r) => ({ code: r.code, name: r.name, enabled: r.enabled }));
  }
  return OFFICIAL_SUBJECTS.map((s) => ({ code: s.code, name: s.name, enabled: true }));
}

export function sortRoutineRows(rows: ExamRoutineDateRow[]): ExamRoutineDateRow[] {
  return [...rows].sort((a, b) => (a.examDate || '').localeCompare(b.examDate || ''));
}

export interface ClassStudentRoutineEntry {
  id: string;
  examDate: string;
  dayName: string;
  startTime: string;
  endTime: string;
  subject: string;
  subjectCode?: string;
}

/**
 * Extracts a clean, class-specific Student's Copy / Admit Card routine from an approved
 * Master Exam Routine, strictly filtering out `❌` (No Exam) days.
 */
export function extractClassRoutineEntries(
  sheet: MasterExamRoutineRecord | null | undefined,
  className: string
): ClassStudentRoutineEntry[] {
  if (!sheet || !Array.isArray(sheet.rows)) return [];
  const sorted = sortRoutineRows(sheet.rows);
  const out: ClassStudentRoutineEntry[] = [];
  for (const row of sorted) {
    const rawSub = String(row.subjects?.[className] || '').trim();
    if (!rawSub) continue; // Filter out No Exam (❌) days
    const resolved = resolveOfficialSubject(rawSub);
    const isOfficial = OFFICIAL_SUBJECTS.some(
      (s) => s.code === resolved.code && s.name.toLowerCase() === rawSub.toLowerCase()
    );
    const dayName = row.dayName || getDayNameFromISO(row.examDate).en;
    out.push({
      id: `${sheet.id}_${row.id}_${className}`,
      examDate: row.examDate,
      dayName,
      startTime: sheet.startTime,
      endTime: sheet.endTime,
      subject: isOfficial ? resolved.name : rawSub,
      subjectCode: isOfficial ? resolved.code : undefined,
    });
  }
  return out;
}

export function createEmptySubjectsMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const cls of CLASS_LIST) {
    map[cls] = '';
  }
  return map;
}

function loadCanvasImage(src?: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Renders a high-resolution PNG Data URL of the official Teacher's Copy
 * (Master Routine across Play..Five with ❌ marks for no-exam cells).
 */
export async function renderTeachersCopyToPngDataUrl(params: {
  sheet: MasterExamRoutineRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<string> {
  const { sheet, settings, schoolLogoUrl, language } = params;
  const meta = getOfficialPrintableMeta(settings);
  const rows = sortRoutineRows(sheet.rows);
  const width = 1600;
  const margin = 54;
  const tableWidth = width - margin * 2;
  const headerH = 225;
  const tableHeadH = 54;
  const rowH = 62;
  const footerH = 145;
  const height = Math.max(820, headerH + tableHeadH + Math.max(1, rows.length) * rowH + footerH + 60);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer institutional border
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, width - 44, height - 44);

  const logoImg = await loadCanvasImage(schoolLogoUrl);
  const sigImg = await loadCanvasImage(settings.headteacherSignature);

  // Header
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 46, 88, 42, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 4, 46, 84, 84);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 46, 88, 42, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = 'bold 32px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, width / 2, 74);

  ctx.fillStyle = '#4B5563';
  ctx.font = '600 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, width / 2, 102);

  ctx.fillStyle = '#111827';
  ctx.font = '600 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, width / 2, 126);

  // Copy badge + Exam title
  const examTitle = localizeMasterExamTitle(sheet.examKey, sheet.examName, sheet.session, language);
  const copyLabel =
    language === 'bn'
      ? `পরীক্ষার রুটিন — শিক্ষকের কপি (সকল শ্রেণি)`
      : `EXAMINATION ROUTINE — TEACHER'S COPY (MASTER SCHEDULE)`;

  ctx.fillStyle = '#0B3B8C';
  ctx.fillRect(width / 2 - 330, 140, 660, 34);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(copyLabel, width / 2, 163);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px Inter, "Noto Sans Bengali", sans-serif';
  const timeText = formatExamTimeRange(sheet.startTime, sheet.endTime, language);
  ctx.fillText(
    `${examTitle}   |   ${language === 'bn' ? 'সময়:' : 'Time:'} ${timeText}`,
    width / 2,
    205
  );

  // Columns: Date | Day | Play | Nursery | One | Two | Three | Four | Five
  const colWidths = [150, 140, 171, 171, 172, 172, 172, 172, 172];
  const headers = [
    language === 'bn' ? 'তারিখ' : 'Date',
    language === 'bn' ? 'বার' : 'Day Name',
    ...CLASS_LIST.map((c) => localizeClassName(c, language)),
  ];

  let y = headerH;
  let x = margin;
  ctx.fillStyle = '#E7F3FF';
  ctx.fillRect(margin, y, tableWidth, tableHeadH);
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 1.5;

  headers.forEach((h, idx) => {
    const cw = colWidths[idx];
    ctx.strokeRect(x, y, cw, tableHeadH);
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'bold 16px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(h, x + cw / 2, y + 33);
    x += cw;
  });
  y += tableHeadH;

  rows.forEach((row, rIdx) => {
    x = margin;
    ctx.fillStyle = rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillRect(margin, y, tableWidth, rowH);

    const cells = [
      formatDateDMY(row.examDate, language),
      localizeDayName(row.dayName || getDayNameFromISO(row.examDate).en, language),
      ...CLASS_LIST.map((c) => String(row.subjects?.[c] || '').trim()),
    ];

    cells.forEach((val, cIdx) => {
      const cw = colWidths[cIdx];
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, cw, rowH);

      ctx.textAlign = 'center';
      if (cIdx >= 2 && !val) {
        ctx.fillStyle = '#DC2626';
        ctx.font = 'bold 20px Inter, sans-serif';
        ctx.fillText('✕', x + cw / 2, y + 38);
      } else {
        ctx.fillStyle = cIdx < 2 ? '#0B3B8C' : '#111827';
        ctx.font = cIdx < 2 ? 'bold 15px Inter, "Noto Sans Bengali", sans-serif' : '600 14px Inter, "Noto Sans Bengali", sans-serif';
        const lines = wrapCanvasText(ctx, val, cw - 14).slice(0, 2);
        const startY = lines.length === 1 ? y + 36 : y + 26;
        lines.forEach((line, lIdx) => {
          ctx.fillText(line, x + cw / 2, startY + lIdx * 18);
        });
      }
      x += cw;
    });
    y += rowH;
  });

  // Footer signature
  const sigX = width - margin - 140;
  const sigBaseY = height - 80;
  if (sigImg) {
    ctx.drawImage(sigImg, sigX - 70, sigBaseY - 48, 140, 42);
  }
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sigX - 110, sigBaseY);
  ctx.lineTo(sigX + 110, sigBaseY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${getLocalizedHeadteacherName(settings)}`,
    sigX,
    sigBaseY + 24
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B7280';
  ctx.font = '500 13px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? '✕ চিহ্নিত শ্রেণির উক্ত তারিখে কোনো পরীক্ষা নেই।' : 'Note: ✕ indicates No Exam scheduled for that class on the given date.'}`,
    margin,
    sigBaseY + 12
  );

  return canvas.toDataURL('image/png');
}

/**
 * Generates and downloads a high-resolution PNG of the official Teacher's Copy
 * (Master Routine across Play..Five with ❌ marks for no-exam cells).
 */
export async function downloadTeachersCopyPng(params: {
  sheet: MasterExamRoutineRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<void> {
  const dataUrl = await renderTeachersCopyToPngDataUrl(params);
  if (!dataUrl) return;
  const link = document.createElement('a');
  const safeSlug = params.sheet.examName.replace(/[^a-zA-Z0-9]+/g, '_');
  link.download = `CCS_Teachers_Copy_${safeSlug}.png`;
  link.href = dataUrl;
  link.click();
}

/**
 * Renders a high-resolution PNG Data URL of the class-specific Student's Copy
 * (strictly filtering out ❌ no-exam days).
 */
export async function renderStudentsCopyToPngDataUrl(params: {
  sheet: MasterExamRoutineRecord;
  className: string;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<string> {
  const { sheet, className, settings, schoolLogoUrl, language } = params;
  const meta = getOfficialPrintableMeta(settings);
  const entries = extractClassRoutineEntries(sheet, className);

  const width = 1100;
  const margin = 56;
  const tableWidth = width - margin * 2;
  const headerH = 245;
  const tableHeadH = 50;
  const rowH = 54;
  const footerH = 150;
  const height = Math.max(760, headerH + tableHeadH + Math.max(1, entries.length) * rowH + footerH + 60);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, width - 44, height - 44);

  const logoImg = await loadCanvasImage(schoolLogoUrl);
  const sigImg = await loadCanvasImage(settings.headteacherSignature);

  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 44, 88, 40, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 4, 48, 80, 80);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 44, 88, 40, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = 'bold 28px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, width / 2, 74);

  ctx.fillStyle = '#4B5563';
  ctx.font = '600 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, width / 2, 100);

  ctx.fillStyle = '#111827';
  ctx.font = '600 14px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, width / 2, 124);

  const examTitle = localizeMasterExamTitle(sheet.examKey, sheet.examName, sheet.session, language);
  const classLabel = localizeClassName(className, language);
  const badgeText =
    language === 'bn'
      ? `পরীক্ষার রুটিন — শিক্ষার্থীর কপি (${classLabel})`
      : `EXAMINATION ROUTINE — STUDENT'S COPY (${classLabel.toUpperCase()})`;

  ctx.fillStyle = '#0B3B8C';
  ctx.fillRect(width / 2 - 300, 140, 600, 34);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(badgeText, width / 2, 163);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 19px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(examTitle, width / 2, 204);

  ctx.fillStyle = '#374151';
  ctx.font = '600 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'পরীক্ষার সময়:' : 'Exam Time:'} ${formatExamTimeRange(sheet.startTime, sheet.endTime, language)}`,
    width / 2,
    230
  );

  // Columns: Date (DD/MM/YYYY) | Day Name | Time | Subject
  const colWidths = [190, 190, 260, tableWidth - 640];
  const headers = [
    language === 'bn' ? 'তারিখ' : 'Date',
    language === 'bn' ? 'বার' : 'Day Name',
    language === 'bn' ? 'সময়' : 'Exam Time',
    language === 'bn' ? 'বিষয়' : 'Subject',
  ];

  let y = headerH;
  let x = margin;
  ctx.fillStyle = '#E7F3FF';
  ctx.fillRect(margin, y, tableWidth, tableHeadH);
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 1.5;

  headers.forEach((h, idx) => {
    const cw = colWidths[idx];
    ctx.strokeRect(x, y, cw, tableHeadH);
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'bold 16px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = idx === 3 ? 'left' : 'center';
    ctx.fillText(h, idx === 3 ? x + 16 : x + cw / 2, y + 31);
    x += cw;
  });
  y += tableHeadH;

  if (entries.length === 0) {
    ctx.strokeStyle = '#CBD5E1';
    ctx.strokeRect(margin, y, tableWidth, rowH);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6B7280';
    ctx.font = '600 15px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      language === 'bn' ? 'এই শ্রেণির জন্য কোনো পরীক্ষা নির্ধারিত নেই।' : 'No exams scheduled for this class.',
      width / 2,
      y + 33
    );
  } else {
    entries.forEach((entry, idx) => {
      x = margin;
      ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      ctx.fillRect(margin, y, tableWidth, rowH);

      const vals = [
        formatDateDMY(entry.examDate, language),
        localizeDayName(entry.dayName, language),
        formatExamTimeRange(entry.startTime, entry.endTime, language),
        entry.subjectCode ? `${entry.subjectCode} - ${entry.subject}` : entry.subject,
      ];

      vals.forEach((v, cIdx) => {
        const cw = colWidths[cIdx];
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cw, rowH);

        ctx.fillStyle = cIdx === 0 ? '#0B3B8C' : '#111827';
        ctx.font = cIdx === 3 || cIdx === 0 ? 'bold 15px Inter, "Noto Sans Bengali", sans-serif' : '600 15px Inter, "Noto Sans Bengali", sans-serif';
        ctx.textAlign = cIdx === 3 ? 'left' : 'center';
        ctx.fillText(v, cIdx === 3 ? x + 16 : x + cw / 2, y + 33);
        x += cw;
      });
      y += rowH;
    });
  }

  // Signature
  const sigX = width - margin - 135;
  const sigBaseY = height - 80;
  if (sigImg) {
    ctx.drawImage(sigImg, sigX - 70, sigBaseY - 48, 140, 42);
  }
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sigX - 105, sigBaseY);
  ctx.lineTo(sigX + 105, sigBaseY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${getLocalizedHeadteacherName(settings)}`,
    sigX,
    sigBaseY + 24
  );

  return canvas.toDataURL('image/png');
}

/**
 * Generates and downloads a high-resolution PNG of the class-specific Student's Copy
 * (strictly filtering out ❌ no-exam days).
 */
export async function downloadStudentsCopyPng(params: {
  sheet: MasterExamRoutineRecord;
  className: string;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<void> {
  const dataUrl = await renderStudentsCopyToPngDataUrl(params);
  if (!dataUrl) return;
  const link = document.createElement('a');
  const safeSlug = params.sheet.examName.replace(/[^a-zA-Z0-9]+/g, '_');
  link.download = `CCS_Students_Copy_${params.className}_${safeSlug}.png`;
  link.href = dataUrl;
  link.click();
}
