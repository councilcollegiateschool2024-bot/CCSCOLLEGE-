import {
  COUNTRY_CODES,
  type AdmissionFeeStatus,
  type AdmissionRecord,
  type GuardianType,
  type SchoolSettings,
  type StructuredAddress,
} from '../types';
import { formatStructuredAddress } from './bdLocations';
import {
  formatDateDMY,
  getTodayISO,
  normalizeOfficialSchoolAddress,
  resolveSchoolLogoUrl,
  sanitizeHeadteacherName,
} from './utils';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  downloadPDF,
  loadSafeCanvasImage,
} from './universalDownload';

function loadCanvasImage(
  src?: string | null,
  fallbackDataUrl?: string
): Promise<HTMLImageElement | null> {
  return loadSafeCanvasImage(src, fallbackDataUrl);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['—'];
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
  x: number,
  y: number,
  w: number,
  h: number,
  img: HTMLImageElement | null,
  opts: { label: string; sublabel: string }
): void {
  ctx.save();
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.5;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  if (img && img.width > 0 && img.height > 0) {
    const pad = 4;
    const innerW = w - pad * 2;
    const innerH = h - pad * 2;
    const scale = Math.max(innerW / img.width, innerH / img.height);
    const sw = innerW / scale;
    const sh = innerH / scale;
    const sx = (img.width - sw) / 2;
    const sy = (img.height - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x + pad, y + pad, innerW, innerH);
  } else {
    ctx.fillStyle = '#64748B';
    ctx.font = '700 11px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.label, x + w / 2, y + h / 2 - 10, w - 12);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 11px "Noto Sans Bengali", "DM Sans", sans-serif';
    ctx.fillText(opts.sublabel, x + w / 2, y + h / 2 + 12, w - 12);
  }
  ctx.restore();
}

export interface AdmissionFormPdfInput {
  id?: string;
  applicantName: string;
  applicantNameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  birthCertificateNo?: string;
  fatherNidNo?: string;
  motherNidNo?: string;
  studentPhotoUrl?: string;
  dateOfBirth?: string;
  gender?: string;
  appliedClass: string;
  admissionYear?: string;
  phoneCode?: string;
  phoneNumber?: string;
  normalizedPhone?: string;
  guardianType?: GuardianType;
  guardianName?: string;
  guardianRelation?: string;
  guardianPhoneCode?: string;
  guardianPhoneNumber?: string;
  guardianNormalizedPhone?: string;
  previousSchool?: string;
  previousClass?: string;
  previousRoll?: string;
  address?: string;
  presentAddress?: StructuredAddress;
  permanentAddress?: StructuredAddress;
  sameAsPresentAddress?: boolean;
  status?: 'pending' | 'approved';
  admissionFeeAmount?: number;
  admissionFeeDiscount?: number;
  admissionFeePaidAmount?: number;
  admissionFeeStatus?: AdmissionFeeStatus;
  admissionFeePaymentMethod?: string;
  createdAt?: string;
}

export interface RenderedAdmissionFormA4 {
  pngDataUrl: string;
  jpegDataUrl: string;
  width: number;
  height: number;
}

export function admissionRecordToPdfInput(adm: AdmissionRecord): AdmissionFormPdfInput {
  const createdIso =
    typeof adm.createdAt === 'string'
      ? adm.createdAt
      : adm.createdAt && typeof adm.createdAt === 'object' && 'toDate' in adm.createdAt
        ? (adm.createdAt as { toDate: () => Date }).toDate().toISOString()
        : undefined;
  return {
    id: adm.id,
    applicantName: adm.applicantName,
    applicantNameBn: adm.applicantNameBn,
    fatherName: adm.fatherName,
    fatherNameBn: adm.fatherNameBn,
    motherName: adm.motherName,
    motherNameBn: adm.motherNameBn,
    birthCertificateNo: adm.birthCertificateNo,
    fatherNidNo: adm.fatherNidNo,
    motherNidNo: adm.motherNidNo,
    studentPhotoUrl: adm.studentPhotoUrl,
    dateOfBirth: adm.dateOfBirth,
    gender: adm.gender,
    appliedClass: adm.appliedClass,
    admissionYear: adm.admissionYear,
    phoneCode: adm.phoneCode,
    phoneNumber: adm.phoneNumber,
    normalizedPhone: adm.normalizedPhone,
    guardianType: adm.guardianType,
    guardianName: adm.guardianName,
    guardianRelation: adm.guardianRelation,
    guardianPhoneCode: adm.guardianPhoneCode,
    guardianPhoneNumber: adm.guardianPhoneNumber,
    guardianNormalizedPhone: adm.guardianNormalizedPhone,
    previousSchool: adm.previousSchool,
    previousClass: adm.previousClass,
    previousRoll: adm.previousRoll,
    address: adm.address,
    presentAddress: adm.presentAddress,
    permanentAddress: adm.permanentAddress,
    sameAsPresentAddress: adm.sameAsPresentAddress,
    status: adm.status,
    admissionFeeAmount: adm.admissionFeeAmount,
    admissionFeeDiscount: adm.admissionFeeDiscount,
    admissionFeePaidAmount: adm.admissionFeePaidAmount,
    admissionFeeStatus: adm.admissionFeeStatus,
    admissionFeePaymentMethod: adm.admissionFeePaymentMethod,
    createdAt: createdIso,
  };
}

