import {
  CLASS_LIST,
  OFFICIAL_EXAMINATIONS,
  OFFICIAL_SUBJECTS,
  type ExamRoutineDateRow,
  type MarkSystemConfig,
  type MasterExamRoutineRecord,
  type SchoolSettings,
} from '../types';
import { createA4LandscapePdfBlobFromJpegDataUrl } from './documentExport';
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

const WEEKDAYS_EN_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const WEEKDAYS_BN = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
] as const;

const WEEKDAYS_BN_SHORT = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'] as const;

const COMPACT_CLASS_EN: Record<string, string> = {
  Play: 'Play',
  Nursery: 'Nurs.',
  One: 'One',
  Two: 'Two',
  Three: 'Three',
  Four: 'Four',
  Five: 'Five',
};

const COMPACT_CLASS_BN: Record<string, string> = {
  Play: 'প্লে',
  Nursery: 'নার্স.',
  One: '১ম',
  Two: '২য়',
  Three: '৩য়',
  Four: '৪র্থ',
  Five: '৫ম',
};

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

export function localizeShortDayName(dayNameEn: string, language: AppLang): string {
  if (!dayNameEn) return '—';
  const idx = WEEKDAYS_EN.findIndex((d) => d.toLowerCase() === dayNameEn.trim().toLowerCase());
  if (idx === -1) return dayNameEn.slice(0, 3);
  return language === 'bn' ? WEEKDAYS_BN_SHORT[idx] : WEEKDAYS_EN_SHORT[idx];
}

export function localizeCompactClassName(className: string, language: AppLang): string {
  if (language === 'bn') {
    return COMPACT_CLASS_BN[className] || localizeClassName(className, language);
  }
  return COMPACT_CLASS_EN[className] || className;
}

export function formatCompactDateDMY(isoDate: string, language: AppLang): string {
  const match = String(isoDate || '')
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return formatDateDMY(isoDate, language);
  const shortYear = match[1].slice(2);
  return fmtDigits(`${match[3]}/${match[2]}/${shortYear}`, language);
}

