import type {
  CertificateRecord,
  EconomicMoneyReceiptData,
  FeeReceiptRecord,
  SchoolSettings,
  StudentRecord,
} from '../types';
import { fmtDigits, localizeClassName, type AppLang } from './i18n';
import {
  formatDateDMY,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
  resolveSchoolLogoUrl,
  stripRangpurFromAddress,
  toBanglaDigits,
} from './utils';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  downloadPDF,
  downloadUniversalDataUrl,
  loadSafeCanvasImage,
  renderImageDataUrlToA4PdfDataUrl,
} from './universalDownload';

export interface CertificatePronouns {
  gender: 'Male' | 'Female';
  subject: 'he' | 'she';
  subjectCap: 'He' | 'She';
  object: 'him' | 'her';
  possessive: 'his' | 'her';
  possessiveCap: 'His' | 'Her';
  childOfEn: 'son of' | 'daughter of';
  childOfBn: 'পুত্র' | 'কন্যা';
  labelEn: 'Male' | 'Female';
  labelBn: 'ছেলে' | 'মেয়ে';
}

export function resolveCertificatePronouns(gender?: string): CertificatePronouns {
  const g = String(gender || '')
    .normalize('NFC')
    .trim()
    .toLowerCase();
  const isFemale =
    g === 'female' ||
    g === 'f' ||
    g === 'girl' ||
    g === 'woman' ||
    g === 'মেয়ে' ||
    g === 'মেয়ে' ||
    g === 'ছাত্রী' ||
    g === 'মহিলা' ||
    g === 'নারী' ||
    g.startsWith('female') ||
    g.includes('female') ||
    g.includes('ছাত্রী') ||
    g.includes('মেয়ে') ||
    g.includes('মেয়ে') ||
    g.includes('girl');

  if (isFemale) {
    return {
      gender: 'Female',
      subject: 'she',
      subjectCap: 'She',
      object: 'her',
      possessive: 'her',
      possessiveCap: 'Her',
      childOfEn: 'daughter of',
      childOfBn: 'কন্যা',
      labelEn: 'Female',
      labelBn: 'মেয়ে',
    };
  }

  return {
    gender: 'Male',
    subject: 'he',
    subjectCap: 'He',
    object: 'him',
    possessive: 'his',
    possessiveCap: 'His',
    childOfEn: 'son of',
    childOfBn: 'পুত্র',
    labelEn: 'Male',
    labelBn: 'ছেলে',
  };
}

/**
 * Normalizes both slash-pronouns (He/She, him/her, his/her) and standalone English pronouns
 * (He/him/his <-> She/her/her) to strictly match the student's detected gender.
 */
export function applyGenderPronounsToText(text: string, gender?: string): string {
  const p = resolveCertificatePronouns(gender);
  let out = String(text || '')
    .replace(/\bHe\/She\b/gi, (m) => (m[0] === 'H' ? p.subjectCap : p.subject))
    .replace(/\bShe\/He\b/gi, (m) => (m[0] === 'S' ? p.subjectCap : p.subject))
    .replace(/\bHim\/Her\b/gi, (m) => (m[0] === 'H' ? (p.object === 'him' ? 'Him' : 'Her') : p.object))
    .replace(/\bHer\/Him\b/gi, (m) => (m[0] === 'H' ? (p.object === 'him' ? 'Him' : 'Her') : p.object))
    .replace(/\bHis\/Her\b/gi, (m) => (m[0] === 'H' ? p.possessiveCap : p.possessive))
    .replace(/\bHer\/His\b/gi, (m) => (m[0] === 'H' ? p.possessiveCap : p.possessive))
    .replace(/\bSon\/Daughter\b/gi, (m) =>
      m[0] === 'S'
        ? p.gender === 'Female'
          ? 'Daughter'
          : 'Son'
        : p.gender === 'Female'
          ? 'daughter'
          : 'son'
    );

  if (p.gender === 'Female') {
    out = out
      .replace(/\bHe\b/g, 'She')
      .replace(/\bhe\b/g, 'she')
      .replace(/\bHim\b/g, 'Her')
      .replace(/\bhim\b/g, 'her')
      .replace(/\bHis\b/g, 'Her')
      .replace(/\bhis\b/g, 'her')
      .replace(/\bHimself\b/g, 'Herself')
      .replace(/\bhimself\b/g, 'herself')
      .replace(/\bSon of\b/g, 'Daughter of')
      .replace(/\bson of\b/g, 'daughter of');
  } else {
    out = out
      .replace(/\bShe\b/g, 'He')
      .replace(/\bshe\b/g, 'he')
      .replace(/\bHerself\b/g, 'Himself')
      .replace(/\bherself\b/g, 'himself')
      .replace(/\bDaughter of\b/g, 'Son of')
      .replace(/\bdaughter of\b/g, 'son of')
      // Object "her" (e.g., "wish her every success", "grant her", "with her.") -> "him"
      .replace(
        /\b(wish|grant|granted|award|awarded|give|given|assist|help|support|know|known|congratulate)\s+her\b/gi,
        (_m, verb: string) => `${verb} him`
      )
      .replace(/\bher(?=\s+(?:every|all|success|best|well|in\b|on\b|at\b|and\b|or\b)|[.,!?;:]|$)/g, 'him')
      // Remaining possessive "Her" / "her" -> "His" / "his"
      .replace(/\bHer\b/g, 'His')
      .replace(/\bher\b/g, 'his');
  }

  return out;
}

export function getCertificateHeading(
  _certType?: CertificateRecord['certType'],
  _language?: AppLang
): string {
  return 'Certificate';
}

export function getCertificateShortLabel(
  certType: CertificateRecord['certType'],
  language: AppLang
): string {
  switch (certType) {
    case 'transfer':
      return language === 'bn' ? 'ছাড়পত্র (টিসি)' : 'Transfer Certificate (TC)';
    case 'character':
      return language === 'bn' ? 'চারিত্রিক সনদপত্র' : 'Character Certificate';
    case 'study':
      return language === 'bn' ? 'অধ্যয়ন সনদপত্র' : 'Study Certificate';
    case 'testimonial':
    default:
      return language === 'bn' ? 'প্রশংসাপত্র' : 'Testimonial';
  }
}

export function buildDefaultCertificateRemarks(
  certType: CertificateRecord['certType'],
  gender: string | undefined,
  _language?: AppLang
): string {
  const p = resolveCertificatePronouns(gender);
  switch (certType) {
    case 'transfer':
      return `${p.subjectCap} has cleared all school dues up to date and is granted this Transfer Certificate upon guardian's request. ${p.subjectCap} bears a good moral character.`;
    case 'character':
      return `To the best of my knowledge, ${p.subject} bears a good moral character and never took part in any activity subversive to school discipline. ${p.subjectCap} was obedient and respectful to ${p.possessive} teachers.`;
    case 'study':
      return `${p.subjectCap} is a regular, punctual, and well-behaved student currently pursuing ${p.possessive} studies satisfactorily at this institution.`;
    case 'testimonial':
    default:
      return `${p.subjectCap} bears a good moral character and participated actively in ${p.possessive} academic and co-curricular activities throughout ${p.possessive} stay at this institution.`;
  }
}

