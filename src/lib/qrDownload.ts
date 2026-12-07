import QRCode from 'qrcode';
import type { SchoolSettings, StaffMember, StudentRecord, UserProfile } from '../types';
import { type AppLang, fmtDigits, localizeClassName, localizeRole } from './i18n';
import { downloadUniversalDataUrl, shareUniversalFile } from './universalDownload';

export interface QrDownloadEntity {
  qrValue: string;
  entityType: 'student' | 'staff';
  idLabel: string;
  nameEn: string;
  nameBn?: string;
  subtitleEn: string;
  subtitleBn: string;
  filePrefix: string;
}

export function buildStudentQrPayload(student: StudentRecord): string {
  if (student.qrCodeValue && student.qrCodeValue.trim()) {
    return student.qrCodeValue.trim();
  }
  return `CCS|STUDENT|${student.id}|${student.fullName}|${student.className}|${student.rollNumber}`;
}

export function buildStaffQrPayload(member: StaffMember): string {
  if (member.qrCodeValue && member.qrCodeValue.trim()) {
    return member.qrCodeValue.trim();
  }
  return `CCS|STAFF|${member.id}|${member.fullName}|${member.designation || member.roleType}`;
}

export function buildStudentQrDownloadEntity(student: StudentRecord): QrDownloadEntity {
  const qrValue = buildStudentQrPayload(student);
  return {
    qrValue,
    entityType: 'student',
    idLabel: `Roll ${student.rollNumber} · ID ${student.id.slice(0, 12)}`,
    nameEn: student.fullName,
    nameBn: student.fullNameBn,
    subtitleEn: `Class ${student.className}${student.section ? ` (${student.section})` : ''} · Roll ${student.rollNumber}`,
    subtitleBn: `শ্রেণি: ${localizeClassName(student.className, 'bn')}${student.section ? ` (${student.section})` : ''} · রোল: ${fmtDigits(student.rollNumber, 'bn')}`,
    filePrefix: `CCS_QR_Student_${student.className}_Roll${student.rollNumber}_${student.fullName}`,
  };
}

export function buildStaffQrDownloadEntity(member: StaffMember): QrDownloadEntity {
  const qrValue = buildStaffQrPayload(member);
  return {
    qrValue,
    entityType: 'staff',
    idLabel: `ID ${member.id.slice(0, 12)}`,
    nameEn: member.fullName,
    nameBn: member.fullNameBn,
    subtitleEn: member.designation || localizeRole(member.roleType, 'en'),
    subtitleBn: member.designation || localizeRole(member.roleType, 'bn'),
    filePrefix: `CCS_QR_Staff_${member.fullName}`,
  };
}

export function buildUserProfileQrEntity(
  profile: UserProfile,
  linkedStudent: StudentRecord | null,
  linkedStaff: StaffMember | null
): QrDownloadEntity {
  if (linkedStudent) {
    return buildStudentQrDownloadEntity(linkedStudent);
  }
  if (linkedStaff) {
    return buildStaffQrDownloadEntity(linkedStaff);
  }
  const isStudent = profile.role === 'student';
  const qrValue = isStudent
    ? `CCS|STUDENT|${profile.uid}|${profile.fullName}|${profile.studentClass || 'One'}|${profile.studentRoll || '1'}`
    : `CCS|STAFF|${profile.uid}|${profile.fullName}|${profile.designation || profile.role}`;
  return {
    qrValue,
    entityType: isStudent ? 'student' : 'staff',
    idLabel: `ID ${profile.uid.slice(0, 12)}`,
    nameEn: profile.fullName,
    nameBn: profile.fullNameBn,
    subtitleEn: isStudent
      ? `Class ${profile.studentClass || '—'} · Roll ${profile.studentRoll || '—'}`
      : profile.designation || localizeRole(profile.role, 'en'),
    subtitleBn: isStudent
      ? `শ্রেণি: ${localizeClassName(profile.studentClass, 'bn')} · রোল: ${fmtDigits(profile.studentRoll || '—', 'bn')}`
      : profile.designation || localizeRole(profile.role, 'bn'),
    filePrefix: `CCS_QR_${isStudent ? 'Student' : 'Staff'}_${profile.fullName}`,
  };
}

