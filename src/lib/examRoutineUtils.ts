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
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  downloadPDF,
  downloadUniversalDataUrl,
  loadSafeCanvasImage,
  sanitizeDownloadFilename,
} from './universalDownload';
import { buildExamRoutinePrintUrl } from './printDocRoute';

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
 * Extracts a clean, class-specific exam routine from an approved
 * Master Exam Routine, strictly filtering out no-exam ("-", "✕", empty) days.
 */
export function extractClassRoutineEntries(
  sheet: MasterExamRoutineRecord | null | undefined,
  className: string,
  markSystem?: MarkSystemConfig
): ClassStudentRoutineEntry[] {
  if (!sheet || !Array.isArray(sheet.rows)) return [];
  const sorted = sortRoutineRows(sheet.rows);
  const classRules = markSystem?.classes?.[className] || [];
  const out: ClassStudentRoutineEntry[] = [];
  for (const row of sorted) {
    const rawSub = String(row.subjects?.[className] || '').trim();
    if (
      !rawSub ||
      rawSub === '-' ||
      rawSub === '—' ||
      rawSub === '–' ||
      rawSub === '✕' ||
      rawSub === '×' ||
      /^no\s*exam$/i.test(rawSub)
    ) {
      continue; // Skip any exam dates where the selected class has no exam
    }
    const matchedRule = classRules.find(
      (r) => r.name.trim().toLowerCase() === rawSub.toLowerCase()
    );
    const resolved = resolveOfficialSubject(rawSub);
    const isOfficial = OFFICIAL_SUBJECTS.some(
      (s) =>
        s.code === resolved.code &&
        (s.name.toLowerCase() === rawSub.toLowerCase() ||
          s.name.toLowerCase() === resolved.name.toLowerCase())
    );
    const dayName = row.dayName || getDayNameFromISO(row.examDate).en;
    const resolvedCode = matchedRule?.code || (isOfficial ? resolved.code : undefined);
    const resolvedName = matchedRule?.name || (isOfficial ? resolved.name : rawSub);
    out.push({
      id: `${sheet.id}_${row.id}_${className}`,
      examDate: row.examDate,
      dayName,
      startTime: sheet.startTime,
      endTime: sheet.endTime,
      subject: resolvedName,
      subjectCode: resolvedCode,
    });
  }
  return out;
}

export function formatStudentRoutineSubjectLabel(entry: {
  subject: string;
  subjectCode?: string;
}): string {
  const code = String(entry.subjectCode || '').trim();
  const name = String(entry.subject || '').trim();
  if (code && name && !name.startsWith(code)) {
    return `${code} - ${name}`;
  }
  return name || code || '—';
}

export function createEmptySubjectsMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const cls of CLASS_LIST) {
    map[cls] = '';
  }
  return map;
}

