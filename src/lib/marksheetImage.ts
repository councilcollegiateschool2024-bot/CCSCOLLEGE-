import QRCode from 'qrcode';
import { fmtDigits, localizeClassName, tx, type AppLang } from './i18n';
import { getLocalSchoolSettingsSync } from './markSystemStorage';
import {
  compareStudentsByMerit,
  extractEducationYear,
  extractResultYear,
  formatDateDMY,
  formatOrdinalRank,
  isMeritEligiblePassed,
  isSameExamBucket,
  localizeExamName,
  mergeAndRecalculateTabulationResults,
  normalizeExamKey,
  normalizeOfficialSchoolAddress,
  resolveActiveMarksheetSubjects,
  resolveAssignedClassTeacher,
  resolveSchoolLogoUrl,
  sanitizeHeadteacherName,
  sanitizeHeadteacherNameBn,
} from './utils';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  downloadUniversalDataUrl,
  loadSafeCanvasImage,
} from './universalDownload';
import type {
  ExamResultRecord,
  MarksheetVerificationRecord,
  SchoolSettings,
  StaffMember,
  StudentRecord,
  UserProfile,
} from '../types';

const SUBJECT_BN_MAP: Record<string, string> = {
  Bangla: 'বাংলা',
  English: 'ইংরেজি',
  Mathematics: 'গণিত',
  Math: 'গণিত',
  Science: 'বিজ্ঞান',
  'General Science': 'সাধারণ বিজ্ঞান',
  'Bangladesh & Global Studies': 'বাংলাদেশ ও বিশ্বপরিচয়',
  'Bangladesh and Global Studies': 'বাংলাদেশ ও বিশ্বপরিচয়',
  'Social Science': 'সমাজ বিজ্ঞান',
  Religion: 'ধর্ম ও নৈতিক শিক্ষা',
  'Islam & Moral Education': 'ইসলাম ও নৈতিক শিক্ষা',
  'Islam and Moral Education': 'ইসলাম ও নৈতিক শিক্ষা',
  'Hinduism & Moral Education': 'হিন্দুধর্ম ও নৈতিক শিক্ষা',
  'Hindu Religion': 'হিন্দুধর্ম ও নৈতিক শিক্ষা',
  'Christian Religion': 'খ্রিস্টধর্ম ও নৈতিক শিক্ষা',
  'Christian Religion and Moral Education': 'খ্রিস্টধর্ম ও নৈতিক শিক্ষা',
  'Christian Religion & Moral Education': 'খ্রিস্টধর্ম ও নৈতিক শিক্ষা',
  ICT: 'তথ্য ও যোগাযোগ প্রযুক্তি',
  Computer: 'কম্পিউটার',
  Drawing: 'চারু ও কারুকলা',
  'General Knowledge': 'সাধারণ জ্ঞান',
  Arabic: 'আরবি',
};

function localizeSubjectName(subject: string, lang: AppLang): string {
  if (lang !== 'bn') return subject;
  return SUBJECT_BN_MAP[subject] || subject;
}

export interface MarksheetVerifyQuery {
  resultId?: string;
  studentId?: string;
  exam?: string;
  year?: string;
}

export interface MarksheetVerifyUrlInput {
  resultId?: string;
  studentId?: string;
  examName?: string;
  exam?: string;
  session?: string;
  year?: string;
}