export function formatTime12h(hhmm: string, language: AppLang): string {
  const match = String(hhmm || '')
    .trim()
    .match(/^(\d{1,2}):(\d{2})/);
  if (!match) return hhmm ? fmtDigits(hhmm, language) : '';
  const h24 = Number(match[1]);
  const min = match[2];
  if (!Number.isFinite(h24)) return fmtDigits(hhmm, language);
  const period =
    h24 >= 12 ? (language === 'bn' ? 'অপরাহ্ন' : 'PM') : language === 'bn' ? 'পূর্বাহ্ন' : 'AM';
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
 * Extracts a clean, class-specific Admit Card routine from an approved
 * Master Exam Routine, strictly filtering out `✕` (No Exam) days.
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
    if (!rawSub) continue; // Filter out No Exam days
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

export interface RenderedExamRoutineAssets {
  pngDataUrl: string;
  jpegDataUrl: string;
  width: number;
  height: number;
}

/**
 * Renders a unified, single-page A4 Landscape (1754x1240) high-resolution Routine Sheet
 * showing ALL 7 classes (Play, Nursery, One, Two, Three, Four, Five) together for both
 * Teacher's Copy and Student's Copy.
 */
export async function renderUnifiedExamRoutineA4Assets(params: {
  sheet: MasterExamRoutineRecord;
  copyType: 'teachers' | 'students';
  highlightClass?: string;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<RenderedExamRoutineAssets | null> {
  const { sheet, copyType, highlightClass, settings, schoolLogoUrl, language } = params;
  const meta = getOfficialPrintableMeta(settings);
  const rows = sortRoutineRows(sheet.rows);

  // Strict A4 Landscape proportions (297mm x 210mm @ 150 DPI)
  const width = 1754;
  const height = 1240;
  const margin = 52;
  const tableWidth = width - margin * 2; // 1650px
  const headerH = 228;
  const tableHeadH = 54;
  const footerReservedH = 148;
  const availableRowsH = height - headerH - tableHeadH - footerReservedH - 36;
  const rowCount = Math.max(1, rows.length);
  const rowH = Math.max(36, Math.min(64, Math.floor(availableRowsH / rowCount)));
  const subjectFontSize = rowH <= 42 ? 12 : rowH <= 50 ? 13 : 14;
  const dateFontSize = rowH <= 42 ? 13 : 14;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer institutional frame
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, width - 44, height - 44);
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(30, 30, width - 60, height - 60);

  const logoImg = await loadCanvasImage(schoolLogoUrl);
  const sigImg = await loadCanvasImage(settings.headteacherSignature);

  // Logo on top-left
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 50, 90, 44, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 6, 46, 88, 88);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 50, 90, 44, 0, Math.PI * 2);
    ctx.stroke();
  }

  // School Institutional Header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = 'bold 34px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, width / 2, 74);

  ctx.fillStyle = '#374151';
  ctx.font = '600 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, width / 2, 102);

  ctx.fillStyle = '#111827';
  ctx.font = '600 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, width / 2, 126);

  // Copy Banner + Exam Title
  const examTitle = localizeMasterExamTitle(sheet.examKey, sheet.examName, sheet.session, language);
  const isStudentCopy = copyType === 'students';
  const copyLabel = isStudentCopy
    ? language === 'bn'
      ? `পরীক্ষার রুটিন — শিক্ষার্থীর কপি (সকল শ্রেণি: প্লে – ৫ম)`
      : `EXAMINATION ROUTINE — STUDENT'S COPY (ALL CLASSES: PLAY – FIVE)`
    : language === 'bn'
      ? `পরীক্ষার রুটিন — শিক্ষকের কপি (সকল শ্রেণি: প্লে – ৫ম)`
      : `EXAMINATION ROUTINE — TEACHER'S COPY (ALL CLASSES: PLAY – FIVE)`;

  ctx.fillStyle = '#0B3B8C';
  ctx.fillRect(width / 2 - 380, 142, 760, 36);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(copyLabel, width / 2, 166);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px Inter, "Noto Sans Bengali", sans-serif';
  const timeText = formatExamTimeRange(sheet.startTime, sheet.endTime, language);
  ctx.fillText(
    `${examTitle}   |   ${language === 'bn' ? 'পরীক্ষার সময়:' : 'Exam Time:'} ${timeText}`,
    width / 2,
    208
  );

  // Columns: Date | Day | Play | Nursery | One | Two | Three | Four | Five (sum = 1650px)
  const colWidths = [164, 146, 191, 191, 191, 191, 192, 192, 192];
  const headers = [
    language === 'bn' ? 'তারিখ' : 'Date',
    language === 'bn' ? 'বার' : 'Day',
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
    const clsName = idx >= 2 ? CLASS_LIST[idx - 2] : '';
    const isHighlighted = isStudentCopy && Boolean(highlightClass) && clsName === highlightClass;
    if (isHighlighted) {
      ctx.fillStyle = '#BFDBFE';
      ctx.fillRect(x, y, cw, tableHeadH);
    }
    ctx.strokeStyle = '#0B3B8C';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, cw, tableHeadH);
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'bold 16px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(h, x + cw / 2, y + 34);
    x += cw;
  });
  y += tableHeadH;

  rows.forEach((row, rIdx) => {
    x = margin;
    const baseRowBg = rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillStyle = baseRowBg;
    ctx.fillRect(margin, y, tableWidth, rowH);

    const cells = [
      formatDateDMY(row.examDate, language),
      localizeDayName(row.dayName || getDayNameFromISO(row.examDate).en, language),
      ...CLASS_LIST.map((c) => String(row.subjects?.[c] || '').trim()),
    ];

    cells.forEach((val, cIdx) => {
      const cw = colWidths[cIdx];
      const clsName = cIdx >= 2 ? CLASS_LIST[cIdx - 2] : '';
      const isHighlighted = isStudentCopy && Boolean(highlightClass) && clsName === highlightClass;
      if (isHighlighted) {
        ctx.fillStyle = rIdx % 2 === 0 ? '#EFF6FF' : '#E0ECFF';
        ctx.fillRect(x, y, cw, rowH);
      }

      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, cw, rowH);

      ctx.textAlign = 'center';
      if (cIdx >= 2 && !val) {
        ctx.fillStyle = '#DC2626';
        ctx.font = `bold ${Math.min(18, subjectFontSize + 4)}px Inter, sans-serif`;
        ctx.fillText('✕', x + cw / 2, y + rowH / 2 + 6);
      } else {
        ctx.fillStyle = cIdx < 2 ? '#0B3B8C' : '#111827';
        ctx.font =
          cIdx < 2
            ? `bold ${dateFontSize}px Inter, "Noto Sans Bengali", sans-serif`
            : `600 ${subjectFontSize}px Inter, "Noto Sans Bengali", sans-serif`;
        const lines = wrapCanvasText(ctx, val, cw - 14).slice(0, 2);
        const lineStep = subjectFontSize + 4;
        const startY =
          lines.length === 1
            ? y + rowH / 2 + Math.round(subjectFontSize * 0.35)
            : y + rowH / 2 - Math.round(lineStep * 0.15);
        lines.forEach((line, lIdx) => {
          ctx.fillText(line, x + cw / 2, startY + lIdx * lineStep);
        });
      }
      x += cw;
    });
    y += rowH;
  });

  // Footer signature pinned cleanly at bottom of the A4 Landscape page
  const sigX = width - margin - 150;
  const sigBaseY = height - 86;
  if (sigImg) {
    ctx.drawImage(sigImg, sigX - 75, sigBaseY - 48, 150, 44);
  }
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sigX - 115, sigBaseY);
  ctx.lineTo(sigX + 115, sigBaseY);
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
    language === 'bn'
      ? 'বিঃদ্রঃ ✕ চিহ্নিত শ্রেণির উক্ত তারিখে কোনো পরীক্ষা নেই।'
      : 'Note: ✕ indicates No Exam scheduled for that class on the given date.',
    margin,
    sigBaseY + 8
  );

  if (sheet.headteacherApprovedAt) {
    ctx.fillStyle = '#374151';
    ctx.font = '600 13px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      `${language === 'bn' ? 'অনুমোদনের তারিখ:' : 'Approved Date:'} ${formatDateDMY(
        sheet.headteacherApprovedAt.slice(0, 10),
        language
      )}`,
      margin,
      sigBaseY + 28
    );
  }

  return {
    pngDataUrl: canvas.toDataURL('image/png'),
    jpegDataUrl: canvas.toDataURL('image/jpeg', 0.94),
    width,
    height,
  };
}

/**
 * Renders a high-resolution A4 Landscape PNG Data URL of the official Teacher's Copy
 * (Master Routine across Play..Five).
 */
export async function renderTeachersCopyToPngDataUrl(params: {
  sheet: MasterExamRoutineRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<string> {
  const assets = await renderUnifiedExamRoutineA4Assets({
    ...params,
    copyType: 'teachers',
  });
  return assets?.pngDataUrl || '';
}

/**
 * Renders a high-resolution A4 Landscape PNG Data URL of the official Student's Copy
 * showing ALL 7 classes (Play..Five) together consistently on one page.
 */
export async function renderStudentsCopyToPngDataUrl(params: {
  sheet: MasterExamRoutineRecord;
  className?: string;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<string> {
  const assets = await renderUnifiedExamRoutineA4Assets({
    sheet: params.sheet,
    copyType: 'students',
    highlightClass: params.className,
    settings: params.settings,
    schoolLogoUrl: params.schoolLogoUrl,
    language: params.language,
  });
  return assets?.pngDataUrl || '';
}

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
  link.download = `CCSC_Teachers_Copy_${safeSlug}.png`;
  link.href = dataUrl;
  link.click();
}

export async function downloadStudentsCopyPng(params: {
  sheet: MasterExamRoutineRecord;
  className?: string;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<void> {
  const dataUrl = await renderStudentsCopyToPngDataUrl(params);
  if (!dataUrl) return;
  const link = document.createElement('a');
  const safeSlug = params.sheet.examName.replace(/[^a-zA-Z0-9]+/g, '_');
  link.download = `CCSC_Students_Copy_${safeSlug}.png`;
  link.href = dataUrl;
  link.click();
}

function triggerPdfBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadTeachersCopyA4Pdf(params: {
  sheet: MasterExamRoutineRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<void> {
  const assets = await renderUnifiedExamRoutineA4Assets({
    ...params,
    copyType: 'teachers',
  });
  if (!assets) return;
  const pdfBlob = createA4LandscapePdfBlobFromJpegDataUrl(
    assets.jpegDataUrl,
    assets.width,
    assets.height
  );
  const safeSlug = params.sheet.examName.replace(/[^a-zA-Z0-9]+/g, '_');
  triggerPdfBlobDownload(pdfBlob, `CCSC_Teachers_Copy_${safeSlug}_A4.pdf`);
}

export async function downloadStudentsCopyA4Pdf(params: {
  sheet: MasterExamRoutineRecord;
  className?: string;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<void> {
  const assets = await renderUnifiedExamRoutineA4Assets({
    sheet: params.sheet,
    copyType: 'students',
    highlightClass: params.className,
    settings: params.settings,
    schoolLogoUrl: params.schoolLogoUrl,
    language: params.language,
  });
  if (!assets) return;
  const pdfBlob = createA4LandscapePdfBlobFromJpegDataUrl(
    assets.jpegDataUrl,
    assets.width,
    assets.height
  );
  const safeSlug = params.sheet.examName.replace(/[^a-zA-Z0-9]+/g, '_');
  triggerPdfBlobDownload(pdfBlob, `CCSC_Students_Copy_${safeSlug}_A4.pdf`);
}
