import QRCode from 'qrcode';
import { fmtDigits, localizeClassName, tx, type AppLang } from './i18n';
import {
  extractEducationYear,
  extractResultYear,
  formatDateDMY,
  formatOrdinalRank,
  isSameExamBucket,
  localizeExamName,
  mergeAndRecalculateTabulationResults,
  normalizeExamKey,
  normalizeOfficialSchoolAddress,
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
  const peers = [...mergedPeers].sort(
    (a, b) =>
      b.obtainedTotal - a.obtainedTotal ||
      b.gpa - a.gpa ||
      Number(a.rollNumber || 0) - Number(b.rollNumber || 0)
  );
  const rankIdx = peers.findIndex(
    (p) => p.id === result.id || (p.studentId && p.studentId === result.studentId)
  );
  const resolvedResult = rankIdx >= 0 ? peers[rankIdx] : result;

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
    totalMarks: Number(resolvedResult.totalMarks || 0),
    obtainedTotal: Number(resolvedResult.obtainedTotal || 0),
    gpa: Number(resolvedResult.gpa || 0),
    letterGrade: resolvedResult.letterGrade || 'F',
    meritRank: rankIdx >= 0 ? rankIdx + 1 : undefined,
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
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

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
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    }),
  ]);
  const qrImg = await loadImageSafe(qrDataUrl);

  // Background paper
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative watermark crest in center
  if (logoImg) {
    ctx.save();
    ctx.globalAlpha = 0.045;
    ctx.drawImage(logoImg, W / 2 - 310, H / 2 - 260, 620, 620);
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

  // Header Section
  let y = 115;
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(178, y + 62, 68, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#1B365D';
    ctx.stroke();
    ctx.clip();
    ctx.drawImage(logoImg, 114, y - 2, 128, 128);
    ctx.restore();
  }

  // School Name, Address, ESTD-2024 & Official Codes
  ctx.textAlign = 'center';
  ctx.fillStyle = '#1B365D';
  ctx.font = `bold 43px ${fontSerif}`;
  const schoolTitle =
    language === 'bn'
      ? record.schoolNameBn || record.schoolName
      : record.schoolName;
  ctx.fillText(truncateText(ctx, schoolTitle, 1080), W / 2 + 30, y + 40);

  const hasBnSubtitle = Boolean(record.schoolNameBn && language === 'en');
  if (hasBnSubtitle && record.schoolNameBn) {
    ctx.fillStyle = '#334155';
    ctx.font = `600 22px "Hind Siliguri", "Noto Sans Bengali", sans-serif`;
    ctx.fillText(truncateText(ctx, record.schoolNameBn, 1000), W / 2 + 30, y + 74);
  }

  const cleanAddress = normalizeOfficialSchoolAddress(record.address);
  const estdYear = record.establishedYear || '2024';
  const estdText =
    language === 'bn'
      ? `স্থাপিত-${fmtDigits(estdYear, 'bn')}`
      : `ESTD-${estdYear}`;

  ctx.fillStyle = '#475569';
  ctx.font = `500 19px ${fontSans}`;
  ctx.fillText(
    truncateText(ctx, `${cleanAddress}  •  ${estdText}`, 1080),
    W / 2 + 30,
    hasBnSubtitle ? y + 106 : y + 84
  );

  const normalizedEmis =
    !record.emisCode || record.emisCode === '00702040143' ? '0070240143' : record.emisCode;
  const codeSegments = [
    `${tx(language, 'School Code', 'স্কুল কোড')}: ${fmtDigits(record.schoolCode || '491957', language)}`,
    `${tx(language, 'EMIS', 'ইএমআইএস')}: ${fmtDigits(normalizedEmis, language)}`,
  ];
  ctx.fillStyle = '#1B365D';
  ctx.font = `600 18px ${fontSans}`;
  ctx.fillText(
    truncateText(ctx, codeSegments.join('  •  '), 1080),
    W / 2 + 30,
    hasBnSubtitle ? y + 136 : y + 116
  );

  // Official MarkSheet Ribbon
  y += 164;
  drawRoundedRect(ctx, W / 2 - 260, y, 520, 62, 12);
  ctx.fillStyle = '#1B365D';
  ctx.fill();
  ctx.strokeStyle = '#C59B27';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold 29px ${fontSans}`;
  ctx.fillText(
    tx(language, 'OFFICIAL MARKSHEET', 'অফিসিয়াল নম্বরপত্র (মার্কশিট)'),
    W / 2,
    y + 41
  );

  // Exam Title & Session
  y += 96;
  ctx.fillStyle = '#0F172A';
  ctx.font = `bold 28px ${fontSans}`;
  const localizedExam = localizeExamName(record.examName, language);
  ctx.fillText(truncateText(ctx, localizedExam, 1300), W / 2, y);

  ctx.fillStyle = '#475569';
  ctx.font = `600 21px ${fontSans}`;
  ctx.fillText(
    `${tx(language, 'Education Year', 'শিক্ষাবর্ষ')}: ${fmtDigits(record.session, language)}`,
    W / 2,
    y + 34
  );

  // Student Information Box (Left) + Compact Tabular Grading Scale Table (Right)
  y += 56;
  const boxX = 104;
  const fullW = W - 208;
  const gapW = 26;
  const gradeBoxW = 426;
  const infoBoxW = fullW - gradeBoxW - gapW;
  const boxH = 290;

  // Left: Student Information Card
  drawRoundedRect(ctx, boxX, y, infoBoxW, boxH, 16);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.stroke();

  const displayName =
    language === 'bn' && record.studentNameBn
      ? `${record.studentNameBn} (${record.studentName})`
      : record.studentNameBn
        ? `${record.studentName} (${record.studentNameBn})`
        : record.studentName;
  const displayFather =
    language === 'bn'
      ? record.fatherNameBn || record.fatherName || '—'
      : record.fatherName || record.fatherNameBn || '—';
  const displayMother =
    language === 'bn'
      ? record.motherNameBn || record.motherName || '—'
      : record.motherName || record.motherNameBn || '—';

  const infoRows: Array<[string, string, boolean?]> = [
    [tx(language, 'Student Name', 'শিক্ষার্থীর নাম'), displayName],
    [tx(language, "Father's Name", 'পিতার নাম'), displayFather],
    [tx(language, "Mother's Name", 'মাতার নাম'), displayMother],
    [
      tx(language, 'Class & Roll', 'শ্রেণি ও রোল'),
      `${localizeClassName(record.className, language)} (${record.section || 'A'})  •  ${tx(language, 'Roll', 'রোল')}: ${fmtDigits(record.rollNumber, language)}`,
    ],
    [
      tx(language, 'Merit Position', 'মেধাক্রম'),
      `${
        record.meritRank
          ? `${formatOrdinalRank(record.meritRank, language)}${
              record.classTotalStudents
                ? ` (${tx(language, 'of', 'মোট')} ${fmtDigits(record.classTotalStudents, language)})`
                : ''
            }`
          : '—'
      }  •  ${fmtDigits(record.session, language)}`,
    ],
    [
      tx(language, 'Result Status', 'ফলাফলের অবস্থা'),
      record.letterGrade === 'F'
        ? tx(language, 'FAILED', 'অকৃতকার্য')
        : tx(language, 'PASSED', 'উত্তীর্ণ'),
      true,
    ],
  ];

  // Passport-style Student Profile Photo Frame (Top-Right of Student Info Area)
  const photoW = 148;
  const photoH = 184;
  const photoX = boxX + infoBoxW - photoW - 22;
  const photoY = y + 20;

  ctx.save();
  drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 10);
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
  drawRoundedRect(ctx, pix, piy, piw, pih, 6);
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

  ctx.textAlign = 'left';
  const infoLabelX = boxX + 24;
  const infoValX = boxX + 216;
  for (let i = 0; i < infoRows.length; i++) {
    const rowY = y + 40 + i * 44;
    ctx.fillStyle = '#64748B';
    ctx.font = `600 19px ${fontSans}`;
    ctx.fillText(`${infoRows[i][0]}:`, infoLabelX, rowY);

    if (infoRows[i][2]) {
      ctx.fillStyle = record.letterGrade === 'F' ? '#DC2626' : '#059669';
    } else {
      ctx.fillStyle = '#0F172A';
    }
    ctx.font = `bold 20px ${fontSans}`;
    // Reserve space for the top-right passport photo on rows alongside the photo box
    const maxValW = i < 5 ? infoBoxW - 236 - photoW - 28 : infoBoxW - 242;
    ctx.fillText(truncateText(ctx, infoRows[i][1], Math.max(160, maxValW)), infoValX, rowY);
  }

  // Right: Compact Official Grading Scale Table (Grade | Marks % | GPA)
  const gradeX = boxX + infoBoxW + gapW;
  drawRoundedRect(ctx, gradeX, y, gradeBoxW, boxH, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Grading Table Header Bar
  ctx.fillStyle = '#1B365D';
  ctx.fillRect(gradeX, y, gradeBoxW, 36);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold 17px ${fontSans}`;
  ctx.fillText(
    tx(language, 'GRADING SCALE', 'গ্রেডিং স্কেল'),
    gradeX + gradeBoxW / 2,
    y + 24
  );

  // Column Sub-Header (Grade | Marks % | GPA)
  const gsSubY = y + 36;
  const gsSubH = 30;
  const gCol1 = 110;
  const gCol2 = 196;
  const gCol3 = gradeBoxW - gCol1 - gCol2;
  ctx.fillStyle = '#EFF6FF';
  ctx.fillRect(gradeX, gsSubY, gradeBoxW, gsSubH);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(gradeX, gsSubY, gradeBoxW, gsSubH);

  ctx.fillStyle = '#1B365D';
  ctx.font = `bold 15px ${fontSans}`;
  ctx.fillText(tx(language, 'Grade', 'গ্রেড'), gradeX + gCol1 / 2, gsSubY + 20);
  ctx.fillText(tx(language, 'Marks %', 'নম্বর %'), gradeX + gCol1 + gCol2 / 2, gsSubY + 20);
  ctx.fillText(tx(language, 'GPA', 'জিপিএ'), gradeX + gCol1 + gCol2 + gCol3 / 2, gsSubY + 20);

  const gradeScaleRows: Array<[string, string, string]> = [
    ['A+', `${fmtDigits('80', language)}–${fmtDigits('100', language)}%`, fmtDigits('5.00', language)],
    ['A', `${fmtDigits('70', language)}–${fmtDigits('79', language)}%`, fmtDigits('4.00', language)],
    ['A-', `${fmtDigits('60', language)}–${fmtDigits('69', language)}%`, fmtDigits('3.50', language)],
    ['B', `${fmtDigits('50', language)}–${fmtDigits('59', language)}%`, fmtDigits('3.00', language)],
    ['C', `${fmtDigits('40', language)}–${fmtDigits('49', language)}%`, fmtDigits('2.00', language)],
    ['D', `${fmtDigits('33', language)}–${fmtDigits('39', language)}%`, fmtDigits('1.00', language)],
    ['F', `${fmtDigits('0', language)}–${fmtDigits('32', language)}%`, fmtDigits('0.00', language)],
  ];

  const gsRowH = (boxH - 66) / gradeScaleRows.length;
  for (let i = 0; i < gradeScaleRows.length; i++) {
    const rY = gsSubY + gsSubH + i * gsRowH;
    ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillRect(gradeX, rY, gradeBoxW, gsRowH);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.strokeRect(gradeX, rY, gradeBoxW, gsRowH);

    // Vertical dividers
    ctx.beginPath();
    ctx.moveTo(gradeX + gCol1, rY);
    ctx.lineTo(gradeX + gCol1, rY + gsRowH);
    ctx.moveTo(gradeX + gCol1 + gCol2, rY);
    ctx.lineTo(gradeX + gCol1 + gCol2, rY + gsRowH);
    ctx.stroke();

    const [gLabel, gRange, gPoint] = gradeScaleRows[i];
    ctx.textAlign = 'center';
    ctx.fillStyle = gLabel === 'F' ? '#DC2626' : '#0F172A';
    ctx.font = `bold 15px ${fontSans}`;
    ctx.fillText(gLabel, gradeX + gCol1 / 2, rY + gsRowH / 2 + 5);

    ctx.fillStyle = '#334155';
    ctx.font = `500 15px ${fontSans}`;
    ctx.fillText(gRange, gradeX + gCol1 + gCol2 / 2, rY + gsRowH / 2 + 5);

    ctx.fillStyle = '#1B365D';
    ctx.font = `bold 15px ${fontSans}`;
    ctx.fillText(gPoint, gradeX + gCol1 + gCol2 + gCol3 / 2, rY + gsRowH / 2 + 5);
  }

  // Re-stroke outer border of Grading Scale box cleanly
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 2;
  ctx.strokeRect(gradeX, y, gradeBoxW, boxH);

  // Subject Marks Table
  y += boxH + 34;
  const tableX = 104;
  const tableW = W - 208;
  const colDefs = [
    { label: tx(language, 'Code', 'কোড'), width: 100, align: 'center' as const },
    { label: tx(language, 'Subject Name', 'বিষয়ের নাম'), width: 452, align: 'left' as const },
    { label: tx(language, 'Full', 'পূর্ণমান'), width: 115, align: 'center' as const },
    { label: tx(language, 'Pass', 'পাশ'), width: 110, align: 'center' as const },
    { label: tx(language, 'Written', 'লিখিত'), width: 120, align: 'center' as const },
    { label: tx(language, 'Oral/Prac', 'মৌখিক/ব্যা.'), width: 135, align: 'center' as const },
    { label: tx(language, 'Obtained', 'প্রাপ্ত নম্বর'), width: 140, align: 'center' as const },
    { label: tx(language, 'Grade', 'গ্রেড'), width: 110, align: 'center' as const },
    { label: tx(language, 'GPA', 'জিপিএ'), width: 110, align: 'center' as const },
  ];

  // Table header
  const headerH = 58;
  ctx.fillStyle = '#1B365D';
  ctx.fillRect(tableX, y, tableW, headerH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold 20px ${fontSans}`;
  let curX = tableX;
  for (const col of colDefs) {
    ctx.textAlign = col.align;
    const txPos =
      col.align === 'left'
        ? curX + 16
        : curX + col.width / 2;
    ctx.fillText(col.label, txPos, y + 37);
    curX += col.width;
  }

  // Table rows
  y += headerH;
  const subjects = record.subjects || [];
  const rowH = Math.min(62, Math.max(46, Math.floor(640 / Math.max(subjects.length, 6))));
  for (let i = 0; i < subjects.length; i++) {
    const sub = subjects[i];
    ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillRect(tableX, y, tableW, rowH);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tableX, y, tableW, rowH);

    const oralPrac = (sub.oralMarks || 0) + (sub.practicalMarks || 0);
    const hasSplit =
      sub.writtenMarks !== undefined ||
      sub.oralMarks !== undefined ||
      sub.practicalMarks !== undefined;
    const passMark = sub.passMarks ?? Math.ceil((sub.fullMarks || 100) * 0.33);
    const cells = [
      fmtDigits(sub.subjectCode || '—', language),
      localizeSubjectName(sub.subject, language),
      fmtDigits(sub.fullMarks, language),
      fmtDigits(passMark, language),
      hasSplit ? fmtDigits(sub.writtenMarks ?? 0, language) : '—',
      hasSplit ? fmtDigits(oralPrac, language) : '—',
      fmtDigits(sub.obtainedMarks, language),
      sub.grade || 'F',
      fmtDigits(Number(sub.gpa || 0).toFixed(2), language),
    ];

    let cellX = tableX;
    for (let c = 0; c < colDefs.length; c++) {
      const col = colDefs[c];
      ctx.textAlign = col.align;
      const isGrade = c === 7;
      const isObtained = c === 6;
      if (isGrade && sub.grade === 'F') {
        ctx.fillStyle = '#DC2626';
      } else if (isGrade || isObtained) {
        ctx.fillStyle = '#0F172A';
      } else {
        ctx.fillStyle = '#1E293B';
      }
      ctx.font = `${c === 1 || isObtained || isGrade ? 'bold' : '500'} 20px ${fontSans}`;
      const textX = col.align === 'left' ? cellX + 16 : cellX + col.width / 2;
      ctx.fillText(truncateText(ctx, cells[c], col.width - 20), textX, y + rowH / 2 + 7);
      cellX += col.width;
    }
    y += rowH;
  }

  // Total & GPA Summary Row
  const sumH = 66;
  ctx.fillStyle = '#EFF6FF';
  ctx.fillRect(tableX, y, tableW, sumH);
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(tableX, y, tableW, sumH);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1B365D';
  ctx.font = `bold 23px ${fontSans}`;
  ctx.fillText(
    tx(language, 'GRAND TOTAL & OVERALL RESULT', 'সর্বমোট নম্বর ও চূড়ান্ত ফলাফল'),
    tableX + 20,
    y + 42
  );

  const pct =
    record.totalMarks > 0
      ? ((record.obtainedTotal / record.totalMarks) * 100).toFixed(1)
      : '0.0';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = `bold 24px ${fontSans}`;
  ctx.fillText(
    `${fmtDigits(record.obtainedTotal, language)} / ${fmtDigits(record.totalMarks, language)} (${fmtDigits(pct, language)}%)   •   ${tx(language, 'GPA', 'জিপিএ')}: ${fmtDigits(Number(record.gpa || 0).toFixed(2), language)}   •   ${tx(language, 'Grade', 'গ্রেড')}: ${record.letterGrade}`,
    tableX + tableW - 22,
    y + 42
  );

  // Footer: [Class Teacher Signature (Left)] --- [Centered QR Code (Middle)] --- [Headteacher Signature (Right)]
  const footerTop = H - 430;
  const sigBaseY = footerTop + 215;

  // 1. Left: Class Teacher Signature
  const ctCenterX = 285;
  if (classTeacherSigImg) {
    const maxW = 210;
    const maxH = 82;
    const scale = Math.min(maxW / classTeacherSigImg.width, maxH / classTeacherSigImg.height, 1);
    const drawW = classTeacherSigImg.width * scale;
    const drawH = classTeacherSigImg.height * scale;
    ctx.drawImage(classTeacherSigImg, ctCenterX - drawW / 2, sigBaseY - drawH - 12, drawW, drawH);
  }
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ctCenterX - 155, sigBaseY);
  ctx.lineTo(ctCenterX + 155, sigBaseY);
  ctx.stroke();
  ctx.textAlign = 'center';
  const ctDisplayName =
    language === 'bn'
      ? record.classTeacherNameBn || record.classTeacherName || ''
      : record.classTeacherName || '';
  if (ctDisplayName) {
    ctx.fillStyle = '#0F172A';
    ctx.font = `bold 20px ${fontSans}`;
    ctx.fillText(truncateText(ctx, ctDisplayName, 300), ctCenterX, sigBaseY + 34);
    ctx.fillStyle = '#1B365D';
    ctx.font = `600 17px ${fontSans}`;
    ctx.fillText(tx(language, 'Class Teacher', 'শ্রেণি শিক্ষক'), ctCenterX, sigBaseY + 62);
  } else {
    ctx.fillStyle = '#0F172A';
    ctx.font = `bold 20px ${fontSans}`;
    ctx.fillText(tx(language, 'Class Teacher', 'শ্রেণি শিক্ষক'), ctCenterX, sigBaseY + 34);
    ctx.fillStyle = '#64748B';
    ctx.font = `500 16px ${fontSans}`;
    ctx.fillText(tx(language, 'Signature & Date', 'স্বাক্ষর ও তারিখ'), ctCenterX, sigBaseY + 60);
  }

  // 2. Center: Verification QR Code Box (Exact Middle Between Signatures)
  const qrBoxW = 360;
  const qrBoxH = 315;
  const qrBoxX = W / 2 - qrBoxW / 2;
  const qrBoxY = footerTop - 8;
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, 18);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#1B365D';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Verified Badge centered at top of QR box
  const badgeW = 246;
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
    const qSize = 166;
    const qX = W / 2 - qSize / 2;
    const qY = qrBoxY + 56;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(qX - 6, qY - 6, qSize + 12, qSize + 12);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(qX - 6, qY - 6, qSize + 12, qSize + 12);
    ctx.drawImage(qrImg, qX, qY, qSize, qSize);
  }

  ctx.fillStyle = '#0F172A';
  ctx.font = `bold 16px ${fontSans}`;
  ctx.fillText(
    tx(language, 'Scan QR to Verify', 'যাচাই করতে QR স্ক্যান করুন'),
    W / 2,
    qrBoxY + 252
  );

  ctx.fillStyle = '#334155';
  ctx.font = `600 14px monospace`;
  ctx.fillText(`ID: ${record.id.slice(0, 22)}`, W / 2, qrBoxY + 276);

  const issuedStr = formatDateDMY(record.issuedAt || new Date(), language);
  ctx.fillStyle = '#64748B';
  ctx.font = `500 14px ${fontSans}`;
  ctx.fillText(
    `${tx(language, 'Issued', 'ইস্যুর তারিখ')}: ${issuedStr}`,
    W / 2,
    qrBoxY + 298
  );

  // 3. Right: Headteacher Signature
  const htCenterX = 1315;
  if (sigImg) {
    const maxW = 220;
    const maxH = 85;
    const scale = Math.min(maxW / sigImg.width, maxH / sigImg.height, 1);
    const drawW = sigImg.width * scale;
    const drawH = sigImg.height * scale;
    ctx.drawImage(sigImg, htCenterX - drawW / 2, sigBaseY - drawH - 12, drawW, drawH);
  }
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(htCenterX - 155, sigBaseY);
  ctx.lineTo(htCenterX + 155, sigBaseY);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F172A';
  ctx.font = `bold 20px ${fontSans}`;
  const htName =
    language === 'bn'
      ? record.headteacherNameBn || record.headteacherName || 'প্রধান শিক্ষক'
      : record.headteacherName || 'Headteacher';
  ctx.fillText(truncateText(ctx, htName, 300), htCenterX, sigBaseY + 34);
  ctx.fillStyle = '#1B365D';
  ctx.font = `600 17px ${fontSans}`;
  ctx.fillText(tx(language, 'Headteacher', 'প্রধান শিক্ষক'), htCenterX, sigBaseY + 62);

  // Bottom bar note
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 15px ${fontSans}`;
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