function loadCanvasImage(
  src?: string,
  fallbackDataUrl?: string
): Promise<HTMLImageElement | null> {
  return loadSafeCanvasImage(src, fallbackDataUrl);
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

  const dpiScale = 2; // Crisp 300 DPI (3508 x 2480 px)
  const canvas = document.createElement('canvas');
  canvas.width = width * dpiScale;
  canvas.height = height * dpiScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(dpiScale, dpiScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer institutional frame
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, width - 44, height - 44);
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(30, 30, width - 60, height - 60);

  const logoImg = await loadCanvasImage(schoolLogoUrl, FALLBACK_SCHOOL_LOGO_SVG_DATA_URL);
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

  ctx.fillStyle = '#000000';
  ctx.font = '700 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, width / 2, 102);

  ctx.fillStyle = '#000000';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, width / 2, 126);

  // Copy Banner + Exam Title
  const examTitle = localizeMasterExamTitle(sheet.examKey, sheet.examName, sheet.session, language);
  const isStudentCopy = copyType === 'students';
  const copyLabel = isStudentCopy
    ? language === 'bn'
      ? `পরীক্ষার রুটিন — শিক্ষার্থীর কপি (সকল শ্রেণি: প্লে – ৫ম)`
      : `EXAMINATION ROUTINE — STUDENT'S COPY (ALL CLASSES: PLAY – FIVE)`
    : language === 'bn'
      ? `মাস্টার পরীক্ষার রুটিন (সকল শ্রেণি: প্লে – ৫ম)`
      : `MASTER EXAMINATION ROUTINE (ALL CLASSES: PLAY – FIVE)`;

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

      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x, y, cw, rowH);

      ctx.textAlign = 'center';
      if (cIdx >= 2 && !val) {
        ctx.fillStyle = '#B91C1C';
        ctx.font = `bold ${Math.min(18, subjectFontSize + 4)}px Inter, sans-serif`;
        ctx.fillText('✕', x + cw / 2, y + rowH / 2 + 6);
      } else {
        ctx.fillStyle = cIdx < 2 ? '#0B3B8C' : '#000000';
        ctx.font =
          cIdx < 2
            ? `800 ${dateFontSize}px Inter, "Noto Sans Bengali", sans-serif`
            : `700 ${subjectFontSize}px Inter, "Noto Sans Bengali", sans-serif`;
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
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(sigX - 115, sigBaseY);
  ctx.lineTo(sigX + 115, sigBaseY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${getLocalizedHeadteacherName(settings)}`,
    sigX,
    sigBaseY + 24
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = '#000000';
  ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn'
      ? 'বিঃদ্রঃ ✕ চিহ্নিত শ্রেণির উক্ত তারিখে কোনো পরীক্ষা নেই।'
      : 'Note: ✕ indicates No Exam scheduled for that class on the given date.',
    margin,
    sigBaseY + 8
  );

  if (sheet.headteacherApprovedAt) {
    ctx.fillStyle = '#000000';
    ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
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
    jpegDataUrl: canvas.toDataURL('image/jpeg', 0.98),
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Renders a clean, single-class A4 Portrait (1240x1754) high-resolution Student's Copy
 * Routine Sheet with 4 columns: Date | Day | Subject Code & Name | Exam Time.
 * Automatically filters out any dates where the selected class has no exam.
 */
export async function renderStudentSingleClassRoutineA4Assets(params: {
  sheet: MasterExamRoutineRecord;
  className?: string;
  markSystem?: MarkSystemConfig;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<RenderedExamRoutineAssets | null> {
  const { sheet, markSystem, settings, schoolLogoUrl, language } = params;
  const targetClass = String(params.className || 'Play').trim() || 'Play';
  const meta = getOfficialPrintableMeta(settings);
  const entries = extractClassRoutineEntries(sheet, targetClass, markSystem);

  // Strict A4 Portrait proportions (210mm x 297mm @ 150 DPI)
  const width = 1240;
  const height = 1754;
  const margin = 64;
  const tableWidth = width - margin * 2; // 1112px

  const dpiScale = 2; // Crisp 300 DPI (2480 x 3508 px)
  const canvas = document.createElement('canvas');
  canvas.width = width * dpiScale;
  canvas.height = height * dpiScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(dpiScale, dpiScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer institutional double frame
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, width - 48, height - 48);
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(34, 34, width - 68, height - 68);

  const logoImg = await loadCanvasImage(schoolLogoUrl, FALLBACK_SCHOOL_LOGO_SVG_DATA_URL);
  const sigImg = await loadCanvasImage(settings.headteacherSignature);

  // School Logo on top-left
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 52, 114, 46, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 6, 68, 92, 92);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 52, 114, 46, 0, Math.PI * 2);
    ctx.stroke();
  }

  // School Institutional Header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = 'bold 32px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, width / 2 + 24, 92);

  ctx.fillStyle = '#000000';
  ctx.font = '700 17px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, width / 2 + 24, 124);

  ctx.fillStyle = '#000000';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, width / 2 + 24, 152);

  // Divider line under institutional header
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(margin, 180);
  ctx.lineTo(width - margin, 180);
  ctx.stroke();

  // Official Routine Header Banner
  const bannerLabel =
    language === 'bn'
      ? `পরীক্ষার রুটিন - শিক্ষার্থীর কপি (শ্রেণি: ${localizeClassName(targetClass, 'bn')})`
      : `EXAMINATION ROUTINE - STUDENT'S COPY (CLASS: ${targetClass.toUpperCase()})`;

  const bannerY = 204;
  const bannerH = 48;
  ctx.fillStyle = '#0B3B8C';
  ctx.fillRect(margin, bannerY, tableWidth, bannerH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 20px Inter, "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(bannerLabel, width / 2, bannerY + 31);

  // Examination Title & Summary Strip
  const examTitle = localizeMasterExamTitle(sheet.examKey, sheet.examName, sheet.session, language);
  const timeRangeDisplay = formatExamTimeRange(sheet.startTime, sheet.endTime, language).replace(
    /\s*–\s*/g,
    ' - '
  );
  const localizedClass = localizeClassName(targetClass, language);

  ctx.fillStyle = '#F0F6FF';
  ctx.fillRect(margin, bannerY + bannerH + 14, tableWidth, 74);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(margin, bannerY + bannerH + 14, tableWidth, 74);

  ctx.fillStyle = '#0B3B8C';
  ctx.font = 'bold 22px Inter, "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(examTitle, width / 2, bannerY + bannerH + 45);

  ctx.fillStyle = '#000000';
  ctx.font = '700 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'শ্রেণি:' : 'Class:'} ${localizedClass}   |   ${
      language === 'bn' ? 'পরীক্ষার সময়:' : 'Exam Time:'
    } ${timeRangeDisplay}   |   ${language === 'bn' ? 'মোট পরীক্ষা:' : 'Total Exams:'} ${fmtDigits(
      entries.length,
      language
    )}`,
    width / 2,
    bannerY + bannerH + 74
  );

  // Clean 4-Column A4 Table: Date | Day | Subject Code & Name | Exam Time (sum = 1112px)
  const colWidths = [202, 186, 444, 280];
  const headers = [
    language === 'bn' ? 'তারিখ' : 'Date',
    language === 'bn' ? 'বার' : 'Day',
    language === 'bn' ? 'বিষয় কোড ও নাম' : 'Subject Code & Name',
    language === 'bn' ? 'পরীক্ষার সময়' : 'Exam Time',
  ];

  let y = bannerY + bannerH + 112; // ~364
  const tableHeadH = 56;
  const footerReservedH = 260;
  const availableRowsH = height - y - tableHeadH - footerReservedH;
  const displayRowCount = Math.max(1, entries.length);
  const rowH = Math.max(46, Math.min(72, Math.floor(availableRowsH / displayRowCount)));
  const cellFontSize = rowH <= 52 ? 16 : 18;

  // Header row
  let x = margin;
  ctx.fillStyle = '#E7F3FF';
  ctx.fillRect(margin, y, tableWidth, tableHeadH);
  headers.forEach((h, idx) => {
    const cw = colWidths[idx];
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, cw, tableHeadH);
    ctx.fillStyle = '#000000';
    ctx.font = '800 18px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = idx === 2 ? 'left' : 'center';
    ctx.fillText(h, idx === 2 ? x + 18 : x + cw / 2, y + 35);
    x += cw;
  });
  y += tableHeadH;

  if (entries.length === 0) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(margin, y, tableWidth, 84);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(margin, y, tableWidth, 84);
    ctx.fillStyle = '#000000';
    ctx.font = '700 18px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      language === 'bn'
        ? `${localizedClass} শ্রেণির জন্য কোনো পরীক্ষার তারিখ নির্ধারিত নেই।`
        : `No exam dates scheduled for Class ${targetClass} in this routine.`,
      width / 2,
      y + 48
    );
    y += 84;
  } else {
    entries.forEach((entry, rIdx) => {
      x = margin;
      ctx.fillStyle = rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      ctx.fillRect(margin, y, tableWidth, rowH);

      const entryTime = formatExamTimeRange(
        entry.startTime || sheet.startTime,
        entry.endTime || sheet.endTime,
        language
      ).replace(/\s*–\s*/g, ' - ');

      const rowCells = [
        formatDateDMY(entry.examDate, language),
        localizeDayName(entry.dayName || getDayNameFromISO(entry.examDate).en, language),
        formatStudentRoutineSubjectLabel(entry),
        entryTime,
      ];

      rowCells.forEach((val, cIdx) => {
        const cw = colWidths[cIdx];
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.25;
        ctx.strokeRect(x, y, cw, rowH);

        ctx.fillStyle = cIdx === 0 ? '#0B3B8C' : '#000000';
        ctx.font =
          cIdx === 0 || cIdx === 2
            ? `800 ${cellFontSize}px Inter, "Noto Sans Bengali", sans-serif`
            : `700 ${cellFontSize - 1}px Inter, "Noto Sans Bengali", sans-serif`;

        const isSubjectCol = cIdx === 2;
        ctx.textAlign = isSubjectCol ? 'left' : 'center';
        const textMaxW = cw - (isSubjectCol ? 32 : 16);
        const lines = wrapCanvasText(ctx, val, textMaxW).slice(0, 2);
        const lineStep = cellFontSize + 6;
        const startY =
          lines.length === 1
            ? y + rowH / 2 + Math.round(cellFontSize * 0.35)
            : y + rowH / 2 - Math.round(lineStep * 0.15);

        lines.forEach((line, lIdx) => {
          ctx.fillText(line, isSubjectCol ? x + 18 : x + cw / 2, startY + lIdx * lineStep);
        });
        x += cw;
      });
      y += rowH;
    });
  }

  // Important Instructions Note Box above Footer
  const noteTopY = Math.min(height - 236, Math.max(y + 30, height - 290));
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(margin, noteTopY, tableWidth, 84);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(margin, noteTopY, tableWidth, 84);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn' ? 'শিক্ষার্থীদের জন্য নির্দেশনা:' : 'Instructions for Students:',
    margin + 18,
    noteTopY + 28
  );
  ctx.fillStyle = '#000000';
  ctx.font = '600 14px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn'
      ? '১। পরীক্ষা শুরুর কমপক্ষে ১৫ মিনিট পূর্বে প্রবেশপত্রসহ পরীক্ষাকক্ষে উপস্থিত হতে হবে।'
      : '1. Students must enter the examination hall at least 15 minutes before the exam starts with their Admit Card.',
    margin + 18,
    noteTopY + 52
  );
  ctx.fillText(
    language === 'bn'
      ? '২। কেবলমাত্র নির্ধারিত পরীক্ষার তারিখে বিদ্যালয়ের ইউনিফর্ম পরিধান করে উপস্থিত হতে হবে।'
      : '2. Only dates with scheduled exams for this class are listed above. School uniform is mandatory.',
    margin + 18,
    noteTopY + 72
  );

  // Footer Signature pinned cleanly at bottom of the A4 Portrait page
  const sigX = width - margin - 155;
  const sigBaseY = height - 102;
  if (sigImg) {
    ctx.drawImage(sigImg, sigX - 80, sigBaseY - 50, 160, 46);
  }
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(sigX - 125, sigBaseY);
  ctx.lineTo(sigX + 125, sigBaseY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${getLocalizedHeadteacherName(settings)}`,
    sigX,
    sigBaseY + 26
  );

  if (sheet.headteacherApprovedAt) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      `${language === 'bn' ? 'অনুমোদনের তারিখ:' : 'Approved Date:'} ${formatDateDMY(
        sheet.headteacherApprovedAt.slice(0, 10),
        language
      )}`,
      margin,
      sigBaseY + 22
    );
  }

  return {
    pngDataUrl: canvas.toDataURL('image/png'),
    jpegDataUrl: canvas.toDataURL('image/jpeg', 0.98),
    width: canvas.width,
    height: canvas.height,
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
 * Renders a high-resolution A4 Portrait PNG Data URL of the official Student's Copy
 * showing ONLY the selected class's 4-column schedule (no-exam dates filtered out).
 */
export async function renderStudentsCopyToPngDataUrl(params: {
  sheet: MasterExamRoutineRecord;
  className?: string;
  markSystem?: MarkSystemConfig;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<string> {
  const assets = await renderStudentSingleClassRoutineA4Assets({
    sheet: params.sheet,
    className: params.className,
    markSystem: params.markSystem,
    settings: params.settings,
    schoolLogoUrl: params.schoolLogoUrl,
    language: params.language,
  });
  return assets?.pngDataUrl || '';
}

export function buildStudentsCopyPdfFilename(className: string, examName: string): string {
  const safeClass = sanitizeDownloadFilename(className || 'Play', 'Class');
  const safeExam = sanitizeDownloadFilename(examName || 'Exam', 'Exam');
  return `Exam_Routine_Class_${safeClass}_${safeExam}.pdf`;
}

export function buildMasterRoutinePdfFilename(examName: string): string {
  const safeExam = sanitizeDownloadFilename(examName || 'Exam', 'Exam');
  return `Master_Routine_All_Classes_${safeExam}.pdf`;
}

export function getPublishedSheetSortKey(sheet: MasterExamRoutineRecord): string {
  const toIso = (val: unknown): string => {
    if (!val) return '';
    if (typeof val === 'string') {
      const parsed = Date.parse(val);
      return Number.isNaN(parsed) ? val : new Date(parsed).toISOString();
    }
    if (
      typeof val === 'object' &&
      val !== null &&
      'toDate' in val &&
      typeof (val as { toDate: () => Date }).toDate === 'function'
    ) {
      try {
        return (val as { toDate: () => Date }).toDate().toISOString();
      } catch {
        return '';
      }
    }
    return '';
  };
  const candidates = [
    toIso(sheet.updatedAt),
    toIso(sheet.headteacherApprovedAt),
    toIso(sheet.createdAt),
  ].filter(Boolean);
  if (candidates.length === 0) return '';
  candidates.sort((a, b) => b.localeCompare(a));
  return candidates[0];
}

export async function downloadTeachersCopyPng(params: {
  sheet: MasterExamRoutineRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<void> {
  const dataUrl = await renderTeachersCopyToPngDataUrl(params);
  if (!dataUrl) return;
  const safeSlug = sanitizeDownloadFilename(params.sheet.examName || 'Exam', 'Exam');
  await downloadUniversalDataUrl(
    dataUrl,
    `Master_Routine_All_Classes_${safeSlug}.png`,
    'image/png'
  );
}

export async function downloadStudentsCopyPng(params: {
  sheet: MasterExamRoutineRecord;
  className?: string;
  markSystem?: MarkSystemConfig;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<void> {
  const dataUrl = await renderStudentsCopyToPngDataUrl(params);
  if (!dataUrl) return;
  const safeClass = sanitizeDownloadFilename(params.className || 'Play', 'Class');
  const safeSlug = sanitizeDownloadFilename(params.sheet.examName || 'Exam', 'Exam');
  await downloadUniversalDataUrl(
    dataUrl,
    `Exam_Routine_Class_${safeClass}_${safeSlug}.png`,
    'image/png'
  );
}

export async function downloadTeachersCopyA4Pdf(params: {
  sheet: MasterExamRoutineRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<'shared' | 'downloaded' | 'cancelled' | void> {
  const assets = await renderUnifiedExamRoutineA4Assets({
    ...params,
    copyType: 'teachers',
  });
  if (!assets) return;
  const filename = buildMasterRoutinePdfFilename(params.sheet.examName);
  const externalPrintUrl = buildExamRoutinePrintUrl({
    sheet: params.sheet,
    copyType: 'master',
    settings: params.settings,
    language: params.language,
  });
  return downloadPDF(
    {
      imageDataUrl: assets.pngDataUrl || assets.jpegDataUrl,
      orientation: 'landscape',
      marginMm: 0,
    },
    filename,
    {
      dialogTitle: 'Open or Save Exam Routine PDF',
      externalPrintUrl,
    }
  );
}

export const downloadMasterRoutineA4Pdf = downloadTeachersCopyA4Pdf;

export async function downloadStudentsCopyA4Pdf(params: {
  sheet: MasterExamRoutineRecord;
  className?: string;
  markSystem?: MarkSystemConfig;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<'shared' | 'downloaded' | 'cancelled' | void> {
  const targetClass = String(params.className || 'Play').trim() || 'Play';
  const assets = await renderStudentSingleClassRoutineA4Assets({
    sheet: params.sheet,
    className: targetClass,
    markSystem: params.markSystem,
    settings: params.settings,
    schoolLogoUrl: params.schoolLogoUrl,
    language: params.language,
  });
  if (!assets) return;
  const filename = buildStudentsCopyPdfFilename(targetClass, params.sheet.examName);
  const externalPrintUrl = buildExamRoutinePrintUrl({
    sheet: params.sheet,
    copyType: 'student',
    className: targetClass,
    settings: params.settings,
    language: params.language,
  });
  return downloadPDF(
    {
      imageDataUrl: assets.pngDataUrl || assets.jpegDataUrl,
      orientation: 'portrait',
      marginMm: 0,
    },
    filename,
    {
      dialogTitle: 'Open or Save Exam Routine PDF',
      externalPrintUrl,
    }
  );
}