/**
 * Matches an enrolled StudentRecord to its original approved AdmissionRecord (if any)
 * so the student's complete admission form, documents, and A4 PDF remain preserved inside their Student Profile.
 */
export function findLinkedAdmissionForStudent(
  student: Pick<
    import('../types').StudentRecord,
    | 'id'
    | 'fullName'
    | 'fatherName'
    | 'motherName'
    | 'className'
    | 'session'
    | 'admissionYear'
    | 'normalizedPhone'
    | 'birthCertificateNo'
    | 'admissionFeeReceiptNo'
  >,
  admissions: AdmissionRecord[]
): AdmissionRecord | null {
  if (!admissions || admissions.length === 0) return null;

  const normText = (v?: string) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const normDigits = (v?: string) => String(v || '').replace(/\D/g, '');
  const stuName = normText(student.fullName);
  const stuFather = normText(student.fatherName);
  const stuMother = normText(student.motherName);
  const stuPhone = normDigits(student.normalizedPhone);
  const stuBirthNo = normText(student.birthCertificateNo);
  const stuReceipt = normText(student.admissionFeeReceiptNo);
  const stuClass = normText(student.className);
  const stuYear = String(student.admissionYear || student.session || '').trim();

  let best: { adm: AdmissionRecord; score: number } | null = null;

  for (const adm of admissions) {
    let score = 0;

    if (stuReceipt && adm.admissionFeeReceiptNo && normText(adm.admissionFeeReceiptNo) === stuReceipt) {
      score += 120;
    }
    if (stuBirthNo && adm.birthCertificateNo && normText(adm.birthCertificateNo) === stuBirthNo) {
      score += 110;
    }

    const admName = normText(adm.applicantName);
    const admPhone = normDigits(adm.normalizedPhone);
    const nameMatches = Boolean(stuName && admName && stuName === admName);
    const phoneMatches = Boolean(
      stuPhone &&
        admPhone &&
        (stuPhone === admPhone ||
          (stuPhone.length >= 10 && admPhone.length >= 10 && stuPhone.slice(-10) === admPhone.slice(-10)))
    );

    if (nameMatches && phoneMatches) {
      score += 80;
    } else if (nameMatches && stuFather && normText(adm.fatherName) === stuFather) {
      score += 65;
    } else if (nameMatches && stuMother && normText(adm.motherName) === stuMother) {
      score += 55;
    }

    if (score === 0) continue;

    if (stuFather && normText(adm.fatherName) === stuFather) score += 15;
    if (stuMother && normText(adm.motherName) === stuMother) score += 15;
    if (stuClass && normText(adm.appliedClass) === stuClass) score += 12;
    if (stuYear && adm.admissionYear && String(adm.admissionYear).includes(stuYear)) score += 10;
    if (adm.status === 'approved') score += 20;

    if (!best || score > best.score) {
      best = { adm, score };
    }
  }

  return best && best.score >= 55 ? best.adm : null;
}

/**
 * Builds a complete A4 Admission Form PDF payload for a Student Profile,
 * combining the original AdmissionRecord (when present) with enrolled StudentRecord fields.
 */