export function buildMarksheetVerifyUrl(input: string | MarksheetVerifyUrlInput): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://ccs-school.local';

  if (typeof input === 'string') {
    return `${origin}/?verifyMarksheet=${encodeURIComponent(input)}`;
  }

  const studentId = String(input.studentId || '').trim();
  const resultId = String(input.resultId || '').trim();
  const rawExam = String(input.exam || input.examName || '').trim();
  const examSlug = rawExam ? normalizeExamKey(rawExam) || rawExam : '';
  const year = String(
    input.year || extractResultYear({ examName: rawExam, session: input.session }) || extractEducationYear(input.session)
  ).trim();

  if (studentId) {
    const params = new URLSearchParams();
    params.set('verify_marksheet', studentId);
    if (examSlug) params.set('exam', examSlug);
    if (year) params.set('year', year);
    if (resultId) params.set('rid', resultId);
    return `${origin}/?${params.toString()}`;
  }

  return `${origin}/?verifyMarksheet=${encodeURIComponent(resultId)}`;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function buildMarksheetVerifyQueryFromSearch(search: string): MarksheetVerifyQuery | null {
  try {
    const params = new URLSearchParams(search);
    const verifyMarksheetSnake = (params.get('verify_marksheet') || '').trim();
    const verifyMarksheetCamel = (params.get('verifyMarksheet') || '').trim();
    const rid = (params.get('rid') || params.get('resultId') || '').trim();
    const exam = (params.get('exam') || params.get('examId') || '').trim();
    const year = (params.get('year') || params.get('session') || '').trim();

    if (params.has('verify_marksheet')) {
      return {
        studentId: verifyMarksheetSnake || undefined,
        exam: exam || undefined,
        year: year || undefined,
        resultId: rid && SAFE_ID_RE.test(rid) ? rid : undefined,
      };
    }

    if (params.has('verifyMarksheet')) {
      return {
        resultId: verifyMarksheetCamel || undefined,
        studentId: (params.get('studentId') || '').trim() || undefined,
        exam: exam || undefined,
        year: year || undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function parseMarksheetVerifyQueryFromQr(raw: string): MarksheetVerifyQuery | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;

  // Format 1: Legacy / short token CCS|MARKSHEET|<resultId>
  if (trimmed.startsWith('CCS|MARKSHEET|')) {
    const parts = trimmed.split('|');
    const id = String(parts[2] || '').trim();
    if (SAFE_ID_RE.test(id)) return { resultId: id };
  }

  // Format 2: Full verification URL .../?verify_marksheet=<studentId>&exam=<examId>&year=<year> or ?verifyMarksheet=<resultId>
  try {
    const url = new URL(trimmed);
    const parsed = buildMarksheetVerifyQueryFromSearch(url.search);
    if (parsed && (parsed.studentId || parsed.resultId)) return parsed;
  } catch {
    // Also match query string fragment if scanned without protocol
    const qIdx = trimmed.indexOf('?');
    if (qIdx >= 0) {
      const parsed = buildMarksheetVerifyQueryFromSearch(trimmed.slice(qIdx));
      if (parsed && (parsed.studentId || parsed.resultId)) return parsed;
    }
    const camelMatch = trimmed.match(/verifyMarksheet=([a-zA-Z0-9_-]{1,128})/);
    if (camelMatch && camelMatch[1]) return { resultId: camelMatch[1] };
    const snakeMatch = trimmed.match(/verify_marksheet=([a-zA-Z0-9_-]{1,128})/);
    if (snakeMatch && snakeMatch[1]) {
      const examMatch = trimmed.match(/[?&](?:exam|examId)=([^&#]+)/);
      const yearMatch = trimmed.match(/[?&](?:year|session)=([^&#]+)/);
      const ridMatch = trimmed.match(/[?&](?:rid|resultId)=([a-zA-Z0-9_-]{1,128})/);
      return {
        studentId: snakeMatch[1],
        exam: examMatch ? decodeURIComponent(examMatch[1]) : undefined,
        year: yearMatch ? decodeURIComponent(yearMatch[1]) : undefined,
        resultId: ridMatch ? ridMatch[1] : undefined,
      };
    }
  }
  return null;
}

export function parseMarksheetVerifyIdFromQr(raw: string): string | null {
  const query = parseMarksheetVerifyQueryFromQr(raw);
  if (!query) return null;
  return query.resultId || query.studentId || null;
}

export function buildMarksheetRecordFromLocalQuery(
  query: MarksheetVerifyQuery,
  allResults: ExamResultRecord[],
  allStudents: StudentRecord[],
  settings: SchoolSettings,
  allStaff: StaffMember[] = [],
  allUsers: UserProfile[] = []
): MarksheetVerificationRecord | null {
  if (!Array.isArray(allResults) || allResults.length === 0) return null;

  let matched: ExamResultRecord | undefined;

  if (query.resultId) {
    matched = allResults.find((r) => r.id === query.resultId);
  }

  if (!matched && query.studentId) {
    const cleanStuId = query.studentId.trim();
    const targetExamKey = query.exam ? normalizeExamKey(query.exam) : '';
    const targetYear = query.year ? extractEducationYear(query.year) : '';

    const studentResults = allResults.filter((r) => {
      if (r.studentId === cleanStuId) return true;
      // Also allow matching by studentId code (e.g. CCS-STU-001) via students list
      const stu = allStudents.find((s) => s.id === r.studentId);
      return Boolean(stu && (stu.id === cleanStuId || stu.rollNumber === cleanStuId));
    });

    const filtered = studentResults.filter((r) => {
      if (targetExamKey && normalizeExamKey(r.examName) !== targetExamKey) {
        const rawLower = String(r.examName || '').trim().toLowerCase();
        const qLower = String(query.exam || '').trim().toLowerCase();
        if (rawLower !== qLower && !rawLower.includes(qLower)) return false;
      }
      if (targetYear) {
        const recYear = extractResultYear(r, settings.academicSession);
        if (recYear && recYear !== targetYear) return false;
      }
      return true;
    });

    if (filtered.length > 0) {
      const merged = mergeAndRecalculateTabulationResults(
        filtered,
        settings.markSystem?.gradeScale,
        allStudents,
        false
      );
      matched = merged[0] || filtered[0];
    } else if (studentResults.length > 0 && !targetExamKey) {
      matched = studentResults[0];
    }
  }

  if (!matched) return null;

  const student = allStudents.find((s) => s.id === matched!.studentId);
  const assignedCt = resolveAssignedClassTeacher(
    settings,
    matched.className,
    allStaff,
    allUsers
  );
  return buildMarksheetRecordFromLocal(matched, student, settings, allResults, assignedCt);
}

export function buildMarksheetRecordFromLocal(
  result: ExamResultRecord,
  student: StudentRecord | undefined,
  settings: SchoolSettings,
  allResults: ExamResultRecord[],
  classTeacher?: { name: string; nameBn?: string; signatureDataUrl?: string } | null
): MarksheetVerificationRecord {
  const matchingPeers = allResults.filter((r) =>
    isSameExamBucket(r, result, settings.academicSession)
  );
  const mergedPeers = mergeAndRecalculateTabulationResults(
    matchingPeers.length > 0 ? matchingPeers : [result],
    settings.markSystem?.gradeScale
  );
  const peers = [...mergedPeers].sort(compareStudentsByMerit);
  const rankIdx = peers.findIndex(
    (p) => p.id === result.id || (p.studentId && p.studentId === result.studentId)
  );
  const resolvedResult = rankIdx >= 0 ? peers[rankIdx] : result;
  const activeClassSubjects = resolveActiveMarksheetSubjects({
    className: resolvedResult.className,
    subjects: resolvedResult.subjects || [],
    markSystem: settings.markSystem,
    peerRows: peers,
  });
  const effectiveTotalMarks =
    activeClassSubjects.totalFullMarks > 0
      ? activeClassSubjects.totalFullMarks
      : Number(resolvedResult.totalMarks || 0);

  return {
    id: resolvedResult.id,
    examName: resolvedResult.examName,
    session: resolvedResult.session || settings.academicSession || '2026',
    className: resolvedResult.className,
    studentId: resolvedResult.studentId,
    studentName: student?.fullName || resolvedResult.studentName,
    studentNameBn: student?.fullNameBn || '',
    fatherName: student?.fatherName || '',
    fatherNameBn: student?.fatherNameBn || '',
    motherName: student?.motherName || '',
    motherNameBn: student?.motherNameBn || '',
    rollNumber: resolvedResult.rollNumber || student?.rollNumber || '',
    section: student?.section || 'A',
    studentAvatarUrl: (() => {
      const sAny = student as unknown as Record<string, unknown> | undefined;
      return String(
        student?.avatarUrl ||
          sAny?.photo ||
          sAny?.photoUrl ||
          sAny?.image ||
          sAny?.avatar ||
          ''
      ).trim();
    })(),
    subjects: resolvedResult.subjects || [],
    totalMarks: effectiveTotalMarks,
    obtainedTotal: Number(resolvedResult.obtainedTotal || 0),
    gpa: Number(resolvedResult.gpa || 0),
    letterGrade: resolvedResult.letterGrade || 'F',
    meritRank:
      rankIdx >= 0 && isMeritEligiblePassed(resolvedResult) ? rankIdx + 1 : undefined,
    classTotalStudents: peers.length > 0 ? peers.length : undefined,
    schoolName: settings.schoolName || 'Council Collegiate School and College',
    schoolNameBn: settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
    eiin: '',
    schoolCode: settings.schoolCode || '491957',
    emisCode:
      !settings.emisCode || settings.emisCode === '00702040143'
        ? '0070240143'
        : settings.emisCode,
    establishedYear: settings.establishedYear || '2024',
    address: normalizeOfficialSchoolAddress(settings.address),
    schoolLogoUrl: resolveSchoolLogoUrl(settings.schoolLogoUrl),
    headteacherName: sanitizeHeadteacherName(settings.headteacherName),
    headteacherNameBn: sanitizeHeadteacherNameBn(settings.headteacherNameBn),
    headteacherSignature: settings.headteacherSignature || '',
    ...(classTeacher?.name ? { classTeacherName: classTeacher.name } : {}),
    ...(classTeacher?.nameBn ? { classTeacherNameBn: classTeacher.nameBn } : {}),
    ...(classTeacher?.signatureDataUrl ? { classTeacherSignature: classTeacher.signatureDataUrl } : {}),
    issuedAt:
      typeof result.updatedAt === 'string'
        ? result.updatedAt
        : typeof result.createdAt === 'string'
          ? result.createdAt
          : new Date().toISOString(),
    schoolId: result.schoolId || 'ccs_main',
  };
}

function loadImageSafe(
  src?: string,
  fallbackDataUrl?: string
): Promise<HTMLImageElement | null> {
  return loadSafeCanvasImage(src, fallbackDataUrl);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}...`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

export async function renderMarksheetToPngDataUrl(
  record: MarksheetVerificationRecord,
  language: AppLang = 'en'
): Promise<string> {
  const W = 1600;
  const H = 2260;
  const dpiScale = 1.5; // Crisp ~300 DPI (2400 x 3390 px)
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * dpiScale);
  canvas.height = Math.round(H * dpiScale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.scale(dpiScale, dpiScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const fontSans =
    language === 'bn'
      ? '"Hind Siliguri", "Noto Sans Bengali", "Segoe UI", Arial, sans-serif'
      : '"Inter", "Segoe UI", Arial, sans-serif';
  const fontSerif =
    language === 'bn'
      ? '"Hind Siliguri", "Noto Sans Bengali", Georgia, serif'
      : 'Georgia, "Times New Roman", serif';

  const verifyUrl = buildMarksheetVerifyUrl({
    resultId: record.id,
    studentId: record.studentId,
    examName: record.examName,
    session: record.session,
  });
  const [logoImg, sigImg, classTeacherSigImg, studentPhotoImg, qrDataUrl] = await Promise.all([
    loadImageSafe(resolveSchoolLogoUrl(record.schoolLogoUrl), FALLBACK_SCHOOL_LOGO_SVG_DATA_URL),
    loadImageSafe(record.headteacherSignature),
    loadImageSafe(record.classTeacherSignature),
    loadImageSafe(record.studentAvatarUrl),
    QRCode.toDataURL(verifyUrl, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    }),
  ]);
  const qrImg = await loadImageSafe(qrDataUrl);

  // Background paper
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Centered official school logo watermark (7% subtle opacity so marks stay razor-sharp)
  if (logoImg) {
    ctx.save();
    ctx.globalAlpha = 0.07;
    const wmSize = 564;
    ctx.drawImage(logoImg, (W - wmSize) / 2, H * 0.54 - wmSize / 2, wmSize, wmSize);
    ctx.restore();
  }

  // Outer Navy Frame & Inner Gold Accent Frame
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 10;
  ctx.strokeRect(46, 46, W - 92, H - 92);

  ctx.strokeStyle = '#C59B27';
  ctx.lineWidth = 3;
  ctx.strokeRect(64, 64, W - 128, H - 128);

  // Corner flourishes
  ctx.fillStyle = '#1B365D';
  const corners = [
    [46, 46],
    [W - 76, 46],
    [46, H - 76],
    [W - 76, H - 76],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillRect(cx, cy, 30, 30);
  }

  // Top Official Code Strip (School Code Left | EMIS Code Right)
  const normalizedEmis =
    !record.emisCode || record.emisCode === '00702040143' ? '0070240143' : record.emisCode;
  ctx.fillStyle = '#1B365D';
  ctx.font = `bold 20px ${fontSans}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    `${tx(language, 'School Code', 'স্কুল কোড')}: ${fmtDigits(record.schoolCode || '491957', language)}`,
    104,
    108
  );
  ctx.textAlign = 'right';
  ctx.fillText(
    `${tx(language, 'EMIS Code', 'ইএমআইএস কোড')}: ${fmtDigits(normalizedEmis, language)}`,
    W - 104,
    108
  );
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(104, 124);
  ctx.lineTo(W - 104, 124);
  ctx.stroke();

  // Header Section (Logo Left | Centered Bold Navy School Identity)
  let y = 144;
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(178, y + 64, 64, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#1B365D';
    ctx.stroke();
    ctx.clip();
    ctx.drawImage(logoImg, 114, y, 128, 128);
    ctx.restore();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#1B365D';
  ctx.font = `bold 41px ${fontSerif}`;
  const schoolTitle =
    language === 'bn'
      ? record.schoolNameBn || record.schoolName
      : String(record.schoolName || 'COUNCIL COLLEGIATE SCHOOL AND COLLEGE').toUpperCase();
  ctx.fillText(truncateText(ctx, schoolTitle, 1120), W / 2 + 24, y + 52);

  const cleanAddress = normalizeOfficialSchoolAddress(record.address);
  const estdYear = record.establishedYear || '2024';
  const estdText =
    language === 'bn' ? `স্থাপিত-${fmtDigits(estdYear, 'bn')}` : `ESTD-${estdYear}`;

  ctx.fillStyle = '#334155';
  ctx.font = `600 22px ${fontSans}`;
  ctx.fillText(
    truncateText(ctx, `${cleanAddress}  |  ${estdText}`, 1120),
    W / 2 + 24,
    y + 92
  );

  // Formal Title Banner: ACADEMIC TRANSCRIPT / PROGRESS REPORT
  y += 136;
  const bannerW = 760;
  drawRoundedRect(ctx, W / 2 - bannerW / 2, y, bannerW, 58, 10);
  ctx.fillStyle = '#1B365D';
  ctx.fill();
  ctx.strokeStyle = '#C59B27';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold 25px ${fontSans}`;
  ctx.fillText(
    tx(language, 'ACADEMIC TRANSCRIPT / PROGRESS REPORT', 'একাডেমিক ট্রান্সক্রিপ্ট / নম্বরপত্র'),
    W / 2,
    y + 38
  );

  // Divider line under header
  y += 78;
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(104, y);
  ctx.lineTo(W - 104, y);
  ctx.stroke();

  // Student Information Box (Left + Top-Right Passport Photo) + Compact Grading Scale Table (Right)
  y += 28;
  const boxX = 104;
  const fullW = W - 208;
  const gapW = 26;
  const gradeBoxW = 410;
  const infoBoxW = fullW - gradeBoxW - gapW;
  const boxH = 310;

  // Left: Student Information Card
  drawRoundedRect(ctx, boxX, y, infoBoxW, boxH, 12);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2;
  ctx.stroke();

  const displayName =
    language === 'bn' && record.studentNameBn
      ? `${record.studentNameBn} (${record.studentName})`
      : record.studentName;
  const displayFather =
    language === 'bn'
      ? record.fatherNameBn || record.fatherName || '—'
      : record.fatherName || record.fatherNameBn || '—';
  const displayMother =
    language === 'bn'
      ? record.motherNameBn || record.motherName || '—'
      : record.motherName || record.motherNameBn || '—';
  const localizedExam = localizeExamName(record.examName, language);
  const meritStr = record.meritRank
    ? `${formatOrdinalRank(record.meritRank, language)}${
        record.classTotalStudents
          ? ` (${tx(language, 'of', 'মোট')} ${fmtDigits(record.classTotalStudents, language)})`
          : ''
      }`
    : '—';

  const infoRows: Array<{ label: string; value: string; bold?: boolean; accent?: boolean }> = [
    { label: tx(language, 'Student Name', 'শিক্ষার্থীর নাম'), value: displayName, bold: true },
    { label: tx(language, "Father's Name", 'পিতার নাম'), value: displayFather },
    { label: tx(language, "Mother's Name", 'মাতার নাম'), value: displayMother },
    {
      label: tx(language, 'Class', 'শ্রেণি'),
      value: `${localizeClassName(record.className, language)} (${record.section || 'A'})`,
      bold: true,
    },
    {
      label: tx(language, 'Roll No.', 'রোল নং'),
      value: fmtDigits(record.rollNumber, language),
      bold: true,
    },
    { label: tx(language, 'Session', 'শিক্ষাবর্ষ'), value: fmtDigits(record.session, language) },
    { label: tx(language, 'Examination', 'পরীক্ষা'), value: localizedExam, bold: true, accent: true },
    {
      label: tx(language, 'Merit Position', 'মেধাক্রম'),
      value: meritStr,
      bold: true,
      accent: true,
    },
  ];

  // Passport-style Student Profile Photo Frame (Top-Right of Student Info Area)
  const photoW = 148;
  const photoH = 184;
  const photoX = boxX + infoBoxW - photoW - 22;
  const photoY = y + 20;

  ctx.save();
  drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 3;
  ctx.stroke();

  const pPad = 5;
  const pix = photoX + pPad;
  const piy = photoY + pPad;
  const piw = photoW - pPad * 2;
  const pih = photoH - pPad * 2;

  ctx.save();
  drawRoundedRect(ctx, pix, piy, piw, pih, 5);
  ctx.clip();
  if (studentPhotoImg && studentPhotoImg.width > 0 && studentPhotoImg.height > 0) {
    const scale = Math.max(piw / studentPhotoImg.width, pih / studentPhotoImg.height);
    const dw = studentPhotoImg.width * scale;
    const dh = studentPhotoImg.height * scale;
    const dx = pix + (piw - dw) / 2;
    const dy = piy + (pih - dh) * 0.18;
    ctx.drawImage(studentPhotoImg, dx, dy, dw, dh);
  } else {
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(pix, piy, piw, pih);
    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(pix + piw / 2, piy + pih * 0.36, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(pix + piw / 2, piy + pih * 0.78, 44, 34, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#64748B';
    ctx.font = `700 13px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText(tx(language, 'PHOTO', 'ছবি'), pix + piw / 2, piy + pih - 12);
  }
  ctx.restore();
  ctx.restore();

  // Strictly vertically aligned colon column across all 8 Student Info fields
  const infoLabelX = boxX + 22;
  const colonX = boxX + 206;
  const infoValX = boxX + 224;
  for (let i = 0; i < infoRows.length; i++) {
    const row = infoRows[i];
    const rowY = y + 38 + i * 36;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = `700 18px ${fontSans}`;
    ctx.fillText(row.label, infoLabelX, rowY);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = `800 18px ${fontSans}`;
    ctx.fillText(':', colonX, rowY);

    ctx.textAlign = 'left';
    ctx.fillStyle = row.accent ? '#1B365D' : '#000000';
    ctx.font = `${row.bold ? '800' : '700'} ${i === 0 ? 19.5 : 18.5}px ${fontSans}`;
    const maxValW = i < 6 ? infoBoxW - 244 - photoW - 26 : infoBoxW - 248;
    ctx.fillText(truncateText(ctx, row.value, Math.max(160, maxValW)), infoValX, rowY);
  }

  // Right: Compact Official Grading Scale Table (Marks % | Grade | GP)
  const gradeX = boxX + infoBoxW + gapW;
  drawRoundedRect(ctx, gradeX, y, gradeBoxW, boxH, 10);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#1B365D';
  ctx.fillRect(gradeX, y, gradeBoxW, 38);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold 17px ${fontSans}`;
  ctx.fillText(
    tx(language, 'GRADING SCALE', 'গ্রেডিং স্কেল'),
    gradeX + gradeBoxW / 2,
    y + 25
  );

  const gsSubY = y + 38;
  const gsSubH = 30;
  const gCol1 = 178;
  const gCol2 = 114;
  const gCol3 = gradeBoxW - gCol1 - gCol2;
  ctx.fillStyle = '#EFF6FF';
  ctx.fillRect(gradeX, gsSubY, gradeBoxW, gsSubH);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(gradeX, gsSubY, gradeBoxW, gsSubH);

  ctx.fillStyle = '#000000';
  ctx.font = `bold 15px ${fontSans}`;
  ctx.fillText(tx(language, 'Marks %', 'নম্বর %'), gradeX + gCol1 / 2, gsSubY + 20);
  ctx.fillText(tx(language, 'Grade', 'গ্রেড'), gradeX + gCol1 + gCol2 / 2, gsSubY + 20);
  ctx.fillText(tx(language, 'GP', 'জিপি'), gradeX + gCol1 + gCol2 + gCol3 / 2, gsSubY + 20);

  const gradeScaleRows: Array<[string, string, string]> = [
    [`${fmtDigits('80', language)}–${fmtDigits('100', language)}`, 'A+', fmtDigits('5.00', language)],
    [`${fmtDigits('70', language)}–${fmtDigits('79', language)}`, 'A', fmtDigits('4.00', language)],
    [`${fmtDigits('60', language)}–${fmtDigits('69', language)}`, 'A-', fmtDigits('3.50', language)],
    [`${fmtDigits('50', language)}–${fmtDigits('59', language)}`, 'B', fmtDigits('3.00', language)],
    [`${fmtDigits('40', language)}–${fmtDigits('49', language)}`, 'C', fmtDigits('2.00', language)],
    [`${fmtDigits('33', language)}–${fmtDigits('39', language)}`, 'D', fmtDigits('1.00', language)],
    [`${fmtDigits('0', language)}–${fmtDigits('32', language)}`, 'F', fmtDigits('0.00', language)],
  ];

  const gsRowH = (boxH - 68) / gradeScaleRows.length;
  for (let i = 0; i < gradeScaleRows.length; i++) {
    const rY = gsSubY + gsSubH + i * gsRowH;
    ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillRect(gradeX, rY, gradeBoxW, gsRowH);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(gradeX, rY, gradeBoxW, gsRowH);

    ctx.beginPath();
    ctx.moveTo(gradeX + gCol1, rY);
    ctx.lineTo(gradeX + gCol1, rY + gsRowH);
    ctx.moveTo(gradeX + gCol1 + gCol2, rY);
    ctx.lineTo(gradeX + gCol1 + gCol2, rY + gsRowH);
    ctx.stroke();

    const [gRange, gLabel, gPoint] = gradeScaleRows[i];
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = `700 15px ${fontSans}`;
    ctx.fillText(gRange, gradeX + gCol1 / 2, rY + gsRowH / 2 + 5);

    ctx.fillStyle = gLabel === 'F' ? '#B91C1C' : '#000000';
    ctx.font = `800 15px ${fontSans}`;
    ctx.fillText(gLabel, gradeX + gCol1 + gCol2 / 2, rY + gsRowH / 2 + 5);

    ctx.fillStyle = '#000000';
    ctx.font = `800 15px ${fontSans}`;
    ctx.fillText(gPoint, gradeX + gCol1 + gCol2 + gCol3 / 2, rY + gsRowH / 2 + 5);
  }

  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.strokeRect(gradeX, y, gradeBoxW, boxH);

  // 3. Formal 6-Column Subject Marks Table (NO Written/Oral/Practical Split)
  y += boxH + 34;
  const tableX = 104;
  const tableW = W - 208;
  const colDefs = [
    { label: tx(language, 'SL', 'ক্রম'), width: 92, align: 'center' as const },
    { label: tx(language, 'Subject Name', 'বিষয়ের নাম'), width: 572, align: 'left' as const },
    { label: tx(language, 'Full Marks', 'পূর্ণমান'), width: 174, align: 'center' as const },
    { label: tx(language, 'Obtained Marks', 'প্রাপ্ত নম্বর'), width: 204, align: 'center' as const },
    { label: tx(language, 'Letter Grade', 'লেটার গ্রেড'), width: 175, align: 'center' as const },
    { label: tx(language, 'Grade Point', 'গ্রেড পয়েন্ট'), width: 175, align: 'center' as const },
  ];

  // Table header
  const headerH = 60;
  ctx.fillStyle = '#1B365D';
  ctx.fillRect(tableX, y, tableW, headerH);
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 2;
  ctx.strokeRect(tableX, y, tableW, headerH);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold 21px ${fontSans}`;
  let curX = tableX;
  for (const col of colDefs) {
    ctx.textAlign = col.align;
    const txPos = col.align === 'left' ? curX + 20 : curX + col.width / 2;
    ctx.fillText(col.label, txPos, y + 38);
    if (curX > tableX) {
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(curX, y);
      ctx.lineTo(curX, y + headerH);
      ctx.stroke();
    }
    curX += col.width;
  }

  // Table rows (All Active Class Subjects matching Tabulation-1 & Tabulation-2)
  y += headerH;
  const localMarkSystem = (() => {
    try {
      return getLocalSchoolSettingsSync()?.markSystem;
    } catch {
      return undefined;
    }
  })();
  const { rows: resolvedSubjects, totalFullMarks } = resolveActiveMarksheetSubjects({
    className: record.className,
    subjects: record.subjects || [],
    markSystem: localMarkSystem,
  });
  const effectiveTotalMarks =
    totalFullMarks > 0 ? totalFullMarks : Math.max(0, Number(record.totalMarks || 0));

  const rowH = Math.min(58, Math.max(42, Math.floor(660 / Math.max(resolvedSubjects.length, 6))));
  for (let i = 0; i < resolvedSubjects.length; i++) {
    const sub = resolvedSubjects[i];
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tableX, y, tableW, rowH);

    const cells = [
      fmtDigits(i + 1, language),
      localizeSubjectName(sub.subject, language),
      fmtDigits(sub.fullMarks, language),
      sub.isAttempted && sub.obtainedMarks !== null ? fmtDigits(sub.obtainedMarks, language) : '—',
      sub.isAttempted ? sub.grade || 'F' : '—',
      sub.isAttempted && sub.gpa !== null ? fmtDigits(Number(sub.gpa).toFixed(2), language) : '—',
    ];

    let cellX = tableX;
    for (let c = 0; c < colDefs.length; c++) {
      const col = colDefs[c];
      if (c > 0) {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cellX, y);
        ctx.lineTo(cellX, y + rowH);
        ctx.stroke();
      }

      ctx.textAlign = col.align;
      const isGrade = c === 4;
      const isObtained = c === 3;
      const isGp = c === 5;
      if (!sub.isAttempted && (isObtained || isGrade || isGp)) {
        ctx.fillStyle = '#000000';
      } else if (isGrade) {
        ctx.fillStyle = sub.grade === 'F' ? '#B91C1C' : '#047857';
      } else {
        ctx.fillStyle = '#000000';
      }
      ctx.font = `${c === 1 || isObtained || isGrade || isGp ? '800' : '700'} 20px ${fontSans}`;
      const textX = col.align === 'left' ? cellX + 20 : cellX + col.width / 2;
      ctx.fillText(truncateText(ctx, cells[c], col.width - 24), textX, y + rowH / 2 + 7);
      cellX += col.width;
    }
    y += rowH;
  }

  // Grand Total Row (translucent tint so watermark remains uninterrupted if near bottom edge)
  const sumH = 60;
  ctx.fillStyle = 'rgba(239, 246, 255, 0.72)';
  ctx.fillRect(tableX, y, tableW, sumH);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.strokeRect(tableX, y, tableW, sumH);

  const labelSpanW = colDefs[0].width + colDefs[1].width;
  const totalCols = [
    { x: tableX, w: labelSpanW, text: tx(language, 'Grand Total', 'সর্বমোট'), align: 'left' as const, color: '#000000' },
    { x: tableX + labelSpanW, w: colDefs[2].width, text: fmtDigits(effectiveTotalMarks, language), align: 'center' as const, color: '#000000' },
    { x: tableX + labelSpanW + colDefs[2].width, w: colDefs[3].width, text: fmtDigits(record.obtainedTotal, language), align: 'center' as const, color: '#000000' },
    {
      x: tableX + labelSpanW + colDefs[2].width + colDefs[3].width,
      w: colDefs[4].width,
      text: record.letterGrade,
      align: 'center' as const,
      color: record.letterGrade === 'F' ? '#B91C1C' : '#047857',
    },
    {
      x: tableX + labelSpanW + colDefs[2].width + colDefs[3].width + colDefs[4].width,
      w: colDefs[5].width,
      text: fmtDigits(Number(record.gpa || 0).toFixed(2), language),
      align: 'center' as const,
      color: '#000000',
    },
  ];
  ctx.font = `800 22px ${fontSans}`;
  for (let i = 0; i < totalCols.length; i++) {
    const tc = totalCols[i];
    if (i > 0) {
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tc.x, y);
      ctx.lineTo(tc.x, y + sumH);
      ctx.stroke();
    }
    ctx.textAlign = tc.align;
    ctx.fillStyle = tc.color;
    const txPos = tc.align === 'left' ? tc.x + 20 : tc.x + tc.w / 2;
    ctx.fillText(tc.text, txPos, y + sumH / 2 + 8);
  }
  y += sumH;

  // 4. Clean 5-Column Result Summary Strip Below Table
  y += 26;
  const stripH = 92;
  drawRoundedRect(ctx, tableX, y, tableW, stripH, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 2;
  ctx.stroke();

  const isPassed = record.letterGrade !== 'F';
  const summaryItems: Array<{ label: string; value: string; color: string }> = [
    {
      label: tx(language, 'TOTAL MARKS', 'মোট নম্বর'),
      value: `${fmtDigits(record.obtainedTotal, language)} / ${fmtDigits(effectiveTotalMarks, language)}`,
      color: '#0F172A',
    },
    {
      label: tx(language, 'GPA', 'জিপিএ'),
      value: fmtDigits(Number(record.gpa || 0).toFixed(2), language),
      color: '#1B365D',
    },
    {
      label: tx(language, 'FINAL GRADE', 'চূড়ান্ত গ্রেড'),
      value: record.letterGrade,
      color: isPassed ? '#047857' : '#DC2626',
    },
    {
      label: tx(language, 'RESULT STATUS', 'ফলাফলের অবস্থা'),
      value: isPassed ? tx(language, 'PASSED', 'উত্তীর্ণ') : tx(language, 'FAILED', 'অকৃতকার্য'),
      color: isPassed ? '#047857' : '#DC2626',
    },
    {
      label: tx(language, 'MERIT POSITION', 'মেধাক্রম'),
      value: meritStr,
      color: '#1B365D',
    },
  ];
  const itemW = tableW / summaryItems.length;
  for (let i = 0; i < summaryItems.length; i++) {
    const sx = tableX + i * itemW;
    if (i > 0) {
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, y);
      ctx.lineTo(sx, y + stripH);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = `800 15.5px ${fontSans}`;
    ctx.fillText(summaryItems[i].label, sx + itemW / 2, y + 32);

    ctx.fillStyle = summaryItems[i].color === '#0F172A' ? '#000000' : summaryItems[i].color;
    ctx.font = `800 24px ${fontSans}`;
    ctx.fillText(
      truncateText(ctx, summaryItems[i].value, itemW - 18),
      sx + itemW / 2,
      y + 68
    );
  }

  // 5. Footer: [Class Teacher Signature (Left)] --- [Centered QR Code (Middle)] --- [Headteacher Signature (Right)]
  const footerTop = H - 430;
  const sigBaseY = footerTop + 205;

  // Left: Class Teacher Signature
  const ctCenterX = 295;
  if (classTeacherSigImg) {
    const maxW = 210;
    const maxH = 82;
    const scale = Math.min(maxW / classTeacherSigImg.width, maxH / classTeacherSigImg.height, 1);
    const drawW = classTeacherSigImg.width * scale;
    const drawH = classTeacherSigImg.height * scale;
    ctx.drawImage(classTeacherSigImg, ctCenterX - drawW / 2, sigBaseY - drawH - 12, drawW, drawH);
  }
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ctCenterX - 165, sigBaseY);
  ctx.lineTo(ctCenterX + 165, sigBaseY);
  ctx.stroke();
  ctx.textAlign = 'center';
  const ctDisplayName =
    language === 'bn'
      ? record.classTeacherNameBn || record.classTeacherName || ''
      : record.classTeacherName || '';
  if (ctDisplayName) {
    ctx.fillStyle = '#000000';
    ctx.font = `800 20px ${fontSans}`;
    ctx.fillText(truncateText(ctx, ctDisplayName, 320), ctCenterX, sigBaseY + 34);
    ctx.fillStyle = '#000000';
    ctx.font = `700 17px ${fontSans}`;
    ctx.fillText(tx(language, 'Class Teacher', 'শ্রেণি শিক্ষক'), ctCenterX, sigBaseY + 62);
  } else {
    ctx.fillStyle = '#000000';
    ctx.font = `800 20px ${fontSans}`;
    ctx.fillText(tx(language, 'Class Teacher', 'শ্রেণি শিক্ষক'), ctCenterX, sigBaseY + 34);
    ctx.fillStyle = '#000000';
    ctx.font = `700 16px ${fontSans}`;
    ctx.fillText(tx(language, 'Signature & Date', 'স্বাক্ষর ও তারিখ'), ctCenterX, sigBaseY + 60);
  }

  // Center: Verification QR Code Box
  const qrBoxW = 350;
  const qrBoxH = 308;
  const qrBoxX = W / 2 - qrBoxW / 2;
  const qrBoxY = footerTop - 6;
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, 16);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.stroke();

  const badgeW = 240;
  drawRoundedRect(ctx, W / 2 - badgeW / 2, qrBoxY + 14, badgeW, 32, 8);
  ctx.fillStyle = '#DCFCE7';
  ctx.fill();
  ctx.strokeStyle = '#16A34A';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#15803D';
  ctx.font = `bold 15px ${fontSans}`;
  ctx.fillText(
    tx(language, '✓ DIGITALLY VERIFIED', '✓ ডিজিটালি যাচাইকৃত'),
    W / 2,
    qrBoxY + 35
  );

  if (qrImg) {
    const qSize = 160;
    const qX = W / 2 - qSize / 2;
    const qY = qrBoxY + 56;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(qX - 6, qY - 6, qSize + 12, qSize + 12);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(qX - 6, qY - 6, qSize + 12, qSize + 12);
    ctx.drawImage(qrImg, qX, qY, qSize, qSize);
  }

  ctx.fillStyle = '#000000';
  ctx.font = `800 16px ${fontSans}`;
  ctx.fillText(
    tx(language, 'Scan QR to Verify', 'যাচাই করতে QR স্ক্যান করুন'),
    W / 2,
    qrBoxY + 246
  );

  ctx.fillStyle = '#000000';
  ctx.font = `700 14px monospace`;
  ctx.fillText(`ID: ${record.id.slice(0, 20)}`, W / 2, qrBoxY + 270);

  const issuedStr = formatDateDMY(record.issuedAt || new Date(), language);
  ctx.fillStyle = '#000000';
  ctx.font = `700 14px ${fontSans}`;
  ctx.fillText(
    `${tx(language, 'Issued', 'ইস্যুর তারিখ')}: ${issuedStr}`,
    W / 2,
    qrBoxY + 292
  );

  // Right: Headteacher Signature (Md. Sohel Rana — Headteacher, Council Collegiate School and College)
  const htCenterX = 1285;
  if (sigImg) {
    const maxW = 220;
    const maxH = 85;
    const scale = Math.min(maxW / sigImg.width, maxH / sigImg.height, 1);
    const drawW = sigImg.width * scale;
    const drawH = sigImg.height * scale;
    ctx.drawImage(sigImg, htCenterX - drawW / 2, sigBaseY - drawH - 12, drawW, drawH);
  }
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(htCenterX - 190, sigBaseY);
  ctx.lineTo(htCenterX + 190, sigBaseY);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = `800 20px ${fontSans}`;
  const htName =
    language === 'bn'
      ? record.headteacherNameBn || record.headteacherName || 'মোঃ সোহেল রানা'
      : record.headteacherName || 'Md. Sohel Rana';
  ctx.fillText(truncateText(ctx, htName, 360), htCenterX, sigBaseY + 34);
  ctx.fillStyle = '#000000';
  ctx.font = `700 16px ${fontSans}`;
  ctx.fillText(
    tx(language, 'Headteacher, Council Collegiate School and College', 'প্রধান শিক্ষক, কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'),
    htCenterX,
    sigBaseY + 62
  );

  // Bottom bar note
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = `600 15px ${fontSans}`;
  ctx.fillText(
    tx(
      language,
      'This MarkSheet is digitally verifiable via the embedded QR code at Council Collegiate School and College.',
      'এই নম্বরপত্রটি কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ-এর সংযুক্ত QR কোড স্ক্যান করে ডিজিটালি যাচাই করা যাবে।'
    ),
    W / 2,
    H - 82
  );

  return canvas.toDataURL('image/png');
}

export function downloadMarksheetPng(dataUrl: string, fileName: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const safeName = fileName.toLowerCase().endsWith('.png') ? fileName : `${fileName}.png`;
  return downloadUniversalDataUrl(dataUrl, safeName, 'image/png');
}