function sanitizeFilename(raw: string): string {
  return raw
    .replace(/[^\w\u0980-\u09FF-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
}

/**
 * Renders a high-resolution, print-ready PNG QR code card and returns a pure Base64 `data:image/png;base64,...` URI.
 */
export async function renderEntityQrPngDataUrl(
  entity: QrDownloadEntity,
  settings: SchoolSettings,
  lang: AppLang
): Promise<{ dataUrl: string; filename: string }> {
  const width = 900;
  const height = 1140;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  // White card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer border
  ctx.strokeStyle = '#0B3B8C';
  ctx.lineWidth = 8;
  ctx.strokeRect(16, 16, width - 32, height - 32);

  // Top Header Band
  ctx.fillStyle = '#0B3B8C';
  ctx.fillRect(20, 20, width - 40, 150);

  // Header School Title (strictly localized)
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  const schoolTitle =
    lang === 'bn'
      ? settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'
      : settings.schoolName || 'Council Collegiate School and College';
  ctx.font = 'bold 34px "Noto Sans Bengali", "Segoe UI", Arial, sans-serif';
  ctx.fillText(schoolTitle, width / 2, 86, width - 90);

  ctx.fillStyle = '#DCE8FF';
  ctx.font = '600 22px "Noto Sans Bengali", "Segoe UI", Arial, sans-serif';
  const badgeText =
    lang === 'bn'
      ? entity.entityType === 'student'
        ? 'অফিসিয়াল শিক্ষার্থী উপস্থিতি QR কোড'
        : 'অফিসিয়াল শিক্ষক ও কর্মচারী উপস্থিতি QR কোড'
      : entity.entityType === 'student'
        ? 'OFFICIAL STUDENT ATTENDANCE QR CODE'
        : 'OFFICIAL TEACHER & STAFF ATTENDANCE QR CODE';
  ctx.fillText(badgeText, width / 2, 134, width - 90);

  // Render crisp high-ECC QR Code onto temporary canvas
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, entity.qrValue, {
    width: 600,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#050505',
      light: '#FFFFFF',
    },
  });

  // Soft frame around QR
  const qrX = (width - 600) / 2;
  const qrY = 205;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#E4E6EB';
  ctx.lineWidth = 4;
  ctx.fillRect(qrX - 18, qrY - 18, 636, 636);
  ctx.strokeRect(qrX - 18, qrY - 18, 636, 636);
  ctx.drawImage(qrCanvas, qrX, qrY, 600, 600);

  // Person Name (Bangla priority in bn mode, English priority in en mode)
  const primaryName =
    lang === 'bn' ? entity.nameBn || entity.nameEn : entity.nameEn || entity.nameBn || '';
  const secondaryName =
    lang === 'bn'
      ? entity.nameBn && entity.nameEn && entity.nameBn !== entity.nameEn
        ? entity.nameEn
        : ''
      : entity.nameBn && entity.nameBn !== entity.nameEn
        ? entity.nameBn
        : '';

  ctx.fillStyle = '#050505';
  ctx.font = 'bold 38px "Noto Sans Bengali", "Segoe UI", Arial, sans-serif';
  ctx.fillText(primaryName, width / 2, 902, width - 100);

  let nextY = 948;
  if (secondaryName) {
    ctx.fillStyle = '#4B5563';
    ctx.font = '600 24px "Noto Sans Bengali", "Segoe UI", Arial, sans-serif';
    ctx.fillText(secondaryName, width / 2, nextY, width - 100);
    nextY += 42;
  }

  // Class/Roll or Designation
  ctx.fillStyle = '#0B3B8C';
  ctx.font = 'bold 28px "Noto Sans Bengali", "Segoe UI", Arial, sans-serif';
  const subtitle = lang === 'bn' ? entity.subtitleBn : entity.subtitleEn;
  ctx.fillText(subtitle, width / 2, nextY, width - 100);

  // Footer Code Reference
  ctx.fillStyle = '#65676B';
  ctx.font = '600 20px monospace';
  const codeLine = `${lang === 'bn' ? 'কোড' : 'CODE'}: ${entity.qrValue.slice(0, 48)}`;
  ctx.fillText(codeLine, width / 2, height - 54, width - 100);

  const dataUrl = canvas.toDataURL('image/png', 1.0);
  return {
    dataUrl,
    filename: `${sanitizeFilename(entity.filePrefix)}.png`,
  };
}

/**
 * Generates a high-resolution, print-ready PNG QR code card and triggers a pure Base64 download.
 */
export async function downloadEntityQrPng(
  entity: QrDownloadEntity,
  settings: SchoolSettings,
  lang: AppLang
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const { dataUrl, filename } = await renderEntityQrPngDataUrl(entity, settings, lang);
  return downloadUniversalDataUrl(dataUrl, filename, 'image/png');
}

/**
 * Shares or saves the QR code PNG via Web Share API with automatic Base64 download fallback.
 */
export async function shareEntityQrPng(
  entity: QrDownloadEntity,
  settings: SchoolSettings,
  lang: AppLang
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const { dataUrl, filename } = await renderEntityQrPngDataUrl(entity, settings, lang);
  return shareUniversalFile({ dataUrl, filename, mimeType: 'image/png' });
}