export function studentRecordToAdmissionPdfInput(
  student: import('../types').StudentRecord,
  linkedAdmission?: AdmissionRecord | null
): AdmissionFormPdfInput {
  if (linkedAdmission) {
    const base = admissionRecordToPdfInput(linkedAdmission);
    return {
      ...base,
      status: 'approved',
      studentPhotoUrl: base.studentPhotoUrl || student.avatarUrl || undefined,
      applicantName: base.applicantName || student.fullName,
      applicantNameBn: base.applicantNameBn || student.fullNameBn,
      fatherName: base.fatherName || student.fatherName,
      fatherNameBn: base.fatherNameBn || student.fatherNameBn,
      motherName: base.motherName || student.motherName,
      motherNameBn: base.motherNameBn || student.motherNameBn,
      birthCertificateNo: base.birthCertificateNo || student.birthCertificateNo,
      fatherNidNo: base.fatherNidNo || student.fatherNidNo,
      motherNidNo: base.motherNidNo || student.motherNidNo,
      dateOfBirth: base.dateOfBirth || student.dateOfBirth,
      gender: base.gender || student.gender,
      appliedClass: base.appliedClass || student.className,
      admissionYear: base.admissionYear || student.admissionYear || student.session,
      phoneCode: base.phoneCode || student.phoneCode,
      phoneNumber: base.phoneNumber || student.phoneNumber,
      normalizedPhone: base.normalizedPhone || student.normalizedPhone,
      guardianType: base.guardianType || student.guardianType,
      guardianName: base.guardianName || student.guardianName,
      guardianRelation: base.guardianRelation || student.guardianRelation,
      guardianPhoneCode: base.guardianPhoneCode || student.guardianPhoneCode,
      guardianPhoneNumber: base.guardianPhoneNumber || student.guardianPhoneNumber,
      guardianNormalizedPhone: base.guardianNormalizedPhone || student.guardianNormalizedPhone,
      previousSchool: base.previousSchool || student.previousSchool,
      previousClass: base.previousClass || student.previousClass,
      previousRoll: base.previousRoll || student.previousRoll,
      presentAddress: base.presentAddress || student.presentAddress,
      permanentAddress: base.permanentAddress || student.permanentAddress,
      sameAsPresentAddress: base.sameAsPresentAddress ?? student.sameAsPresentAddress,
      address: base.address || student.address,
      admissionFeeAmount: base.admissionFeeAmount ?? student.admissionFeeAmount,
      admissionFeeDiscount: base.admissionFeeDiscount ?? student.admissionFeeDiscount,
      admissionFeePaidAmount: base.admissionFeePaidAmount ?? student.admissionFeePaidAmount,
      admissionFeeStatus: base.admissionFeeStatus || student.admissionFeeStatus,
      admissionFeePaymentMethod: base.admissionFeePaymentMethod || student.admissionFeePaymentMethod,
    };
  }

  const createdIso =
    typeof student.createdAt === 'string'
      ? student.createdAt
      : student.createdAt && typeof student.createdAt === 'object' && 'toDate' in student.createdAt
        ? (student.createdAt as { toDate: () => Date }).toDate().toISOString()
        : undefined;

  return {
    id: student.id,
    applicantName: student.fullName,
    applicantNameBn: student.fullNameBn,
    fatherName: student.fatherName,
    fatherNameBn: student.fatherNameBn,
    motherName: student.motherName,
    motherNameBn: student.motherNameBn,
    birthCertificateNo: student.birthCertificateNo,
    fatherNidNo: student.fatherNidNo,
    motherNidNo: student.motherNidNo,
    studentPhotoUrl: student.avatarUrl || undefined,
    dateOfBirth: student.dateOfBirth,
    gender: student.gender,
    appliedClass: student.className,
    admissionYear: student.admissionYear || student.session,
    phoneCode: student.phoneCode,
    phoneNumber: student.phoneNumber,
    normalizedPhone: student.normalizedPhone,
    guardianType: student.guardianType,
    guardianName: student.guardianName,
    guardianRelation: student.guardianRelation,
    guardianPhoneCode: student.guardianPhoneCode,
    guardianPhoneNumber: student.guardianPhoneNumber,
    guardianNormalizedPhone: student.guardianNormalizedPhone,
    previousSchool: student.previousSchool,
    previousClass: student.previousClass,
    previousRoll: student.previousRoll,
    address: student.address,
    presentAddress: student.presentAddress,
    permanentAddress: student.permanentAddress,
    sameAsPresentAddress: student.sameAsPresentAddress,
    status: 'approved',
    admissionFeeAmount: student.admissionFeeAmount,
    admissionFeeDiscount: student.admissionFeeDiscount,
    admissionFeePaidAmount: student.admissionFeePaidAmount,
    admissionFeeStatus: student.admissionFeeStatus,
    admissionFeePaymentMethod: student.admissionFeePaymentMethod,
    createdAt: createdIso,
  };
}

function safeVal(val?: string | number | null, fallback = '—'): string {
  if (val === undefined || val === null) return fallback;
  const s = String(val).trim();
  return s.length > 0 ? s : fallback;
}

function formatGenderBilingual(gender?: string): string {
  const g = (gender || '').trim().toLowerCase();
  if (g === 'male') return 'Male (ছেলে)';
  if (g === 'female') return 'Female (মেয়ে)';
  return safeVal(gender);
}

function formatFeeStatusBilingual(status?: AdmissionFeeStatus): string {
  if (status === 'paid') return 'PAID (পরিশোধিত)';
  if (status === 'partial') return 'PARTIAL (আংশিক পরিশোধিত)';
  return 'UNPAID (অপরিশোধিত)';
}

function formatGuardianTypeLabel(
  guardianType?: GuardianType,
  guardianRelation?: string
): string {
  if (guardianType === 'father') return 'Father (পিতা)';
  if (guardianType === 'mother') return 'Mother (মাতা)';
  if (guardianType === 'other') {
    return guardianRelation ? `Other — ${guardianRelation}` : 'Other Guardian (অন্যান্য অভিভাবক)';
  }
  if (guardianRelation) return guardianRelation;
  return 'Father / Parents (পিতা-মাতা)';
}

export function buildAdmissionPdfFilename(studentName?: string): string {
  const safeSlug = String(studentName || 'Student')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `Admission_Form_${safeSlug || 'Student'}.pdf`;
}