export function normalizeCertificateMatchValue(value?: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normalizeEducationalYear(session?: string, fallbackDateOrYear?: string): string {
  const sMatches = String(session || '').match(/\b(19|20)\d{2}\b/g);
  if (sMatches && sMatches.length > 0) return sMatches[sMatches.length - 1];
  const fMatches = String(fallbackDateOrYear || '').match(/\b(19|20)\d{2}\b/g);
  if (fMatches && fMatches.length > 0) return fMatches[fMatches.length - 1];
  return String(new Date().getFullYear());
}

export function getCertificateFixedIssueDateISO(educationalYear: string): string {
  const eduYearNum =
    Number.parseInt(normalizeEducationalYear(educationalYear), 10) || new Date().getFullYear();
  return `${eduYearNum + 1}-01-02`;
}

export function formatCertificateIssueDateEn(educationalYear: string): string {
  const eduYearNum =
    Number.parseInt(normalizeEducationalYear(educationalYear), 10) || new Date().getFullYear();
  return `January 02, ${eduYearNum + 1}`;
}

export function formatCertificateRefDisplay(certificateNo?: string): string {
  const clean = String(certificateNo || '')
    .trim()
    .replace(/^ref\.?\s*(?:no\.?)?\s*[:\-]?\s*/i, '');
  return clean ? `Ref: ${clean}` : 'Ref: CCSC-2026-001';
}

export function findExistingCertificateForStudent(
  certificates: CertificateRecord[],
  criteria: {
    studentName: string;
    fatherName?: string;
    guardianName?: string;
    motherName?: string;
    educationalYear: string;
  }
): CertificateRecord | undefined {
  const targetYear = normalizeEducationalYear(criteria.educationalYear);
  const targetStudent = normalizeCertificateMatchValue(criteria.studentName);
  if (!targetStudent) return undefined;
  const targetFather = normalizeCertificateMatchValue(criteria.fatherName || criteria.guardianName);
  const targetMother = normalizeCertificateMatchValue(criteria.motherName);

  const matches = certificates.filter((c) => {
    const refYearMatch = String(c.certificateNo || '').match(/^CCSC-(\d{4})-\d+$/i);
    const certYear = normalizeEducationalYear(
      c.session || (refYearMatch ? refYearMatch[1] : ''),
      c.issueDate
    );
    return (
      certYear === targetYear &&
      normalizeCertificateMatchValue(c.studentName) === targetStudent &&
      normalizeCertificateMatchValue(c.fatherName || c.guardianName) === targetFather &&
      normalizeCertificateMatchValue(c.motherName) === targetMother
    );
  });

  if (matches.length === 0) return undefined;
  return (
    matches.find((c) => /^CCSC-\d{4}-\d+$/i.test(String(c.certificateNo || '').trim())) ||
    matches[matches.length - 1]
  );
}

export function computeNextCertificateRefNumber(
  certificates: CertificateRecord[],
  educationalYear: string
): string {
  const year = normalizeEducationalYear(educationalYear);
  const pattern = new RegExp(`^CCSC-${year}-(\\d+)$`, 'i');
  let maxSerial = 0;
  for (const cert of certificates) {
    const m = String(cert.certificateNo || '').trim().match(pattern);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSerial) {
        maxSerial = n;
      }
    }
  }
  return `CCSC-${year}-${String(maxSerial + 1).padStart(3, '0')}`;
}

/**
 * Strictly English institutional header metadata for Certificates.
 * Top row: School Code: 491957 (left) | EMIS Code: 0070240143 (right)
 * Center block: Logo, School Name, Council Bazar, Ranishankail, Thakurgaon, ESTD-2024
 * Strictly English and excludes "Rangpur".
 */