function formatFullPhone(code?: string, num?: string, normalized?: string): string {
  const cleanCode = (code || '+880').trim();
  const cleanNum = (num || '').trim();
  const matched =
    COUNTRY_CODES.find((c) => c.code === cleanCode) ||
    (normalized
      ? [...COUNTRY_CODES]
          .sort((a, b) => b.code.length - a.code.length)
          .find((c) => normalized.startsWith(c.code))
      : undefined);

  if (cleanNum) {
    const stripped = cleanNum.replace(/^\+?/, '');
    const prefix = matched ? matched.label : cleanCode;
    return `${prefix} ${stripped}`;
  }
  if (normalized && normalized.trim()) {
    const norm = normalized.trim();
    if (matched && norm.startsWith(matched.code)) {
      const rest = norm.slice(matched.code.length).trim();
      return `${matched.label} ${rest}`;
    }
    return norm;
  }
  return '—';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawSectionHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  numberLabel: string,
  titleEn: string,
  titleBn: string
): number {
  const h = 34;
  ctx.fillStyle = 'rgba(232, 240, 254, 0.72)';
  drawRoundedRect(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.fillStyle = '#0B3B8C';
  drawRoundedRect(ctx, x, y, 6, h, 3);
  ctx.fill();

  ctx.fillStyle = '#0B3B8C';
  ctx.font = '700 16px "DM Sans", "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${numberLabel}. ${titleEn}  |  ${titleBn}`, x + 16, y + h / 2);
  return y + h + 8;
}

interface GridCell {
  label: string;
  value: string;
  colSpan?: 1 | 2;
  valueColor?: string;
  boldValue?: boolean;
}

function drawFieldGrid(
  ctx: CanvasRenderingContext2D,
  x: number,
  startY: number,
  totalW: number,
  rows: GridCell[][]
): number {
  const rowH = 44;
  const colW = totalW / 2;
  let y = startY;

  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.25;

  for (const row of rows) {
    let colOffset = 0;
    for (const cell of row) {
      const span = cell.colSpan === 2 ? 2 : 1;
      const cw = colW * span;
      const cx = x + colOffset * colW;

      ctx.strokeRect(cx, y, cw, rowH);

      // Label
      ctx.fillStyle = '#000000';
      ctx.font = '700 12px "DM Sans", "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(cell.label, cx + 10, y + 5, cw - 18);

      // Value
      ctx.fillStyle = cell.valueColor || '#000000';
      ctx.font = `${cell.boldValue ? '800' : '700'} 15px "DM Sans", "Noto Sans Bengali", sans-serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(cell.value, cx + 10, y + rowH - 6, cw - 18);

      colOffset += span;
    }
    y += rowH;
  }

  return y + 12;
}

/**
 * Renders a crisp A4 Portrait (1240 x 1754 px, 150 DPI) official Admission Form
 * with full Bangla & English typography support.
 */
export async function renderAdmissionFormA4(
  data: AdmissionFormPdfInput,
  settings: SchoolSettings
): Promise<RenderedAdmissionFormA4> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if fonts readiness throws
    }
  }

  const width = 1240;
  const height = 1754;
  const dpiScale = 2; // Crisp 300 DPI (2480 x 3508 px)
  const canvas = document.createElement('canvas');
  canvas.width = width * dpiScale;
  canvas.height = height * dpiScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas for A4 Admission Form.');
  }
  ctx.scale(dpiScale, dpiScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const schoolNameEn = settings.schoolName || 'Council Collegiate School and College';
  const schoolNameBn = settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল অ্যান্ড কলেজ';
  const schoolAddress = normalizeOfficialSchoolAddress(settings.address);
  const schoolCode = settings.schoolCode || '491957';
  const rawEmis = String(settings.emisCode || '').trim();
  const emisCode = !rawEmis || rawEmis === '00702040143' ? '0070240143' : rawEmis;
  const establishedYear = settings.establishedYear || '2024';
  const headteacherName = sanitizeHeadteacherName(settings.headteacherName);

  const [logoImg, studentPhotoImg, htSignImg] = await Promise.all([
    loadCanvasImage(resolveSchoolLogoUrl(settings.schoolLogoUrl), FALLBACK_SCHOOL_LOGO_SVG_DATA_URL),
    loadCanvasImage(data.studentPhotoUrl),
    loadCanvasImage(settings.headteacherSignature),
  ]);

  // White paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Decorative double border
  const margin = 44;
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 3;
  ctx.strokeRect(margin, margin, width - margin * 2, height - margin * 2);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(margin + 7, margin + 7, width - (margin + 7) * 2, height - (margin + 7) * 2);

  // Centered official school logo watermark (7% subtle opacity so form text stays crisp)
  if (logoImg) {
    ctx.save();
    ctx.globalAlpha = 0.07;
    const wmSize = 440;
    ctx.drawImage(logoImg, (width - wmSize) / 2, height * 0.54 - wmSize / 2, wmSize, wmSize);
    ctx.restore();
  }

  const contentX = margin + 28;
  const contentW = width - (margin + 28) * 2;
  let y = margin + 28;

  // === TOP HEADER: Logo (Left) + School Info (Center) + Passport Photo Box (Right) ===
  const logoSize = 114;
  const photoW = 138;
  const photoH = 166;
  const photoX = contentX + contentW - photoW;

  // Left crest
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(contentX + logoSize / 2, y + logoSize / 2 + 10, logoSize / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(logoImg, contentX, y + 10, logoSize, logoSize);
    ctx.restore();
  } else {
    ctx.fillStyle = '#0B3B8C';
    ctx.beginPath();
    ctx.arc(contentX + logoSize / 2, y + logoSize / 2 + 10, logoSize / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 32px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CCS', contentX + logoSize / 2, y + logoSize / 2 + 10);
  }

  // Right Passport Photo Box
  drawPassportPhotoBox(ctx, photoX, y, photoW, photoH, studentPhotoImg, {
    label: 'STUDENT PHOTO',
    sublabel: 'পাসপোর্ট সাইজ ছবি',
  });

  // Center School Header Text
  const centerX = contentX + logoSize + (contentW - logoSize - photoW) / 2;
  const centerMaxW = contentW - logoSize - photoW - 28;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  ctx.fillStyle = '#0B3B8C';
  ctx.font = '800 28px "DM Sans", sans-serif';
  ctx.fillText(schoolNameEn.toUpperCase(), centerX, y + 6, centerMaxW);

  ctx.fillStyle = '#000000';
  ctx.font = '700 22px "Noto Sans Bengali", "DM Sans", sans-serif';
  ctx.fillText(schoolNameBn, centerX, y + 42, centerMaxW);

  ctx.fillStyle = '#000000';
  ctx.font = '700 13.5px "DM Sans", "Noto Sans Bengali", sans-serif';
  ctx.fillText(
    `${schoolAddress}  |  ESTD-${establishedYear}`,
    centerX,
    y + 76,
    centerMaxW
  );

  const codeParts: string[] = [];
  if (schoolCode) codeParts.push(`School Code: ${schoolCode}`);
  if (emisCode) codeParts.push(`EMIS Code: ${emisCode}`);
  if (codeParts.length > 0) {
    ctx.fillStyle = '#0B3B8C';
    ctx.font = '700 13px "DM Sans", sans-serif';
    ctx.fillText(codeParts.join('  •  '), centerX, y + 99, centerMaxW);
  }

  // Form Title Ribbon inside header bottom
  const ribbonW = Math.min(480, centerMaxW);
  const ribbonX = centerX - ribbonW / 2;
  const ribbonY = y + 126;
  ctx.fillStyle = '#0B3B8C';
  drawRoundedRect(ctx, ribbonX, ribbonY, ribbonW, 38, 8);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 18px "DM Sans", "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STUDENT ADMISSION FORM  •  শিক্ষার্থী ভর্তি ফরম', centerX, ribbonY + 19);

  y += photoH + 14;

  // Application Meta Bar
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.25;
  drawRoundedRect(ctx, contentX, y, contentW, 34, 6);
  ctx.fill();
  ctx.stroke();

  const sessionText = safeVal(data.admissionYear || settings.academicSession, '2026');
  const appIdText = data.id ? data.id.toUpperCase() : 'DRAFT / PREVIEW';
  const appDateText = data.createdAt
    ? formatDateDMY(data.createdAt.slice(0, 10))
    : formatDateDMY(getTodayISO());

  ctx.fillStyle = '#000000';
  ctx.font = '700 13.5px "DM Sans", "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Form / Ref ID: ${appIdText}`, contentX + 14, y + 17);
  ctx.textAlign = 'center';
  ctx.fillText(
    `Class: ${safeVal(data.appliedClass)}   |   Education Year / Session: ${sessionText}`,
    contentX + contentW / 2,
    y + 17
  );
  ctx.textAlign = 'right';
  ctx.fillText(`Date: ${appDateText}`, contentX + contentW - 14, y + 17);

  y += 46;

  // === SECTION 1: STUDENT INFORMATION ===
  y = drawSectionHeader(ctx, contentX, y, contentW, '1', 'Student Information', 'শিক্ষার্থীর তথ্য');
  y = drawFieldGrid(ctx, contentX, y, contentW, [
    [
      { label: "Student's Full Name (Bangla) / শিক্ষার্থীর পূর্ণ নাম (বাংলায়)", value: safeVal(data.applicantNameBn), boldValue: true },
      { label: "Student's Full Name (English) / শিক্ষার্থীর পূর্ণ নাম (ইংরেজিতে)", value: safeVal(data.applicantName), boldValue: true },
    ],
    [
      { label: 'Date of Birth / জন্ম তারিখ', value: data.dateOfBirth ? formatDateDMY(data.dateOfBirth) : '—' },
      { label: 'Gender / লিঙ্গ', value: formatGenderBilingual(data.gender) },
    ],
    [
      { label: 'Applying Class / ভর্তির শ্রেণি', value: safeVal(data.appliedClass), boldValue: true, valueColor: '#0B3B8C' },
      { label: 'Education Year / Session (শিক্ষাবর্ষ / সেশন)', value: sessionText, boldValue: true, valueColor: '#0B3B8C' },
    ],
    [
      { label: 'Birth Certificate Number / জন্ম নিবন্ধন নম্বর', value: safeVal(data.birthCertificateNo), colSpan: 2 },
    ],
  ]);

  // === SECTION 2: PARENTS INFORMATION ===
  y = drawSectionHeader(ctx, contentX, y, contentW, '2', 'Parents Information', 'পিতা-মাতার তথ্য');
  y = drawFieldGrid(ctx, contentX, y, contentW, [
    [
      { label: "Father's Name (Bangla) / পিতার নাম (বাংলায়)", value: safeVal(data.fatherNameBn) },
      { label: "Father's Name (English) / পিতার নাম (ইংরেজিতে)", value: safeVal(data.fatherName) },
    ],
    [
      { label: "Father's NID Number / পিতার এনআইডি নম্বর", value: safeVal(data.fatherNidNo) },
      {
        label: "Parents' Mobile Number / পিতা-মাতার মোবাইল নম্বর",
        value: formatFullPhone(data.phoneCode, data.phoneNumber, data.normalizedPhone),
        boldValue: true,
        valueColor: '#0B3B8C',
      },
    ],
    [
      { label: "Mother's Name (Bangla) / মাতার নাম (বাংলায়)", value: safeVal(data.motherNameBn) },
      { label: "Mother's Name (English) / মাতার নাম (ইংরেজিতে)", value: safeVal(data.motherName) },
    ],
    [
      { label: "Mother's NID Number / মাতার এনআইডি নম্বর", value: safeVal(data.motherNidNo), colSpan: 2 },
    ],
  ]);

  // === SECTION 3: ADDRESS INFORMATION (SIDE-BY-SIDE) ===
  y = drawSectionHeader(ctx, contentX, y, contentW, '3', 'Address Information', 'ঠিকানার বিবরণ');
  const presentFormatted =
    formatStructuredAddress(data.presentAddress) || safeVal(data.address);
  const permanentFormatted = data.sameAsPresentAddress
    ? presentFormatted
    : formatStructuredAddress(data.permanentAddress) || '—';

  const addrBoxH = 88;
  const addrHalfW = (contentW - 14) / 2;

  const drawAddrCard = (bx: number, title: string, addrText: string, addrObj?: StructuredAddress) => {
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.25;
    drawRoundedRect(ctx, bx, y, addrHalfW, addrBoxH, 6);
    ctx.stroke();

    ctx.fillStyle = 'rgba(241, 245, 249, 0.7)';
    ctx.fillRect(bx + 1, y + 1, addrHalfW - 2, 24);
    ctx.fillStyle = '#0B3B8C';
    ctx.font = '800 12.5px "DM Sans", "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, bx + 10, y + 13);

    const line1Parts: string[] = [];
    if (addrObj?.village) line1Parts.push(`Village/Area: ${addrObj.village}`);
    if (addrObj?.postOffice) line1Parts.push(`P.O: ${addrObj.postOffice}`);
    const line2Parts: string[] = [];
    if (addrObj?.upazila) line2Parts.push(`Upazila: ${addrObj.upazila}`);
    if (addrObj?.district) line2Parts.push(`District: ${addrObj.district}`);
    if (addrObj?.division) line2Parts.push(`Division: ${addrObj.division}`);

    ctx.fillStyle = '#000000';
    ctx.font = '700 13.5px "DM Sans", "Noto Sans Bengali", sans-serif';
    ctx.textBaseline = 'top';
    if (line1Parts.length > 0 || line2Parts.length > 0) {
      const l1 = line1Parts.join(', ') || '—';
      const l2 = line2Parts.join(', ');
      ctx.fillText(l1, bx + 10, y + 32, addrHalfW - 20);
      if (l2) ctx.fillText(l2, bx + 10, y + 56, addrHalfW - 20);
    } else {
      const lines = wrapCanvasText(ctx, addrText, addrHalfW - 20);
      lines.slice(0, 2).forEach((ln, idx) => {
        ctx.fillText(ln, bx + 10, y + 32 + idx * 22, addrHalfW - 20);
      });
    }
  };

  drawAddrCard(contentX, 'Present Address / বর্তমান ঠিকানা', presentFormatted, data.presentAddress);
  drawAddrCard(
    contentX + addrHalfW + 14,
    data.sameAsPresentAddress
      ? 'Permanent Address / স্থায়ী ঠিকানা (Same as Present)'
      : 'Permanent Address / স্থায়ী ঠিকানা',
    permanentFormatted,
    data.sameAsPresentAddress ? data.presentAddress : data.permanentAddress
  );
  y += addrBoxH + 12;

  // === SECTION 4: GUARDIAN INFORMATION ===
  y = drawSectionHeader(ctx, contentX, y, contentW, '4', 'Guardian Information', 'অভিভাবকের তথ্য');
  const isOtherGuardian =
    data.guardianType === 'other' ||
    Boolean((data.guardianPhoneNumber || data.guardianNormalizedPhone || '').trim());

  if (isOtherGuardian) {
    y = drawFieldGrid(ctx, contentX, y, contentW, [
      [
        {
          label: 'Other Guardian Name / অভিভাবকের নাম',
          value: safeVal(data.guardianName),
          boldValue: true,
        },
        {
          label: 'Guardian Mobile Number / অভিভাবকের মোবাইল নম্বর',
          value: formatFullPhone(
            data.guardianPhoneCode,
            data.guardianPhoneNumber,
            data.guardianNormalizedPhone
          ),
          boldValue: true,
          valueColor: '#0B3B8C',
        },
      ],
    ]);
  } else {
    y = drawFieldGrid(ctx, contentX, y, contentW, [
      [
        {
          label: 'Guardian / অভিভাবক',
          value: safeVal(data.fatherName || data.guardianName, 'Parents (পিতা-মাতা)'),
        },
        {
          label: 'Relation / সম্পর্ক',
          value: formatGuardianTypeLabel(data.guardianType, data.guardianRelation),
        },
      ],
    ]);
  }

  // === SECTION 5: PREVIOUS SCHOOL (CONDITIONAL FOR CLASS != PLAY) ===
  const isPlayClass = (data.appliedClass || '').trim().toLowerCase() === 'play';
  if (!isPlayClass) {
    y = drawSectionHeader(
      ctx,
      contentX,
      y,
      contentW,
      '5',
      'Previous School Information',
      'পূর্ববর্তী বিদ্যালয়ের তথ্য'
    );
    y = drawFieldGrid(ctx, contentX, y, contentW, [
      [
        {
          label: 'Previous School Name / পূর্ববর্তী বিদ্যালয়ের নাম',
          value: safeVal(data.previousSchool),
          colSpan: 2,
          boldValue: true,
        },
      ],
    ]);
  }

  // === SECTION 6 (or 5 if Play): ADMISSION FEE DETAILS (ONLY WHEN APPROVED & COLLECTED) ===
  const hasCollectedFee =
    data.status === 'approved' &&
    ((data.admissionFeePaidAmount ?? 0) > 0 ||
      data.admissionFeeStatus === 'paid' ||
      data.admissionFeeStatus === 'partial');

  if (hasCollectedFee) {
    const feeSecNum = isPlayClass ? '5' : '6';
    y = drawSectionHeader(ctx, contentX, y, contentW, feeSecNum, 'Admission Fee Details', 'ভর্তি ফি সংক্রান্ত তথ্য');
    const grossFee = Math.max(0, Math.round(Number(data.admissionFeeAmount || 0)));
    const discountAmt = Math.max(0, Math.min(grossFee, Math.round(Number(data.admissionFeeDiscount || 0))));
    const netFee = Math.max(0, grossFee - discountAmt);
    const feeStatus: AdmissionFeeStatus = data.admissionFeeStatus || 'unpaid';
    const feePaid =
      feeStatus === 'paid'
        ? netFee
        : feeStatus === 'partial'
          ? Math.max(0, Math.min(netFee || 1000000, Math.round(Number(data.admissionFeePaidAmount || 0))))
          : 0;
    const feeDue = Math.max(0, netFee - feePaid);
    const statusColor =
      feeStatus === 'paid' ? '#047857' : feeStatus === 'partial' ? '#B45309' : '#BE123C';
    const methodSuffix = data.admissionFeePaymentMethod ? ` (${data.admissionFeePaymentMethod})` : '';

    y = drawFieldGrid(ctx, contentX, y, contentW, [
      [
        {
          label:
            discountAmt > 0
              ? `Net Admission Fee (Gross ৳${grossFee} - Disc ৳${discountAmt})`
              : 'Admission Fee Amount / নির্ধারিত ভর্তি ফি',
          value: netFee > 0 ? `BDT ${netFee.toLocaleString('en-US')} /=` : 'Waived (BDT 0 /=)',
          boldValue: true,
        },
        {
          label: 'Payment Status & Method / পরিশোধের অবস্থা',
          value: `${formatFeeStatusBilingual(feeStatus)}${methodSuffix}`,
          boldValue: true,
          valueColor: statusColor,
        },
      ],
      [
        {
          label: 'Paid Amount / জমাকৃত টাকা',
          value: `BDT ${feePaid.toLocaleString('en-US')} /=`,
          valueColor: '#047857',
        },
        {
          label: 'Due Balance / বকেয়া টাকা',
          value: `BDT ${feeDue.toLocaleString('en-US')} /=`,
          valueColor: feeDue > 0 ? '#BE123C' : '#047857',
        },
      ],
    ]);
  }

  // === DECLARATION BOX ===
  const declY = Math.min(y + 4, height - 270);
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.25;
  drawRoundedRect(ctx, contentX, declY, contentW, 66, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#000000';
  ctx.font = '700 12.5px "DM Sans", "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(
    'Declaration: I hereby declare that all information provided above is true and accurate. I agree to abide by all rules and regulations of the institution.',
    contentX + 12,
    declY + 12,
    contentW - 24
  );
  ctx.fillText(
    'অঙ্গীকারনামা: আমি এই মর্মে অঙ্গীকার করছি যে, উপরে প্রদত্ত সকল তথ্য সত্য ও সঠিক। প্রতিষ্ঠানের সকল নিয়ম-কানুন মেনে চলতে বাধ্য থাকব।',
    contentX + 12,
    declY + 36,
    contentW - 24
  );

  // === SIGNATURE FOOTER ===
  const sigLineY = height - margin - 74;
  const sigW = 280;
  const sigPositions = [
    {
      x: contentX + 10,
      en: "Guardian's Signature & Date",
      bn: 'অভিভাবকের স্বাক্ষর ও তারিখ',
      img: null as HTMLImageElement | null,
      sub: '',
    },
    {
      x: contentX + (contentW - sigW) / 2,
      en: 'Admission Officer / Office',
      bn: 'ভর্তি কর্মকর্তা / অফিস',
      img: null as HTMLImageElement | null,
      sub: '',
    },
    {
      x: contentX + contentW - sigW - 10,
      en: 'Headteacher / Principal',
      bn: 'প্রধান শিক্ষক / অধ্যক্ষ',
      img: htSignImg,
      sub: headteacherName,
    },
  ];

  for (const sig of sigPositions) {
    if (sig.img) {
      const maxSw = 170;
      const maxSh = 52;
      const ratio = Math.min(maxSw / sig.img.width, maxSh / sig.img.height, 1);
      const dw = sig.img.width * ratio;
      const dh = sig.img.height * ratio;
      ctx.drawImage(sig.img, sig.x + (sigW - dw) / 2, sigLineY - dh - 6, dw, dh);
    }

    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sig.x, sigLineY);
    ctx.lineTo(sig.x + sigW, sigLineY);
    ctx.stroke();

    ctx.fillStyle = '#000000';
    ctx.font = '800 13px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(sig.en, sig.x + sigW / 2, sigLineY + 7);

    ctx.fillStyle = '#000000';
    ctx.font = '700 12px "Noto Sans Bengali", "DM Sans", sans-serif';
    ctx.fillText(sig.bn, sig.x + sigW / 2, sigLineY + 25);

    if (sig.sub) {
      ctx.fillStyle = '#0B3B8C';
      ctx.font = '800 12px "DM Sans", sans-serif';
      ctx.fillText(sig.sub, sig.x + sigW / 2, sigLineY + 42, sigW);
    }
  }

  // Footer generated timestamp
  ctx.fillStyle = '#000000';
  ctx.font = '600 11.5px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(
    `${schoolNameEn} — Official A4 Admission Form  •  Generated on ${appDateText}`,
    width / 2,
    height - margin - 8
  );

  const pngDataUrl = canvas.toDataURL('image/png');
  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.98);
  return { pngDataUrl, jpegDataUrl, width: canvas.width, height: canvas.height };
}

/**
 * Wraps a JPEG data URL into a valid single-page A4 Portrait (595.28 x 841.89 pt)
 * standards-compliant PDF 1.4 Blob with zero external libraries.
 */
export function createA4PdfBlobFromJpegDataUrl(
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
  const pageW = 595.28;
  const pageH = 841.89;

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

  // Obj 1: Catalog
  offsets.push(offset);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets.push(offset);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // Obj 3: Page (A4 Portrait)
  offsets.push(offset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // Obj 4: JPEG Image XObject
  offsets.push(offset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
  );
  pushBytes(imgBytes);
  pushStr('\nendstream\nendobj\n');

  // Obj 5: Content stream placing image full-bleed on A4 page
  const contentStream = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(offset);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  // Cross-reference table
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

export function downloadAdmissionFormPdf(
  rendered: RenderedAdmissionFormA4,
  filename: string,
  externalPrintUrl?: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const safeName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  const sourceImage = rendered.pngDataUrl || rendered.jpegDataUrl;
  if (!sourceImage) {
    return Promise.reject(new Error('Rendered admission form image is empty.'));
  }
  return downloadPDF(
    { imageDataUrl: sourceImage, orientation: 'portrait', marginMm: 0 },
    safeName,
    {
      dialogTitle: 'Open or Save Admission Form PDF',
      externalPrintUrl,
    }
  );
}