export function getCertificateEnglishHeader(settings: SchoolSettings): {
  schoolCodeLabel: string;
  emisCodeLabel: string;
  schoolName: string;
  locationLine: string;
  estdLabel: string;
  headteacherName: string;
} {
  const stripEstd = (text: string) =>
    stripRangpurFromAddress(
      text
        .replace(/\s*[·|,–-]?\s*(?:estd|est\.?|established)\s*[:.-]?\s*\d{0,4}/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim()
    );

  const schoolCodeVal = String(settings.schoolCode || '491957').trim() || '491957';
  const rawEmis = String(settings.emisCode || '').trim();
  const emisCodeVal = !rawEmis || rawEmis === '00702040143' ? '0070240143' : rawEmis;
  const estdYear = String(settings.establishedYear || '2024').trim() || '2024';

  const schoolName =
    stripEstd(String(settings.schoolName || '')) || 'Council Collegiate School and College';
  const locationLine = 'Council Bazar, Ranishankail, Thakurgaon';
  // Official Headteacher name permanently locked for all issued & downloaded Certificates
  const headteacherName = 'Md Sohel Rana';

  return {
    schoolCodeLabel: `School Code: ${schoolCodeVal}`,
    emisCodeLabel: `EMIS Code: ${emisCodeVal}`,
    schoolName,
    locationLine,
    estdLabel: `ESTD-${estdYear}`,
    headteacherName,
  };
}

export function getCertificateHeaderMetadata(
  settings: SchoolSettings
): {
  schoolCodeText: string;
  establishedText: string;
  emisCodeText: string;
} {
  const schoolCodeRaw = String(settings.schoolCode || '491957').trim();
  const estdRaw = String(settings.establishedYear || '2024').trim();
  const rawEmis = String(settings.emisCode || '').trim();
  const emisRaw = !rawEmis || rawEmis === '00702040143' ? '0070240143' : rawEmis;
  return {
    schoolCodeText: `School Code: ${schoolCodeRaw}`,
    establishedText: `Established ${estdRaw}`,
    emisCodeText: `EMIS Code: ${toBanglaDigits(emisRaw)}`,
  };
}

export function getDualSchoolCodes(
  settings: SchoolSettings,
  language: AppLang
): {
  eiinValue: string;
  schoolCodeValue: string;
  eiinLabel: string;
  schoolCodeLabel: string;
} {
  const schoolCodeRaw = String(settings.schoolCode || '491957').trim();
  return {
    eiinValue: '',
    schoolCodeValue: fmtDigits(schoolCodeRaw, language),
    eiinLabel: '',
    schoolCodeLabel:
      language === 'bn'
        ? `বিদ্যালয় কোড: ${fmtDigits(schoolCodeRaw, 'bn')}`
        : `School Code: ${schoolCodeRaw}`,
  };
}

export interface CertificateBodyContent {
  introParagraph: string;
  resultLine: string | null;
  remarksParagraph: string;
  closingParagraph: string;
  pronouns: CertificatePronouns;
  educationalYear: string;
  formattedIssueDate: string;
  formattedRefNo: string;
}

export function buildCertificateBodyContent(
  cert: CertificateRecord,
  settings: SchoolSettings,
  _language?: AppLang
): CertificateBodyContent {
  const p = resolveCertificatePronouns(cert.studentGender);
  const header = getCertificateEnglishHeader(settings);
  const educationalYear = normalizeEducationalYear(
    cert.session || settings.academicSession,
    cert.issueDate
  );
  const formattedIssueDate = formatCertificateIssueDateEn(educationalYear);
  const formattedRefNo = formatCertificateRefDisplay(cert.certificateNo);

  const fatherOrGuardian =
    String(cert.fatherName || cert.guardianName || '').trim() || 'Registered Guardian';
  const motherPartEn = cert.motherName ? ` and ${String(cert.motherName).trim()}` : '';
  const displayStudentName = String(cert.studentName || '').trim() || 'Student';
  const rollText = String(cert.rollNumber || '').trim() || '—';
  const classText = String(cert.className || '').trim() || '—';

  const hasResult = Boolean(cert.includeResult && String(cert.gpa || '').trim());
  const gpaClean = String(cert.gpa || '').trim();
  const examLabelRaw = String(cert.examName || '').trim();
  const examLabel = /[\u0980-\u09FF]/.test(examLabelRaw)
    ? `Annual Examination ${educationalYear}`
    : examLabelRaw;

  const studyPhrase =
    cert.certType === 'study'
      ? 'is a bonafide student currently studying in'
      : 'was a bonafide student of';

  const introParagraph = `This is to certify that ${displayStudentName}, ${p.childOfEn} ${fatherOrGuardian}${motherPartEn}, ${studyPhrase} Class ${classText} (Class Roll: ${rollText}, Educational Year: ${educationalYear}) at ${header.schoolName}.`;

  let resultLine: string | null = null;
  if (hasResult) {
    resultLine = examLabel
      ? `${p.subjectCap} successfully passed the ${examLabel} and achieved a GPA of ${gpaClean} out of 5.00.`
      : `${p.subjectCap} achieved a GPA of ${gpaClean} out of 5.00 in ${p.possessive} academic examination.`;
  }

  const closingParagraph = `I wish ${p.object} every success and prosperity in ${p.possessive} future academic and personal endeavors.`;

  const remarksRaw = String(cert.remarks || '').trim();
  const hasBengaliRemarks = /[\u0980-\u09FF]/.test(remarksRaw);
  const remarksParagraph =
    remarksRaw && !hasBengaliRemarks
      ? applyGenderPronounsToText(remarksRaw, cert.studentGender)
      : buildDefaultCertificateRemarks(cert.certType, cert.studentGender);

  return {
    introParagraph,
    resultLine,
    remarksParagraph,
    closingParagraph,
    pronouns: p,
    educationalYear,
    formattedIssueDate,
    formattedRefNo,
  };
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
  const words = String(text || '')
    .split(/\s+/)
    .filter(Boolean);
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

function drawPassportPhotoBox(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  placeholderLabel: string
): void {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();

  const pad = 4;
  const ix = x + pad;
  const iy = y + pad;
  const iw = w - pad * 2;
  const ih = h - pad * 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ix, iy, iw, ih, 5);
  ctx.clip();

  if (img && img.width > 0 && img.height > 0) {
    // Cover-crop portrait with top bias so face/head is always framed cleanly
    const scale = Math.max(iw / img.width, ih / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dx = ix + (iw - dw) / 2;
    const dy = iy + (ih - dh) * 0.18;
    ctx.drawImage(img, dx, dy, dw, dh);
  } else {
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(ix, iy, iw, ih);
    // Subtle silhouette icon
    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(ix + iw / 2, iy + ih * 0.36, Math.min(iw, ih) * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(
      ix + iw / 2,
      iy + ih * 0.78,
      iw * 0.32,
      ih * 0.22,
      0,
      Math.PI,
      Math.PI * 2
    );
    ctx.fill();
    ctx.fillStyle = '#64748B';
    ctx.font = '700 11px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(placeholderLabel, ix + iw / 2, iy + ih - 10);
  }
  ctx.restore();
  ctx.restore();
}

export function downloadDataUrl(
  dataUrl: string,
  filename: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  return downloadUniversalDataUrl(dataUrl, filename);
}

export interface RenderedLandscapeCertificate {
  pngDataUrl: string;
  jpegDataUrl: string;
  width: number;
  height: number;
}

/**
 * Wraps a JPEG data URL into a valid single-page A4 Landscape (841.89 x 595.28 pt)
 * standards-compliant PDF 1.4 Blob with zero external libraries.
 */
export function createA4LandscapePdfBlobFromJpegDataUrl(
  jpegDataUrl: string,
  pixelWidth: number,
  pixelHeight: number
): Blob {
  const base64 = jpegDataUrl.split(',')[1] || '';
  const binaryStr = atob(base64);
  const imgBytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    imgBytes[i] = binaryStr.charCodeAt(i);
  }

  const encoder = new TextEncoder();
  const pageW = 841.89;
  const pageH = 595.28;

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offsets: number[] = [0];

  offsets.push(offset);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(offset);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(offset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(offset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
  );
  pushBytes(imgBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(offset);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  const xrefOffset = offset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return new Blob([out], { type: 'application/pdf' });
}

export function downloadLandscapeCertificatePdf(
  rendered: RenderedLandscapeCertificate,
  filename: string,
  externalPrintUrl?: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const safeName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  const sourceImage = rendered.pngDataUrl || rendered.jpegDataUrl;
  if (!sourceImage) {
    return Promise.reject(new Error('Rendered certificate image is empty.'));
  }
  return downloadPDF(
    { imageDataUrl: sourceImage, orientation: 'landscape', marginMm: 0 },
    safeName,
    {
      dialogTitle: 'Open or Save Certificate PDF',
      externalPrintUrl,
    }
  );
}

/**
 * Renders a strictly English A4 Landscape (1754 x 1240 px) Certificate
 * with clean institutional header (no ESTD year, no separate code box),
 * single Ref: CCSC-<Year>-<Serial>, Educational Year, fixed 31 December <Year> issue date,
 * automatic gender-matched pronouns, and optional GPA/Result callout.
 */
export async function renderLandscapeCertificateAssets(params: {
  cert: CertificateRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language?: AppLang;
}): Promise<RenderedLandscapeCertificate> {
  const { cert, settings, schoolLogoUrl } = params;
  const header = getCertificateEnglishHeader(settings);
  const heading = getCertificateHeading(cert.certType);
  const body = buildCertificateBodyContent(cert, settings);

  // Strict A4 Landscape ratio rendered at crisp 300 DPI (2x backing scale: 3508 x 2480 px)
  const W = 1754;
  const H = 1240;
  const dpiScale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = W * dpiScale;
  canvas.height = H * dpiScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { pngDataUrl: '', jpegDataUrl: '', width: canvas.width, height: canvas.height };
  }
  ctx.scale(dpiScale, dpiScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Subtle parchment outer canvas + crisp certificate field
  ctx.fillStyle = '#FFFDF7';
  ctx.fillRect(0, 0, W, H);

  // Outer Navy institutional border
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 10;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // Middle Gold ornamental border
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 4;
  ctx.strokeRect(50, 50, W - 100, H - 100);

  // Fine inner Navy border
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(62, 62, W - 124, H - 124);

  // Ornamental Gold Corner Accents
  const drawCorner = (cx: number, cy: number, dx: number, dy: number) => {
    ctx.save();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * 48);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * 48, cy);
    ctx.stroke();

    ctx.fillStyle = '#0B3B8C';
    ctx.beginPath();
    ctx.arc(cx + dx * 16, cy + dy * 16, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawCorner(74, 74, 1, 1);
  drawCorner(W - 74, 74, -1, 1);
  drawCorner(74, H - 74, 1, -1);
  drawCorner(W - 74, H - 74, -1, -1);

  const [logoImg, sigImg] = await Promise.all([
    loadCanvasImage(resolveSchoolLogoUrl(schoolLogoUrl), FALLBACK_SCHOOL_LOGO_SVG_DATA_URL),
    loadCanvasImage(settings.headteacherSignature),
  ]);

  // Subtle central watermark emblem (7% opacity for crisp print legibility)
  if (logoImg) {
    ctx.save();
    ctx.globalAlpha = 0.07;
    const wmSize = 440;
    ctx.drawImage(logoImg, W / 2 - wmSize / 2, H / 2 - wmSize / 2 + 40, wmSize, wmSize);
    ctx.restore();
  }

  // Top Header Row: Left = School Code: 491957 | Right = EMIS Code: 0070240143
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '700 19px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(header.schoolCodeLabel, 118, 110);
  ctx.textAlign = 'right';
  ctx.fillText(header.emisCodeLabel, W - 118, 110);

  // Center Branding Block: Centered Logo + School Name + Council Bazar Address + ESTD-2024
  const logoCenterX = W / 2;
  const logoCenterY = 148;
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(logoCenterX, logoCenterY, 44, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.drawImage(logoImg, logoCenterX - 41, logoCenterY - 41, 82, 82);
    ctx.restore();

    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(logoCenterX, logoCenterY, 44, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 40px Georgia, serif';
  ctx.fillText(header.schoolName, W / 2, 234);

  ctx.fillStyle = '#000000';
  ctx.font = '700 19px Inter, sans-serif';
  ctx.fillText(header.locationLine, W / 2, 268);

  ctx.fillStyle = '#0B3B8C';
  ctx.font = '700 18px Inter, sans-serif';
  ctx.fillText(header.estdLabel, W / 2, 297);

  // Gold horizontal divider
  const divY = 318;
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(110, divY);
  ctx.lineTo(W - 110, divY);
  ctx.stroke();

  // Certificate Title Banner — strictly "Certificate"
  const bannerW = 420;
  const bannerH = 52;
  const bannerX = W / 2 - bannerW / 2;
  const bannerY = divY + 18;
  ctx.fillStyle = '#0B3B8C';
  ctx.beginPath();
  ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 10);
  ctx.fill();
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 30px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(heading, W / 2, bannerY + 37);

  // Clean Single Metadata Row: Ref: CCSC-<Year>-<Serial> | Educational Year | Issue Date: January 02, <NextYear>
  const metaY = bannerY + 90;
  ctx.font = '700 19px Inter, sans-serif';
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'left';
  ctx.fillText(body.formattedRefNo, 128, metaY);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0B3B8C';
  ctx.fillText(`Educational Year: ${body.educationalYear}`, W / 2, metaY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#000000';
  ctx.fillText(`Issue Date: ${body.formattedIssueDate}`, W - 128, metaY);

  // Crisp hairline beneath metadata row
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(128, metaY + 16);
  ctx.lineTo(W - 128, metaY + 16);
  ctx.stroke();

  // Certificate Body Paragraphs (Strictly English)
  const contentX = 128;
  const contentW = W - 256;
  let curY = metaY + 64;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#000000';
  ctx.font = '600 25px Georgia, serif';

  const drawParagraph = (text: string, lineHeight = 42, extraAfter = 20) => {
    const lines = wrapCanvasText(ctx, text, contentW);
    for (const line of lines) {
      ctx.fillText(line, contentX, curY);
      curY += lineHeight;
    }
    curY += extraAfter;
  };

  drawParagraph(body.introParagraph, 42, 18);

  // Optional Saved GPA / Result Highlight Box (ONLY when Add Result is enabled & GPA saved)
  if (body.resultLine) {
    ctx.font = 'bold 24px Georgia, serif';
    const resLines = wrapCanvasText(ctx, body.resultLine, contentW - 56);
    const boxH = Math.max(66, resLines.length * 36 + 28);
    ctx.fillStyle = '#FFFBEB';
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(contentX, curY - 26, contentW, boxH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0B3B8C';
    let ry = curY + 8;
    for (const rl of resLines) {
      ctx.fillText(rl, contentX + 28, ry);
      ry += 36;
    }
    curY += boxH + 14;
    ctx.fillStyle = '#000000';
    ctx.font = '600 25px Georgia, serif';
  }

  drawParagraph(body.remarksParagraph, 42, 18);
  drawParagraph(body.closingParagraph, 40, 10);

  // Footer Signature Area (Anchored near bottom — Strictly English)
  const sigLineY = H - 155;

  // Left: Office Seal & Date
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(150, sigLineY);
  ctx.lineTo(440, sigLineY);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = '700 19px Inter, sans-serif';
  ctx.fillText('Office Seal & Date', 295, sigLineY + 32);

  // Center: Institutional Verification Seal Stamp
  ctx.save();
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(W / 2, sigLineY - 22, 48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(W / 2, sigLineY - 22, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 14px Inter, sans-serif';
  ctx.fillText('OFFICIAL', W / 2, sigLineY - 26);
  ctx.font = '700 12px Inter, sans-serif';
  ctx.fillText('SEAL', W / 2, sigLineY - 8);
  ctx.restore();

  // Right: Headteacher Signature
  const htCenterX = W - 310;
  if (sigImg) {
    ctx.drawImage(sigImg, htCenterX - 105, sigLineY - 76, 210, 66);
  } else {
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'italic 24px Georgia, serif';
    ctx.fillText(header.headteacherName, htCenterX, sigLineY - 18);
  }

  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(htCenterX - 165, sigLineY);
  ctx.lineTo(htCenterX + 165, sigLineY);
  ctx.stroke();

  ctx.fillStyle = '#000000';
  ctx.font = '800 21px Inter, sans-serif';
  ctx.fillText(header.headteacherName, htCenterX, sigLineY + 32);
  ctx.fillStyle = '#000000';
  ctx.font = '700 15px Inter, sans-serif';
  ctx.fillText(`Headteacher, ${header.schoolName}`, htCenterX, sigLineY + 58);

  return {
    pngDataUrl: canvas.toDataURL('image/png'),
    jpegDataUrl: canvas.toDataURL('image/jpeg', 0.98),
    width: canvas.width,
    height: canvas.height,
  };
}

export async function renderLandscapeCertificateToPngDataUrl(params: {
  cert: CertificateRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language?: AppLang;
}): Promise<string> {
  const rendered = await renderLandscapeCertificateAssets(params);
  return rendered.pngDataUrl;
}

export interface AdmitCardRoutineRow {
  id: string;
  examDate: string;
  dayName: string;
  timeLabel: string;
  subjectLabel: string;
}

/**
 * Renders a crisp high-resolution PNG of a Student's Official Admit Card.
 */
export async function renderAdmitCardToPngDataUrl(params: {
  student: StudentRecord;
  examName: string;
  routineRows: AdmitCardRoutineRow[];
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
  localizeDayNameFn: (dayEn: string, lang: AppLang) => string;
}): Promise<string> {
  const { student, examName, routineRows, settings, schoolLogoUrl, language, localizeDayNameFn } =
    params;
  const meta = getOfficialPrintableMeta(settings);
  const W = 1200;
  const margin = 52;
  const contentW = W - margin * 2;
  const rowH = 44;
  const tableRows = Math.max(1, routineRows.length);
  const H = Math.max(820, 480 + tableRows * rowH + 170);

  const dpiScale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * dpiScale;
  canvas.height = H * dpiScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.scale(dpiScale, dpiScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 5;
  ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  const [logoImg, sigImg, studentPhotoImg] = await Promise.all([
    loadCanvasImage(resolveSchoolLogoUrl(schoolLogoUrl), FALLBACK_SCHOOL_LOGO_SVG_DATA_URL),
    loadCanvasImage(settings.headteacherSignature),
    loadCanvasImage(student.avatarUrl),
  ]);

  // Header
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 46, 94, 40, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 6, 54, 80, 80);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 46, 94, 40, 0, Math.PI * 2);
    ctx.stroke();
  }

  const headerTextMaxW = W - margin * 2 - 332;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 25px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, margin + 104, 80, headerTextMaxW);

  ctx.fillStyle = '#000000';
  ctx.font = '600 13.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, margin + 104, 105, headerTextMaxW);

  ctx.fillStyle = '#000000';
  ctx.font = '700 12.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, margin + 104, 127, headerTextMaxW);

  // Admit Card Badge (top right)
  ctx.fillStyle = '#0B3B8C';
  ctx.beginPath();
  ctx.roundRect(W - margin - 210, 56, 210, 38, 8);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '800 17px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'প্রবেশপত্র' : 'ADMIT CARD', W - margin - 105, 81);

  ctx.fillStyle = '#000000';
  ctx.textAlign = 'right';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(examName, W - margin, 120);

  // Header divider
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(margin, 152);
  ctx.lineTo(W - margin, 152);
  ctx.stroke();

  // Student Details Area (Left 2x2 Info Grid + Right Passport-Style Student Photo Frame)
  const studentDisplayName =
    language === 'bn' ? student.fullNameBn || student.fullName : student.fullName;
  const infoY = 172;
  const infoH = 166;
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(margin, infoY, contentW, infoH, 12);
  ctx.fill();
  ctx.stroke();

  const photoW = 114;
  const photoH = 138;
  const photoX = margin + contentW - photoW - 18;
  const photoY = infoY + 14;
  drawPassportPhotoBox(
    ctx,
    studentPhotoImg,
    photoX,
    photoY,
    photoW,
    photoH,
    language === 'bn' ? 'ছবি' : 'PHOTO'
  );

  const infoGridW = contentW - photoW - 44;
  const cols = [
    {
      label: language === 'bn' ? 'শিক্ষার্থীর নাম' : 'Student Name',
      val: studentDisplayName,
      color: '#050505',
    },
    {
      label: language === 'bn' ? 'রোল নম্বর' : 'Class Roll',
      val: fmtDigits(student.rollNumber, language),
      color: '#0B3B8C',
    },
    {
      label: language === 'bn' ? 'শ্রেণি ও শাখা' : 'Class & Section',
      val: `${localizeClassName(student.className, language)} (${student.section || 'A'})`,
      color: '#050505',
    },
    {
      label: language === 'bn' ? 'অভিভাবক' : 'Guardian',
      val: student.guardianName || '—',
      color: '#050505',
    },
  ];

  const halfW = infoGridW / 2;
  cols.forEach((c, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = margin + 22 + col * halfW;
    const cy = infoY + 38 + row * 72;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(c.label, cx, cy);

    ctx.fillStyle = c.color === '#050505' ? '#000000' : c.color;
    ctx.font = '800 19px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(c.val.slice(0, 32), cx, cy + 28);
  });

  // Routine Section Header
  let y = infoY + infoH + 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'পরীক্ষার রুটিন' : 'EXAMINATION ROUTINE'} (${localizeClassName(student.className, language)})`,
    margin,
    y
  );
  y += 16;

  // Routine Table
  const colWidths = [180, 170, 250, contentW - 600];
  const headers = [
    language === 'bn' ? 'তারিখ' : 'Date',
    language === 'bn' ? 'বার' : 'Day',
    language === 'bn' ? 'সময়' : 'Time',
    language === 'bn' ? 'বিষয়' : 'Subject',
  ];

  let x = margin;
  ctx.fillStyle = '#E7F3FF';
  ctx.fillRect(margin, y, contentW, 44);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.5;

  headers.forEach((h, idx) => {
    const cw = colWidths[idx];
    ctx.strokeRect(x, y, cw, 44);
    ctx.fillStyle = '#000000';
    ctx.font = '800 15px Inter, "Noto Sans Bengali", sans-serif';
    ctx.textAlign = idx === 3 ? 'left' : 'center';
    ctx.fillText(h, idx === 3 ? x + 16 : x + cw / 2, y + 28);
    x += cw;
  });
  y += 44;

  if (routineRows.length === 0) {
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(margin, y, contentW, rowH);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = '600 14px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      language === 'bn'
        ? 'অনুমোদিত পরীক্ষার রুটিন এখনো যুক্ত হয়নি।'
        : 'Approved examination routine will appear here once published.',
      W / 2,
      y + 28
    );
  } else {
    routineRows.forEach((row, idx) => {
      x = margin;
      ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      ctx.fillRect(margin, y, contentW, rowH);

      const vals = [
        formatDateDMY(row.examDate, language),
        localizeDayNameFn(row.dayName, language),
        row.timeLabel,
        row.subjectLabel,
      ];

      vals.forEach((v, cIdx) => {
        const cw = colWidths[cIdx];
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.25;
        ctx.strokeRect(x, y, cw, rowH);
        ctx.fillStyle = cIdx === 0 ? '#0B3B8C' : '#000000';
        ctx.font =
          cIdx === 0 || cIdx === 3
            ? '700 15px Inter, "Noto Sans Bengali", sans-serif'
            : '600 14.5px Inter, "Noto Sans Bengali", sans-serif';
        ctx.textAlign = cIdx === 3 ? 'left' : 'center';
        ctx.fillText(v, cIdx === 3 ? x + 16 : x + cw / 2, y + 28);
        x += cw;
      });
      y += rowH;
    });
  }

  // Footer Signatures
  const sigY = H - 86;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(margin + 20, sigY);
  ctx.lineTo(margin + 240, sigY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'শ্রেণি শিক্ষক' : 'Class Teacher', margin + 130, sigY + 26);

  const htX = W - margin - 140;
  if (sigImg) {
    ctx.drawImage(sigImg, htX - 75, sigY - 52, 150, 46);
  } else {
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'italic 17px Georgia, serif';
    ctx.fillText(getLocalizedHeadteacherName(settings), htX, sigY - 12);
  }
  ctx.strokeStyle = '#000000';
  ctx.beginPath();
  ctx.moveTo(htX - 115, sigY);
  ctx.lineTo(htX + 115, sigY);
  ctx.stroke();
  ctx.fillStyle = '#000000';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${getLocalizedHeadteacherName(settings)}`,
    htX,
    sigY + 26
  );

  return canvas.toDataURL('image/png');
}

/**
 * Renders an Official Money / Fee Receipt as a crisp high-resolution PNG.
 */
export async function renderFeeReceiptToPngDataUrl(params: {
  receipt: FeeReceiptRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
  localizedFeeType: string;
  localizedPaymentMethod: string;
}): Promise<string> {
  const {
    receipt,
    settings,
    schoolLogoUrl,
    language,
    localizedFeeType,
    localizedPaymentMethod,
  } = params;
  const meta = getOfficialPrintableMeta(settings);
  const W = 1100;
  const H = 740;
  const margin = 52;

  const dpiScale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * dpiScale;
  canvas.height = H * dpiScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.scale(dpiScale, dpiScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 5;
  ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  const [logoImg, sigImg] = await Promise.all([
    loadCanvasImage(resolveSchoolLogoUrl(schoolLogoUrl), FALLBACK_SCHOOL_LOGO_SVG_DATA_URL),
    loadCanvasImage(settings.headteacherSignature),
  ]);

  // Centered official school logo watermark (7% subtle opacity so receipt text stays razor-sharp)
  if (logoImg) {
    ctx.save();
    ctx.globalAlpha = 0.07;
    const wmSize = 352;
    ctx.drawImage(logoImg, (W - wmSize) / 2, H * 0.54 - wmSize / 2, wmSize, wmSize);
    ctx.restore();
  }

  // Header
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 46, 98, 40, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 6, 58, 80, 80);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 46, 98, 40, 0, Math.PI * 2);
    ctx.stroke();
  }

  const receiptHeaderMaxW = W - margin * 2 - 348;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 25px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.primaryName, margin + 104, 80, receiptHeaderMaxW);

  ctx.fillStyle = '#000000';
  ctx.font = '600 13.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.locationLine, margin + 104, 105, receiptHeaderMaxW);

  ctx.fillStyle = '#000000';
  ctx.font = '700 12.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(meta.codesLine, margin + 104, 127, receiptHeaderMaxW);

  // Right badge
  ctx.fillStyle = '#059669';
  ctx.beginPath();
  ctx.roundRect(W - margin - 230, 56, 230, 38, 8);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '800 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn' ? 'অফিসিয়াল মানি রসিদ' : 'OFFICIAL MONEY RECEIPT',
    W - margin - 115,
    81
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#000000';
  ctx.font = '800 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'রসিদ নং:' : 'Receipt No:'} ${fmtDigits(receipt.receiptNo, language)}`,
    W - margin,
    120
  );
  ctx.fillStyle = '#000000';
  ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'তারিখ:' : 'Date:'} ${formatDateDMY(receipt.createdAt, language)}`,
    W - margin,
    142
  );

  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(margin, 162);
  ctx.lineTo(W - margin, 162);
  ctx.stroke();

  // Details Card (transparent interior so centered logo watermark stays completely visible)
  const boxX = margin;
  const boxY = 192;
  const boxW = W - margin * 2;
  const boxH = 310;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 12);
  ctx.stroke();

  const amountStr = fmtDigits(Number(receipt.amount || 0).toLocaleString(), language);
  const fields: Array<{ label: string; value: string; accent?: boolean }> = [
    {
      label: language === 'bn' ? 'শিক্ষার্থীর নাম' : 'Student Name',
      value: receipt.studentName,
    },
    {
      label: language === 'bn' ? 'শ্রেণি ও রোল' : 'Class & Roll',
      value: `${localizeClassName(receipt.className, language)} · ${language === 'bn' ? 'রোল' : 'Roll'} ${receipt.rollNumber ? fmtDigits(receipt.rollNumber, language) : '—'}`,
    },
    {
      label: language === 'bn' ? 'ফির ধরন ও সময়কাল' : 'Fee Category & Period',
      value: `${localizedFeeType} (${fmtDigits(receipt.month || receipt.session || settings.academicSession, language)})`,
    },
    {
      label: language === 'bn' ? 'পরিশোধিত পরিমাণ' : 'Amount Paid',
      value: `৳${amountStr} (${localizedPaymentMethod})`,
      accent: true,
    },
  ];

  fields.forEach((f, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = boxX + 30 + col * (boxW / 2 - 10);
    const fy = boxY + 46 + row * 104;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(f.label, fx, fy);

    ctx.fillStyle = f.accent ? '#047857' : '#000000';
    ctx.font = f.accent
      ? '800 28px Inter, "Noto Sans Bengali", sans-serif'
      : '800 21px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(f.value, fx, fy + 36);
  });

  if (receipt.discountApplied && receipt.discountApplied > 0) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6A1B9A';
    ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
    const discAmtStr = fmtDigits(Math.round(receipt.discountApplied).toLocaleString(), language);
    const discNote = receipt.discountNote ? ` (${receipt.discountNote})` : '';
    ctx.fillText(
      `${language === 'bn' ? 'প্রযোজ্য ডিসকাউন্ট:' : 'Applied Discount:'} −৳${discAmtStr}${discNote}`,
      boxX + 30,
      boxY + 254,
      boxW - 60
    );
  }

  if (receipt.notes) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = '700 14px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      `${language === 'bn' ? 'কারণ / মন্তব্য:' : 'Reason / Remarks:'} ${receipt.notes}`,
      boxX + 30,
      boxY + (receipt.discountApplied && receipt.discountApplied > 0 ? 286 : 275),
      boxW - 60
    );
  }

  // Footer
  const sigY = H - 106;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#000000';
  ctx.font = '700 16px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'সংগ্রহকারী:' : 'Collected by:'} ${receipt.collectedByName || '—'}`,
    margin,
    sigY + 12
  );

  const htX = W - margin - 140;
  if (sigImg) {
    ctx.drawImage(sigImg, htX - 75, sigY - 56, 150, 48);
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'italic 18px Georgia, serif';
    ctx.fillText(getLocalizedHeadteacherName(settings), htX, sigY - 12);
  }
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(htX - 120, sigY);
  ctx.lineTo(htX + 120, sigY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = '700 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${getLocalizedHeadteacherName(settings)}`,
    htX,
    sigY + 26
  );

  return canvas.toDataURL('image/png');
}

/**
 * Renders an Official Money / Fee Receipt directly as a pure Base64
 * `data:application/pdf;base64,...` URI ready for direct mobile/APK download or sharing.
 */
export async function renderFeeReceiptToPdfDataUrl(params: {
  receipt: FeeReceiptRecord;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
  localizedFeeType: string;
  localizedPaymentMethod: string;
}): Promise<{ pdfDataUrl: string; pngDataUrl: string }> {
  const pngDataUrl = await renderFeeReceiptToPngDataUrl(params);
  if (!pngDataUrl) {
    return { pdfDataUrl: '', pngDataUrl: '' };
  }
  const pdfDataUrl = await renderImageDataUrlToA4PdfDataUrl(pngDataUrl, 'portrait');
  return { pdfDataUrl, pngDataUrl };
}

/**
 * Renders a multi-item Economic Account Money Receipt (Received Copy) as a high-res PNG.
 */
export async function renderEconomicMoneyReceiptToPngDataUrl(params: {
  receipt: EconomicMoneyReceiptData;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<string> {
  const { receipt, settings, schoolLogoUrl, language } = params;
  const meta = getOfficialPrintableMeta(settings);
  const items = Array.isArray(receipt.items) && receipt.items.length > 0 ? receipt.items : [];
  const rowHeight = 46;
  const tableRowsH = Math.max(1, items.length) * rowHeight;
  const paymentHistory = Array.isArray(receipt.paymentHistory) ? receipt.paymentHistory : [];
  const hasHistoryStrip = paymentHistory.length > 0;
  const W = 1100;
  const H = Math.max(
    900,
    635 + tableRowsH + (hasHistoryStrip ? 46 : 0) + (receipt.notes ? 44 : 0)
  );
  const margin = 52;

  const dpiScale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * dpiScale;
  canvas.height = H * dpiScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.scale(dpiScale, dpiScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Clean white background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Double institutional border
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 5;
  ctx.strokeRect(20, 20, W - 40, H - 40);
  ctx.strokeStyle = '#D4A017';
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, W - 60, H - 60);

  const [logoImg, sigImg] = await Promise.all([
    loadCanvasImage(resolveSchoolLogoUrl(schoolLogoUrl), FALLBACK_SCHOOL_LOGO_SVG_DATA_URL),
    loadCanvasImage(settings.headteacherSignature),
  ]);

  // Centered official school logo watermark (7% subtle opacity so fee rows stay crisp)
  if (logoImg) {
    ctx.save();
    ctx.globalAlpha = 0.07;
    const wmSize = 388;
    ctx.drawImage(logoImg, (W - wmSize) / 2, H * 0.54 - wmSize / 2, wmSize, wmSize);
    ctx.restore();
  }

  // Top codes bar
  ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'left';
  ctx.fillText(`School Code: ${settings.schoolCode || '491957'}`, margin, 56);
  ctx.textAlign = 'right';
  ctx.fillText(`EMIS Code: ${settings.emisCode || '0070240143'}`, W - margin, 56);

  // School Logo
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + 46, 118, 40, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, margin + 6, 78, 80, 80);
    ctx.restore();
    ctx.strokeStyle = '#D4A017';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(margin + 46, 118, 40, 0, Math.PI * 2);
    ctx.stroke();
  }

  // School Title & Address
  const headerMaxW = W - margin * 2 - 365;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 25px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    meta.primaryName || 'Council Collegiate School and College',
    margin + 104,
    102,
    headerMaxW
  );

  ctx.fillStyle = '#000000';
  ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    meta.locationLine || 'Council Bazar, Ranishankail, Thakurgaon | ESTD-2024',
    margin + 104,
    126,
    headerMaxW
  );

  ctx.fillStyle = '#0F766E';
  ctx.font = '700 12.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn' ? 'অর্থনৈতিক হিসাব — ফি আদায়ের রসিদ' : 'Economic Account — Official Fee Receipt',
    margin + 104,
    148,
    headerMaxW
  );

  // Right Received Copy Badge
  ctx.fillStyle = '#059669';
  ctx.beginPath();
  ctx.roundRect(W - margin - 256, 74, 256, 40, 9);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '800 14.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn' ? 'মানি রসিদ (রিসিভড কপি)' : 'MONEY RECEIPT (RECEIVED COPY)',
    W - margin - 128,
    99
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#000000';
  ctx.font = '800 14.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'রসিদ নং:' : 'Receipt No:'} ${fmtDigits(receipt.receiptNo, language)}`,
    W - margin,
    136
  );
  ctx.fillStyle = '#000000';
  ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${language === 'bn' ? 'তারিখ:' : 'Date:'} ${formatDateDMY(receipt.date, language)}`,
    W - margin,
    157
  );

  // Header divider
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(margin, 178);
  ctx.lineTo(W - margin, 178);
  ctx.stroke();

  // Student info card (transparent interior so watermark stays visible)
  const infoX = margin;
  const infoY = 198;
  const infoW = W - margin * 2;
  const infoH = 116;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(infoX, infoY, infoW, infoH, 10);
  ctx.stroke();

  const col1X = infoX + 24;
  const col2X = infoX + infoW * 0.52;
  ctx.textAlign = 'left';

  ctx.fillStyle = '#000000';
  ctx.font = '700 13px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'শিক্ষার্থীর নাম' : 'Student Name', col1X, infoY + 28);
  ctx.fillStyle = '#000000';
  ctx.font = '800 19px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(receipt.studentName, col1X, infoY + 52, infoW * 0.46);

  ctx.fillStyle = '#000000';
  ctx.font = '700 13px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'শ্রেণি ও রোল' : 'Class & Roll', col2X, infoY + 28);
  ctx.fillStyle = '#000000';
  ctx.font = '800 18px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${localizeClassName(receipt.className, language)}  |  ${language === 'bn' ? 'রোল' : 'Roll'}: ${
      receipt.rollNumber ? fmtDigits(receipt.rollNumber, language) : '—'
    }`,
    col2X,
    infoY + 52,
    infoW * 0.44
  );

  ctx.fillStyle = '#000000';
  ctx.font = '700 13px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'শিক্ষাবর্ষ / সেশন' : 'Session / Year', col1X, infoY + 84);
  ctx.fillStyle = '#000000';
  ctx.font = '800 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(fmtDigits(receipt.session || settings.academicSession, language), col1X + 122, infoY + 84);

  ctx.fillStyle = '#000000';
  ctx.font = '700 13px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'পেমেন্ট মাধ্যম' : 'Payment Method', col2X, infoY + 84);
  ctx.fillStyle = '#047857';
  ctx.font = '800 15px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(receipt.paymentMethod || 'Cash', col2X + 132, infoY + 84);

  // Itemized Fee Table
  const tableX = margin;
  const tableY = infoY + infoH + 22;
  const tableW = W - margin * 2;
  const headerH = 42;

  ctx.fillStyle = '#0B3B8C';
  ctx.beginPath();
  ctx.roundRect(tableX, tableY, tableW, headerH, [8, 8, 0, 0]);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 14px Inter, "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(language === 'bn' ? 'ক্রমিক' : 'SL', tableX + 18, tableY + 26);
  ctx.fillText(language === 'bn' ? 'ফির বিবরণ' : 'Fee Description', tableX + 86, tableY + 26);
  ctx.fillText(language === 'bn' ? 'সময়কাল / মাস' : 'Period / Month', tableX + 540, tableY + 26);
  ctx.textAlign = 'right';
  ctx.fillText(language === 'bn' ? 'পরিমাণ (৳)' : 'Amount (৳)', tableX + tableW - 22, tableY + 26);

  let cursorY = tableY + headerH;
  items.forEach((item, idx) => {
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(tableX, cursorY, tableW, rowHeight);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = '700 14px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(fmtDigits(String(idx + 1).padStart(2, '0'), language), tableX + 18, cursorY + 29);

    ctx.fillStyle = '#000000';
    ctx.font = '700 15.5px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(item.label, tableX + 86, cursorY + 29, 430);

    ctx.fillStyle = '#000000';
    ctx.font = '700 14px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      fmtDigits(item.month || receipt.session || settings.academicSession, language),
      tableX + 540,
      cursorY + 29,
      200
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#047857';
    ctx.font = '800 16px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      `৳${fmtDigits(Math.round(item.amount).toLocaleString(), language)}`,
      tableX + tableW - 22,
      cursorY + 29
    );

    cursorY += rowHeight;
  });

  // Total Paid Row (translucent tint so watermark remains uninterrupted)
  const totalRowH = 52;
  ctx.fillStyle = 'rgba(236, 253, 245, 0.5)';
  ctx.fillRect(tableX, cursorY, tableW, totalRowH);
  ctx.strokeStyle = '#059669';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(tableX, cursorY, tableW, totalRowH);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#065F46';
  ctx.font = '800 17px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    language === 'bn' ? 'মোট পরিশোধিত (এই রসিদে)' : 'TOTAL PAID (THIS RECEIPT)',
    tableX + 20,
    cursorY + 32
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = '#047857';
  ctx.font = '800 22px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `৳${fmtDigits(Math.round(receipt.totalPaid).toLocaleString(), language)}`,
    tableX + tableW - 22,
    cursorY + 33
  );

  cursorY += totalRowH + 20;

  // Prominent 4-Item Summary Box:
  // 1. Yearly Total Fee (+ Due 2026 if any) | 2. Paid Now (Date) | 3. Total Paid | 4. Remaining Due (Paid/Clear)
  const cardGap = 12;
  const cardW = (tableW - cardGap * 3) / 4;
  const cardH = 84;
  const is2026Session = String(receipt.session || '').trim().startsWith('2026');
  const carried2026Due = Math.max(0, Math.round(Number(receipt.carriedForward2026Due) || 0));
  const yearlyFeeDisplay =
    typeof receipt.currentYearTotalFee === 'number' && Number.isFinite(receipt.currentYearTotalFee)
      ? Math.max(0, Math.round(receipt.currentYearTotalFee))
      : Math.max(0, Math.round(receipt.totalPayable) - carried2026Due);
  const cumulativePaidVal =
    typeof receipt.cumulativeTotalPaid === 'number' && Number.isFinite(receipt.cumulativeTotalPaid)
      ? receipt.cumulativeTotalPaid
      : Math.max(receipt.totalPaid, Math.max(0, receipt.totalPayable - receipt.remainingDue));
  const remDueVal = Math.max(0, Math.round(receipt.accruedDueAmount ?? receipt.remainingDue));
  const receiptDateDmy = formatDateDMY(receipt.date, 'en');

  const summaryCards = [
    {
      label: language === 'bn' ? 'বাৎসরিক মোট ফি' : 'Yearly Total Fee',
      sub:
        carried2026Due > 0
          ? `+ Due 2026: ৳${fmtDigits(carried2026Due.toLocaleString(), language)}`
          : language === 'bn'
            ? 'Yearly Total Fee'
            : 'বাৎসরিক মোট ফি',
      value: `৳${fmtDigits(yearlyFeeDisplay.toLocaleString(), language)}`,
      bg: '#F8FAFC',
      border: '#CBD5E1',
      color: '#0F172A',
    },
    {
      label: `${language === 'bn' ? 'জমা' : 'Paid Now'} (${receiptDateDmy})`,
      sub: language === 'bn' ? 'প্রদানের তারিখ ও জমা' : 'Payment Date & Paid',
      value: `৳${fmtDigits(Math.round(receipt.totalPaid).toLocaleString(), language)}`,
      bg: '#ECFDF5',
      border: '#34D399',
      color: '#047857',
    },
    {
      label: 'Total Paid (মোট প্রদানকৃত)',
      sub: language === 'bn' ? 'সর্বমোট প্রদানকৃত' : 'Cumulative Paid',
      value: `৳${fmtDigits(Math.round(cumulativePaidVal).toLocaleString(), language)}`,
      bg: '#EFF6FF',
      border: '#93C5FD',
      color: '#1D4ED8',
    },
    {
      label: 'Remaining Due (অবশিষ্ট বকেয়া)',
      sub:
        remDueVal === 0
          ? language === 'bn'
            ? 'পরিশোধিত (৳০)'
            : 'Balance Cleared (৳0)'
          : language === 'bn'
            ? 'অবশিষ্ট বকেয়া'
            : 'Balance Due',
      value:
        remDueVal === 0
          ? 'Paid / Clear'
          : is2026Session
            ? `Due 2026: ৳${fmtDigits(remDueVal.toLocaleString(), language)}`
            : `৳${fmtDigits(remDueVal.toLocaleString(), language)}`,
      bg: remDueVal > 0 ? '#FFF1F2' : '#ECFDF5',
      border: remDueVal > 0 ? '#FDA4AF' : '#6EE7B7',
      color: remDueVal > 0 ? '#BE123C' : '#047857',
    },
  ];

  summaryCards.forEach((sc, idx) => {
    const cx = tableX + idx * (cardW + cardGap);
    ctx.fillStyle = sc.bg;
    ctx.strokeStyle = sc.border;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(cx, cursorY, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = '800 12px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(sc.label, cx + cardW / 2, cursorY + 23, cardW - 12);

    ctx.fillStyle = sc.color === '#0F172A' ? '#000000' : sc.color;
    ctx.font = '800 19px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(sc.value, cx + cardW / 2, cursorY + 53, cardW - 12);

    ctx.fillStyle = carried2026Due > 0 && idx === 0 ? '#B45309' : '#000000';
    ctx.font = '700 10.5px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(sc.sub, cx + cardW / 2, cursorY + 73, cardW - 12);
  });

  cursorY += cardH + 10;

  // Compact Payment History Log Strip
  if (hasHistoryStrip) {
    const histItems = paymentHistory.slice(-6).map((h) => {
      const d = formatDateDMY(h.date, 'en');
      const a = Math.max(0, Math.round(Number(h.amount) || 0)).toLocaleString();
      return `${d}: ৳${a}${h.isCurrent ? ' (Now)' : ''}`;
    });
    const prefix =
      paymentHistory.length > 6 ? `+${paymentHistory.length - 6} earlier | ` : '';
    const historyLine = `${language === 'bn' ? 'জমার ইতিহাস:' : 'Payment History:'} ${prefix}${histItems.join('  •  ')}`;

    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect(tableX, cursorY, tableW, 34, 8);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = '700 12.5px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(historyLine, tableX + 14, cursorY + 21, tableW - 28);
    cursorY += 42;
  }

  // Live Accrued Monthly Balance Status Strip (Due / Paid Clear / Advance)
  if (receipt.balanceStatus) {
    const dueLabelStr = is2026Session
      ? `Due 2026: ৳${fmtDigits(remDueVal.toLocaleString(), language)}`
      : `Due: ৳${fmtDigits(remDueVal.toLocaleString(), language)}`;
    const statusText =
      receipt.balanceStatus === 'due'
        ? `${language === 'bn' ? 'হিসাব স্থিতি:' : 'Balance Status:'} ${dueLabelStr}${
            receipt.accruedPayable !== undefined
              ? ` (${language === 'bn' ? 'মোট প্রদেয়' : 'Total Payable'}: ৳${fmtDigits(
                  Math.round(receipt.accruedPayable).toLocaleString(),
                  language
                )})`
              : ''
          }`
        : receipt.balanceStatus === 'advance'
          ? `${language === 'bn' ? 'হিসাব স্থিতি:' : 'Balance Status:'} Advance: ৳${fmtDigits(
              Math.round(receipt.advanceAmount || 0).toLocaleString(),
              language
            )}`
          : receipt.balanceStatus === 'no_due_added'
            ? `${language === 'bn' ? 'হিসাব স্থিতি:' : 'Balance Status:'} ${language === 'bn' ? 'কোনো বকেয়া যুক্ত নেই (No Due Added)' : 'No Due Added'}`
            : receipt.balanceStatus === 'not_set'
              ? `${language === 'bn' ? 'হিসাব স্থিতি:' : 'Balance Status:'} ${language === 'bn' ? 'ফি যুক্ত করা হয়নি (Fee Not Added)' : 'Fee Not Added / Pending Setup'}`
              : `${language === 'bn' ? 'হিসাব স্থিতি:' : 'Balance Status:'} Paid / Clear`;

    const stripBg =
      receipt.balanceStatus === 'due'
        ? '#FFF1F2'
        : receipt.balanceStatus === 'advance'
          ? '#EFF6FF'
          : receipt.balanceStatus === 'no_due_added'
            ? '#F1F5F9'
            : receipt.balanceStatus === 'not_set'
              ? '#FFFBEB'
              : '#ECFDF5';
    const stripBorder =
      receipt.balanceStatus === 'due'
        ? '#FDA4AF'
        : receipt.balanceStatus === 'advance'
          ? '#93C5FD'
          : receipt.balanceStatus === 'no_due_added'
            ? '#CBD5E1'
            : receipt.balanceStatus === 'not_set'
              ? '#FCD34D'
              : '#6EE7B7';
    const stripColor =
      receipt.balanceStatus === 'due'
        ? '#BE123C'
        : receipt.balanceStatus === 'advance'
          ? '#1D4ED8'
          : receipt.balanceStatus === 'no_due_added'
            ? '#475569'
            : receipt.balanceStatus === 'not_set'
              ? '#B45309'
              : '#047857';

    ctx.fillStyle = stripBg;
    ctx.strokeStyle = stripBorder;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(tableX, cursorY, tableW, 34, 8);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = stripColor;
    ctx.font = '700 13px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(statusText, tableX + tableW / 2, cursorY + 21, tableW - 20);
    cursorY += 44;
  } else {
    cursorY += 6;
  }

  if (receipt.notes) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      `${language === 'bn' ? 'মন্তব্য:' : 'Note:'} ${receipt.notes}`,
      tableX + 4,
      cursorY + 14,
      tableW - 8
    );
  }

  // Footer Signatures
  const sigY = H - 96;
  const colSigX = margin + 125;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(colSigX - 110, sigY);
  ctx.lineTo(colSigX + 110, sigY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = '700 14.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(receipt.collectedByName || 'Accounts Office', colSigX, sigY - 10);
  ctx.fillStyle = '#000000';
  ctx.font = '700 13.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(language === 'bn' ? 'সংগ্রহকারী / হিসাবরক্ষক' : 'Collected By / Accounts', colSigX, sigY + 24);

  const htX = W - margin - 140;
  const htName = getLocalizedHeadteacherName(settings) || 'Md Sohel Rana';
  if (sigImg) {
    ctx.drawImage(sigImg, htX - 75, sigY - 56, 150, 48);
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0B3B8C';
    ctx.font = 'italic 18px Georgia, serif';
    ctx.fillText(htName, htX, sigY - 12);
  }
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(htX - 120, sigY);
  ctx.lineTo(htX + 120, sigY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = '700 14.5px Inter, "Noto Sans Bengali", sans-serif';
  ctx.fillText(`${language === 'bn' ? 'প্রধান শিক্ষক' : 'Headteacher'}, ${htName}`, htX, sigY + 24);

  return canvas.toDataURL('image/png');
}

/**
 * Renders a multi-item Economic Account Money Receipt directly as an A4 PDF data URL.
 */
export async function renderEconomicMoneyReceiptToPdfDataUrl(params: {
  receipt: EconomicMoneyReceiptData;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: AppLang;
}): Promise<{ pdfDataUrl: string; pngDataUrl: string }> {
  const pngDataUrl = await renderEconomicMoneyReceiptToPngDataUrl(params);
  if (!pngDataUrl) {
    return { pdfDataUrl: '', pngDataUrl: '' };
  }
  const pdfDataUrl = await renderImageDataUrlToA4PdfDataUrl(pngDataUrl, 'portrait');
  return { pdfDataUrl, pngDataUrl };
}
