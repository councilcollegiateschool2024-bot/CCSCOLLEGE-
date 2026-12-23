import type { Timestamp } from 'firebase/firestore';
import {
  CALENDAR_MONTHS,
  CLASS_LIST,
  COUNTRY_CODES,
  DEFAULT_GRADE_SCALE,
  EXAM_FEE_OPTIONS,
  GRADUATED_CLASS_LABEL,
  OFFICIAL_EXAMINATIONS,
  OFFICIAL_SUBJECTS,
  createDefaultMarkSystem,
  type ClassFeeStructure,
  type ClassSubjectMarkRule,
  type ExamFeeKey,
  type ExamResultRecord,
  type ExamSubjectMarkOverride,
  type FeeReceiptRecord,
  type FeeStructureByYear,
  type GradeBandRule,
  type MarkSystemConfig,
  type OfficialSubjectDef,
  type SchoolSettings,
  type StaffMember,
  type StudentRecord,
  type SubjectMark,
  type TabulationSubjectColumn,
  type UserProfile,
  type UserRole,
} from '../types';
import {
  isSamePhone,
  matchesPhoneSearchQuery,
  normalizeBdPhone,
  normalizePhone as normalizeLocalPhone,
  toAsciiPhoneDigits,
  toE164Phone,
} from './phone';

import {
  areDistinctPeopleWithSameId,
  generateUniqueAccountId,
} from './accountId';

export { matchesPhoneSearchQuery, normalizeBdPhone, normalizeLocalPhone };

const BASE_URL = (import.meta.env.BASE_URL || '/').endsWith('/')
  ? import.meta.env.BASE_URL || '/'
  : `${import.meta.env.BASE_URL}/`;
const DEFAULT_CREST_REL = 'assets/aistudio/logho_052557c5.png';

export const SCHOOL_LOGO_URL = `${BASE_URL}${DEFAULT_CREST_REL}`;
export const LEGACY_DEFAULT_SCHOOL_LOGO_URLS = [
  '/logo.png',
  './logo.png',
  'logo.png',
  '/src/assets/images/ccs_official_crest_estd_2024_1796200280453.jpg',
  'src/assets/images/ccs_official_crest_estd_2024_1796200280453.jpg',
  '/src/assets/images/ccs_official_crest_2024_1795963897214.jpg',
  'src/assets/images/ccs_official_crest_2024_1795963897214.jpg',
  '/src/assets/images/ccs_school_logo_1795961114523.jpg',
  'src/assets/images/ccs_school_logo_1795961114523.jpg',
];
export const SCHOOL_LOGO_CACHE_KEY = 'ccs_official_school_logo_v6';
export const SCHOOL_ID = 'ccs_main';
export const BOOTSTRAPPED_HEADTEACHER_EMAIL = 'councilcollegiateschool2024@gmail.com';

export function resolveSchoolLogoUrl(_raw?: string | null): string {
  // Permanent official school logo for Council Collegiate School & College
  return SCHOOL_LOGO_URL;
}

export function getCachedSchoolLogo(): string {
  return SCHOOL_LOGO_URL;
}

export function setCachedSchoolLogo(_url: string): void {
  try {
    window.localStorage.setItem(SCHOOL_LOGO_CACHE_KEY, SCHOOL_LOGO_URL);
  } catch {
    // Ignore storage quota errors
  }
}

export function optimizeLogoImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file'));
      img.onload = () => {
        const size = 400;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, size, size);
        // Center-fit image cleanly inside square frame without cropping emblem rim
        const scale = Math.min(size / img.width, size / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (size - drawW) / 2;
        const dy = (size - drawH) / 2;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, dx, dy, drawW, drawH);

        // Try crisp WebP/PNG/JPEG within 320KB Firestore-safe ceiling
        let dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.length > 320000) {
          dataUrl = canvas.toDataURL('image/webp', 0.92);
        }
        if (dataUrl.length > 320000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        }
        if (dataUrl.length > 345000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const PROFILE_PHOTO_TARGET_PX = 300;
export const PROFILE_PHOTO_MAX_BYTES = 60 * 1024; // 60 KB strict limit so localStorage & IndexedDB stay fast
export const PROFILE_PHOTO_HELPER_NOTE_EN = 'Auto-compressed: 300×300 px JPEG, under 60 KB';
export const PROFILE_PHOTO_HELPER_NOTE_BN = 'স্বয়ংক্রিয় কম্প্রেশন: ৩০০×৩০০ পিক্সেল JPEG, ৬০ KB-এর নিচে';

export function getBase64DataUrlByteSize(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1).trim();
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function isImageFileCandidate(file: File): boolean {
  if (!file) return false;
  const mime = String(file.type || '').toLowerCase().trim();
  if (mime.startsWith('image/')) {
    return true;
  }
  const name = String(file.name || '').trim();
  if (name && /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(name)) {
    return true;
  }
  // Android WebView / MediaStore gallery pickers sometimes return empty or octet-stream MIME for camera/gallery photos
  if (!mime || mime === 'application/octet-stream') {
    return file.size > 0;
  }
  return false;
}

/**
 * Returns true ONLY for durable photo URLs (Base64 data:image/... or http/https/relative paths).
 * Explicitly rejects empty strings, temporary blob: URLs, and invalid placeholders.
 */
export function isValidPermanentPhotoUrl(val?: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('blob:') || lower.startsWith('filesystem:') || lower === 'null' || lower === 'undefined') {
    return false;
  }
  return (
    lower.startsWith('data:image/') ||
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    trimmed.startsWith('/')
  );
}

/**
 * Sanitizes any candidate avatar/photo string so temporary blob: URLs are NEVER saved into
 * React state, localStorage, IndexedDB, Firestore, or Google Drive backups.
 */
export function sanitizePermanentPhotoUrl(val?: unknown): string {
  if (!isValidPermanentPhotoUrl(val)) return '';
  return String(val).trim();
}

/**
 * Picks the first valid permanent photo URL across prioritized candidates.
 * Used during sync/merge so an empty or blob: remote field NEVER wipes a valid local photo.
 */
export function resolvePreferredPhotoUrl(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    const clean = sanitizePermanentPhotoUrl(candidate);
    if (clean) return clean;
  }
  return '';
}

/**
 * Strict ID-only avatar resolver (NEVER falls back to phone number, guardianPhone, roll, or name).
 * Reads `photoDataUrl` first, then `avatarUrl`, then optional media map strictly keyed by `avatar_${id}` / `id`.
 */
export function getAvatarUrl(
  record?: {
    id?: string | null;
    uid?: string | null;
    photoDataUrl?: string | null;
    avatarUrl?: string | null;
  } | null,
  mediaMap?: Record<string, { avatarUrl?: string; photoDataUrl?: string } | string | undefined> | null
): string {
  if (!record) return '';
  const direct = resolvePreferredPhotoUrl(record.photoDataUrl, record.avatarUrl);
  if (direct) return direct;
  if (!mediaMap) return '';
  const ids = [String(record.id || '').trim(), String(record.uid || '').trim()].filter(
    (id) => Boolean(id) && !/^\+?\d{9,16}$/.test(id.replace(/[\s()-]/g, ''))
  );
  for (const id of ids) {
    const prefixed = id.startsWith('avatar_') ? id : `avatar_${id}`;
    const entry = mediaMap[prefixed] ?? mediaMap[id];
    if (typeof entry === 'string') {
      const clean = sanitizePermanentPhotoUrl(entry);
      if (clean) return clean;
    } else if (entry && typeof entry === 'object') {
      const clean = resolvePreferredPhotoUrl(entry.photoDataUrl, entry.avatarUrl);
      if (clean) return clean;
    }
  }
  return '';
}

export function optimizeProfilePhotoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file || file.size <= 0) {
      reject(
        new Error(
          'Photo rejected: Selected file is empty or unreadable. Please choose a valid image from your gallery or camera.'
        )
      );
      return;
    }

    if (!isImageFileCandidate(file)) {
      reject(
        new Error(
          'Photo rejected: Unsupported file format. Please choose an image file (JPG, PNG, WEBP, or camera photo).'
        )
      );
      return;
    }

    // Guard against huge corrupted/non-photo blobs (>25 MB) that can crash Android WebView decoders
    if (file.size > 25 * 1024 * 1024) {
      reject(
        new Error(
          'Photo rejected: File size is too large to process (over 25 MB). Please choose a smaller image.'
        )
      );
      return;
    }

    const compressDrawable = (
      source: CanvasImageSource,
      naturalW: number,
      naturalH: number,
      cleanup?: () => void
    ): string => {
      const renderSquareJpeg = (maxDim: number, quality: number): string => {
        if (!naturalW || !naturalH || naturalW < 8 || naturalH < 8) {
          throw new Error(
            'Photo rejected: Image has invalid dimensions or could not be decoded. Please choose another photo.'
          );
        }
        // Center-crop to square and scale cleanly to 300x300 px (or smaller fallback if still > 60 KB)
        const cropSize = Math.min(naturalW, naturalH);
        const sx = Math.max(0, Math.floor((naturalW - cropSize) / 2));
        const sy = Math.max(0, Math.floor((naturalH - cropSize) / 2));
        const targetDim = Math.max(64, Math.min(maxDim, cropSize));

        const canvas = document.createElement('canvas');
        canvas.width = targetDim;
        canvas.height = targetDim;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Photo rejected: Device canvas is unavailable to process this image.');
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetDim, targetDim);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          source,
          sx,
          sy,
          cropSize,
          cropSize,
          0,
          0,
          targetDim,
          targetDim
        );
        const encoded = canvas.toDataURL('image/jpeg', quality);
        // Release temporary canvas memory immediately on mobile WebView
        canvas.width = 0;
        canvas.height = 0;
        return encoded;
      };

      try {
        // Compress to 300x300 JPEG starting at quality 0.72, stepping down until strictly under 60 KB
        const attempts: Array<{ dim: number; quality: number }> = [
          { dim: PROFILE_PHOTO_TARGET_PX, quality: 0.72 },
          { dim: PROFILE_PHOTO_TARGET_PX, quality: 0.64 },
          { dim: PROFILE_PHOTO_TARGET_PX, quality: 0.56 },
          { dim: PROFILE_PHOTO_TARGET_PX, quality: 0.48 },
          { dim: PROFILE_PHOTO_TARGET_PX, quality: 0.4 },
          { dim: PROFILE_PHOTO_TARGET_PX, quality: 0.32 },
          { dim: PROFILE_PHOTO_TARGET_PX, quality: 0.25 },
          { dim: 240, quality: 0.45 },
          { dim: 200, quality: 0.4 },
        ];

        let bestDataUrl = '';
        let bestBytes = Number.POSITIVE_INFINITY;

        for (const attempt of attempts) {
          const candidate = renderSquareJpeg(attempt.dim, attempt.quality);
          if (!candidate.startsWith('data:image/jpeg;base64,')) continue;
          const bytes = getBase64DataUrlByteSize(candidate);
          if (bytes < bestBytes) {
            bestBytes = bytes;
            bestDataUrl = candidate;
          }
          if (bytes <= PROFILE_PHOTO_MAX_BYTES) {
            break;
          }
        }

        if (!bestDataUrl || !bestDataUrl.startsWith('data:image/jpeg;base64,')) {
          throw new Error(
            'Photo rejected: Image file is corrupted or unreadable. Please choose another photo.'
          );
        }

        if (bestBytes > PROFILE_PHOTO_MAX_BYTES) {
          throw new Error(
            'Photo rejected: Could not compress image under 60 KB. Please choose a smaller photo.'
          );
        }

        cleanup?.();
        return bestDataUrl;
      } catch (err) {
        cleanup?.();
        throw err instanceof Error
          ? err
          : new Error('Photo rejected: Unable to process image. Please choose a valid photo.');
      }
    };

    const loadViaFileReader = () => {
      const reader = new FileReader();
      reader.onerror = () =>
        reject(
          new Error(
            'Photo rejected: Unable to read the selected image file. Please try another photo.'
          )
        );
      reader.onload = () => {
        const resultStr = String(reader.result || '');
        if (!resultStr) {
          reject(
            new Error(
              'Photo rejected: Selected image file is empty or corrupted. Please choose another photo.'
            )
          );
          return;
        }
        const img = new Image();
        img.onerror = () =>
          reject(
            new Error(
              'Photo rejected: Unsupported or unreadable image file. Please choose a JPG, PNG, or WEBP photo.'
            )
          );
        img.onload = () => {
          try {
            const compressed = compressDrawable(
              img,
              img.naturalWidth || img.width,
              img.naturalHeight || img.height
            );
            resolve(compressed);
          } catch (err) {
            reject(err);
          }
        };
        img.src = resultStr;
      };
      reader.readAsDataURL(file);
    };

    const loadViaObjectUrl = () => {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        let objectUrl = '';
        try {
          objectUrl = URL.createObjectURL(file);
          const img = new Image();
          img.onload = () => {
            try {
              const compressed = compressDrawable(
                img,
                img.naturalWidth || img.width,
                img.naturalHeight || img.height,
                () => {
                  URL.revokeObjectURL(objectUrl);
                }
              );
              resolve(compressed);
            } catch {
              loadViaFileReader();
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            loadViaFileReader();
          };
          img.src = objectUrl;
          return;
        } catch {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        }
      }
      loadViaFileReader();
    };

    // Prefer createImageBitmap first (handles EXIF rotation on Android cameras), falling back safely on WebView decode errors
    if (typeof createImageBitmap === 'function') {
      createImageBitmap(file)
        .then((bitmap) => {
          try {
            const compressed = compressDrawable(bitmap, bitmap.width, bitmap.height, () => {
              try {
                bitmap.close();
              } catch {
                // ignore
              }
            });
            resolve(compressed);
          } catch {
            loadViaObjectUrl();
          }
        })
        .catch(() => {
          loadViaObjectUrl();
        });
      return;
    }

    loadViaObjectUrl();
  });
}

/**
 * Loads an image File safely across Web & Capacitor Android WebView
 * (uses ObjectURL first to prevent memory spikes on large mobile gallery photos, with FileReader fallback).
 */
function loadImageElementFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const loadViaFileReader = () => {
      const reader = new FileReader();
      reader.onerror = () =>
        reject(new Error('Failed to read the selected image file. Please try another image.'));
      reader.onload = () => {
        const resultStr = String(reader.result || '');
        if (!resultStr) {
          reject(new Error('Selected image file was empty.'));
          return;
        }
        const img = new Image();
        img.onerror = () =>
          reject(new Error('Unsupported or corrupted image file. Please select a JPG or PNG image.'));
        img.onload = () => resolve(img);
        img.src = resultStr;
      };
      reader.readAsDataURL(file);
    };

    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      let objectUrl = '';
      try {
        objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          loadViaFileReader();
        };
        img.src = objectUrl;
        return;
      } catch {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
    }

    loadViaFileReader();
  });
}

/**
 * Processes an uploaded Signature image into a crisp aspect-preserving PNG
 * bounded to max 400x150px (preserving transparency or white background cleanly)
 * so signatures persist permanently and render cleanly on MarkSheets, Certificates & Admission Forms.
 */
export async function optimizeSignatureImageFile(file: File): Promise<string> {
  if (!isImageFileCandidate(file)) {
    throw new Error('Please choose a valid signature image (PNG, JPG, or WEBP).');
  }
  const img = await loadImageElementFromFile(file);
  const naturalW = img.naturalWidth || img.width || 400;
  const naturalH = img.naturalHeight || img.height || 150;

  const renderPng = (maxW: number, maxH: number): string => {
    const scale = Math.min(1, maxW / naturalW, maxH / naturalH);
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/png');
  };

  let dataUrl = renderPng(400, 150);
  if (dataUrl.length > 165000) {
    dataUrl = renderPng(340, 128);
  }
  if (dataUrl.length > 165000) {
    dataUrl = renderPng(280, 105);
  }
  return dataUrl;
}

/**
 * Compresses uploaded NID / Academic Certificate / Document images to max 1000px width
 * at JPEG 0.75 quality so they upload reliably on Web & Capacitor Android and persist permanently.
 */
export async function optimizeDocumentImageFile(file: File): Promise<string> {
  if (!isImageFileCandidate(file)) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WEBP).');
  }
  const img = await loadImageElementFromFile(file);
  const naturalW = img.naturalWidth || img.width || 1000;
  const naturalH = img.naturalHeight || img.height || 1000;

  const renderJpeg = (maxWidth: number, quality: number): string => {
    const scale = Math.min(1, maxWidth / naturalW, 1400 / naturalH);
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', quality);
  };

  let dataUrl = renderJpeg(1000, 0.75);
  if (dataUrl.length > 480000) {
    dataUrl = renderJpeg(860, 0.7);
  }
  return dataUrl;
}

export function formatDisplayMobile(normalizedPhone?: string, phoneNumber?: string): string {
  const source = (normalizedPhone || '').trim() || (phoneNumber || '').trim();
  if (!source) return '';
  const bd = normalizeBdPhone(source);
  if (bd.startsWith('01') && bd.length === 11) {
    return bd;
  }
  const norm = (normalizedPhone || '').trim();
  if (norm.startsWith('+880') && norm.length >= 13) {
    return `0${norm.slice(4)}`;
  }
  if (norm) return norm;
  const local = (phoneNumber || '').trim();
  return local.startsWith('0') || local.startsWith('+') ? local : `0${local}`;
}

export function sortPersonnelHeadteacherFirst<
  T extends { roleType?: string; role?: string; fullName?: string }
>(list: T[]): T[] {
  const rank = (item: T): number => {
    const r = (item.roleType || item.role || '').toLowerCase();
    if (r === 'headteacher') return 0;
    if (r === 'assistant_headteacher') return 1;
    if (r === 'teacher') return 2;
    if (r === 'admin') return 3;
    if (r === 'accountant') return 4;
    return 5;
  };
  return [...list].sort((a, b) => {
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return (a.fullName || '').localeCompare(b.fullName || '');
  });
}

export function sanitizeTelHref(phone: string | undefined | null): string | null {
  if (!phone) return null;
  const cleaned = String(phone).trim().replace(/[^\d+]/g, '');
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 18) return null;
  const normalized = cleaned.startsWith('+') ? `+${digits}` : digits;
  return `tel:${normalized}`;
}

export interface ResolvedClassTeacherInfo {
  staffId: string;
  userId?: string;
  name: string;
  nameBn?: string;
  phone?: string;
  section?: string;
  signatureDataUrl?: string;
}

export function resolveAssignedClassTeacher(
  settings: Pick<SchoolSettings, 'classTeachers'> | undefined,
  className: string | undefined,
  staffList: Array<{
    id: string;
    ownerId?: string;
    fullName: string;
    fullNameBn?: string;
    normalizedPhone?: string;
    phoneNumber?: string;
    signatureDataUrl?: string;
  }> = [],
  usersList: Array<{
    id?: string;
    uid: string;
    role?: string;
    fullName: string;
    fullNameBn?: string;
    normalizedPhone?: string;
    signatureDataUrl?: string;
  }> = []
): ResolvedClassTeacherInfo | null {
  if (!className || !settings?.classTeachers) return null;
  const targetKey = normalizeClassNameKey(className);
  const directAssigned = settings.classTeachers[className];
  const assigned =
    directAssigned ||
    Object.entries(settings.classTeachers).find(
      ([cls]) => normalizeClassNameKey(cls) === targetKey
    )?.[1];
  if (!assigned || (!assigned.staffId && !assigned.name)) return null;

  // 1. Strictly resolve staff record by unique staffId first (NEVER by ownerId!)
  const matchedStaff =
    (assigned.staffId ? staffList.find((m) => m.id === assigned.staffId) : undefined) ||
    (assigned.userId
      ? staffList.find(
          (m) =>
            m.id === assigned.userId ||
            m.id === `stf_usr_${assigned.userId}` ||
            (assigned.userId === 'core_headteacher_sohel' && m.id === 'stf_headteacher_sohel')
        )
      : undefined) ||
    (assigned.phone
      ? staffList.find((m) => m.normalizedPhone && isSamePhone(m.normalizedPhone, assigned.phone))
      : undefined);

  // 2. Resolve linked user strictly by userId or canonical 1:1 ID (never ownerId)
  const matchedStaffId = matchedStaff?.id || assigned.staffId || '';
  const safeStaffSuffix = matchedStaffId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const matchedUser =
    (assigned.userId
      ? usersList.find((u) => u.uid === assigned.userId || u.id === assigned.userId)
      : undefined) ||
    (matchedStaffId === 'stf_headteacher_sohel'
      ? usersList.find((u) => u.uid === 'core_headteacher_sohel')
      : undefined) ||
    (safeStaffSuffix
      ? usersList.find(
          (u) =>
            u.role !== 'student' &&
            (u.uid === `usr_stf_${safeStaffSuffix}` || matchedStaffId === `stf_usr_${u.uid}`)
        )
      : undefined) ||
    (matchedStaff?.normalizedPhone
      ? usersList.find(
          (u) =>
            u.role !== 'student' &&
            u.uid !== 'core_headteacher_sohel' &&
            u.normalizedPhone &&
            isSamePhone(u.normalizedPhone, matchedStaff.normalizedPhone)
        )
      : undefined) ||
    (assigned.phone
      ? usersList.find(
          (u) =>
            u.role !== 'student' &&
            u.uid !== 'core_headteacher_sohel' &&
            u.normalizedPhone &&
            isSamePhone(u.normalizedPhone, assigned.phone)
        )
      : undefined);

  return {
    staffId: matchedStaff?.id || assigned.staffId,
    userId: matchedUser?.uid || assigned.userId,
    name: matchedStaff?.fullName || matchedUser?.fullName || assigned.name,
    nameBn: matchedStaff?.fullNameBn || matchedUser?.fullNameBn || assigned.nameBn,
    phone: matchedStaff?.normalizedPhone || matchedUser?.normalizedPhone || assigned.phone,
    section: assigned.section || '',
    signatureDataUrl: matchedStaff?.signatureDataUrl || matchedUser?.signatureDataUrl || '',
  };
}

export function isUserAssignedClassTeacherForClass(
  settings: Pick<SchoolSettings, 'classTeachers'> | undefined,
  className: string | undefined,
  authUserUid: string | undefined,
  currentProfile: { uid?: string; id?: string; normalizedPhone?: string } | null | undefined,
  staffList: Array<{
    id: string;
    ownerId?: string;
    normalizedPhone?: string;
  }> = []
): boolean {
  if (!className || !settings?.classTeachers) return false;
  const targetKey = normalizeClassNameKey(className);
  const assigned =
    settings.classTeachers[className] ||
    Object.entries(settings.classTeachers).find(
      ([cls]) => normalizeClassNameKey(cls) === targetKey
    )?.[1];
  if (!assigned) return false;

  const myIds = new Set<string>();
  if (authUserUid) myIds.add(authUserUid);
  if (currentProfile?.uid) myIds.add(currentProfile.uid);
  if (currentProfile?.id) myIds.add(currentProfile.id);
  if (authUserUid === 'core_headteacher_sohel') myIds.add('stf_headteacher_sohel');
  if (authUserUid) myIds.add(`stf_usr_${authUserUid}`);

  const myPhone = (currentProfile?.normalizedPhone || '').trim();
  for (const s of staffList) {
    const safeSuffix = String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    const idLinked =
      (authUserUid &&
        (s.id === authUserUid ||
          s.id === `stf_usr_${authUserUid}` ||
          authUserUid === `usr_stf_${safeSuffix}` ||
          (authUserUid === 'core_headteacher_sohel' && s.id === 'stf_headteacher_sohel'))) ||
      (myPhone &&
        s.id !== 'stf_headteacher_sohel' &&
        authUserUid !== 'core_headteacher_sohel' &&
        s.normalizedPhone &&
        isSamePhone(s.normalizedPhone, myPhone));
    if (idLinked) {
      myIds.add(s.id);
    }
  }

  if (assigned.userId && myIds.has(assigned.userId)) return true;
  if (assigned.staffId && myIds.has(assigned.staffId)) return true;
  if (myPhone && assigned.phone && isSamePhone(assigned.phone, myPhone)) return true;
  return false;
}

export function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  const rand = Math.random().toString(36).slice(2, 10);
  return `${cleanPrefix}_${Date.now().toString(36)}_${rand}`;
}

export function normalizePhone(phoneCode: string, phoneNumber: string): string {
  return toE164Phone(phoneNumber, phoneCode);
}

/**
 * Canonical 11-digit local comparison key for mobile numbers so that
 * "01353162972", "1353162972", "8801353162972", "+8801353162972",
 * and "+88001353162972" all resolve to the exact same key ("01353162972").
 */
export function canonicalPhoneKey(rawOrCode: string, phoneNumber?: string): string {
  if (phoneNumber !== undefined) {
    return normalizeLocalPhone(phoneNumber, rawOrCode);
  }
  return normalizeBdPhone(rawOrCode);
}

export function isSamePhoneNumber(a?: string | null, b?: string | null): boolean {
  return isSamePhone(a, b);
}

const SORTED_COUNTRY_CODES = [...COUNTRY_CODES].sort(
  (a, b) => b.code.length - a.code.length
);

/**
 * Smart mobile input parser for typing & pasting:
 * - Converts Bangla digits to ASCII digits
 * - Auto-detects & selects country code from pasted +880..., 00880..., +91..., etc.
 * - Strips spaces, hyphens, parentheses, redundant country code prefixes, and leading trunk zero (017... -> 17...)
 */
export function parseSmartPhoneInput(
  rawValue: string,
  currentCode: string
): { phoneCode: string; phoneNumber: string } {
  const trimmed = toAsciiPhoneDigits(rawValue || '').trim();
  if (!trimmed) {
    return { phoneCode: currentCode, phoneNumber: '' };
  }

  // Keep only a leading '+' (if present) and digits
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) {
    return { phoneCode: currentCode, phoneNumber: hasPlus ? '+' : '' };
  }

  // 1. Explicit '+<countryCode>...' paste or entry
  if (hasPlus) {
    // Handle '+88 017...' or '+8817...' (BD prefix typed as +88 instead of +880)
    if (digits.startsWith('881') && digits.length >= 11 && digits.length <= 12) {
      return { phoneCode: '+880', phoneNumber: digits.slice(2).slice(0, 15) };
    }
    for (const entry of SORTED_COUNTRY_CODES) {
      const codeDigits = entry.code.replace(/\D/g, '');
      if (digits.startsWith(codeDigits) && digits.length > codeDigits.length) {
        const local = digits.slice(codeDigits.length).replace(/^0+/, '');
        return { phoneCode: entry.code, phoneNumber: local.slice(0, 15) };
      }
    }
    return { phoneCode: currentCode, phoneNumber: `+${digits.slice(0, 16)}` };
  }

  // 2. International '00<countryCode>...' paste or entry
  if (digits.startsWith('00') && digits.length > 5) {
    const without00 = digits.slice(2);
    if (without00.startsWith('881') && without00.length >= 11 && without00.length <= 12) {
      return { phoneCode: '+880', phoneNumber: without00.slice(2).slice(0, 15) };
    }
    for (const entry of SORTED_COUNTRY_CODES) {
      const codeDigits = entry.code.replace(/\D/g, '');
      if (without00.startsWith(codeDigits) && without00.length > codeDigits.length) {
        const local = without00.slice(codeDigits.length).replace(/^0+/, '');
        return { phoneCode: entry.code, phoneNumber: local.slice(0, 15) };
      }
    }
  }

  // 3. Selected country code digits pasted directly (e.g. 8801712345678, 88001712345678, or 881712345678)
  const currentCodeDigits = (currentCode || '+880').replace(/\D/g, '') || '880';
  if (
    currentCodeDigits === '880' &&
    digits.startsWith('881') &&
    digits.length >= 11 &&
    digits.length <= 12
  ) {
    return { phoneCode: '+880', phoneNumber: digits.slice(2).slice(0, 15) };
  }
  if (
    digits.startsWith(currentCodeDigits) &&
    digits.length >= currentCodeDigits.length + 8
  ) {
    const local = digits.slice(currentCodeDigits.length).replace(/^0+/, '');
    return { phoneCode: currentCode, phoneNumber: local.slice(0, 15) };
  }

  // 4. Local trunk zero auto-strip once subscriber digits follow (e.g. 017... -> 17...)
  if (digits.startsWith('0') && digits.length >= 2 && digits[1] !== '0') {
    return { phoneCode: currentCode, phoneNumber: digits.replace(/^0+/, '').slice(0, 15) };
  }

  return { phoneCode: currentCode, phoneNumber: digits.slice(0, 15) };
}

export function phoneToRegistryId(normalizedPhone: string): string {
  const digits = canonicalPhoneKey(normalizedPhone) || normalizedPhone.replace(/\D/g, '');
  return `p_${digits}`;
}

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export const BANGLADESH_TIMEZONE = 'Asia/Dhaka';

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function toAsciiDigits(raw: string): string {
  return String(raw || '').replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d);
}

/**
 * Strictly converts 24-hour ("08:30", "14:00", "00:30") OR 12-hour AM/PM
 * ("12:00 PM", "12:30 PM", "12:30 AM", "1:30 PM") strings into canonical 24-hour "HH:mm".
 * Returns null if empty or invalid.
 */
export function normalizeTimeTo24h(raw?: string | null): string | null {
  const cleaned = toAsciiDigits(String(raw || ''))
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  if (!cleaned) return null;

  const amPmMatch = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/);
  if (amPmMatch) {
    const h12 = Number.parseInt(amPmMatch[1], 10);
    const mins = Number.parseInt(amPmMatch[2], 10);
    const period = amPmMatch[3];
    if (h12 < 1 || h12 > 12 || mins < 0 || mins > 59) return null;
    const h24 = period === 'AM' ? (h12 === 12 ? 0 : h12) : h12 === 12 ? 12 : h12 + 12;
    return `${String(h24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  const h24Match = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    const h24 = Number.parseInt(h24Match[1], 10);
    const mins = Number.parseInt(h24Match[2], 10);
    if (h24 < 0 || h24 > 23 || mins < 0 || mins > 59) return null;
    return `${String(h24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  return null;
}

/**
 * Strictly parses a 24h or 12h AM/PM time string into minutes since midnight (0..1439).
 * Returns null if empty or invalid (never silently returns 0 for blank strings).
 */
export function parseTimeToMinutes(hhmm?: string | null): number | null {
  const norm = normalizeTimeTo24h(hhmm);
  if (!norm) return null;
  const [h, m] = norm.split(':').map((n) => Number.parseInt(n, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

export function formatMinutesTo12h(totalMin: number, lang: 'en' | 'bn' = 'en'): string {
  const clamped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const out = `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
  return lang === 'bn' ? toBanglaDigits(out) : out;
}

export function formatTime12h(raw?: string | null, lang: 'en' | 'bn' = 'en'): string {
  const mins = parseTimeToMinutes(raw);
  if (mins === null) return raw ? String(raw) : '—';
  return formatMinutesTo12h(mins, lang);
}

export interface AttendanceScheduleValidationResult {
  valid: boolean;
  errorEn?: string;
  errorBn?: string;
  normalized?: {
    attendanceStartTime: string;
    lateThresholdTime: string;
    attendanceCutoffTime: string;
    standardOutTime: string;
  };
}

export function validateAttendanceScheduleTimes(input: {
  attendanceStartTime?: string;
  lateThresholdTime?: string;
  attendanceCutoffTime?: string;
  standardOutTime?: string;
}): AttendanceScheduleValidationResult {
  const startNorm = normalizeTimeTo24h(input.attendanceStartTime);
  const lateNorm = normalizeTimeTo24h(input.lateThresholdTime);
  const cutoffNorm = normalizeTimeTo24h(input.attendanceCutoffTime);
  const outNorm = normalizeTimeTo24h(input.standardOutTime);

  if (!startNorm || !lateNorm || !cutoffNorm || !outNorm) {
    return {
      valid: false,
      errorEn: 'Please enter valid Start Time, Late Threshold, Cutoff Time, and Out-Time.',
      errorBn: 'অনুগ্রহ করে সঠিক শুরুর সময়, বিলম্বের সীমা, শেষ সময় এবং প্রস্থান সময় দিন।',
    };
  }

  const startMin = parseTimeToMinutes(startNorm)!;
  const lateMin = parseTimeToMinutes(lateNorm)!;
  const cutoffMin = parseTimeToMinutes(cutoffNorm)!;
  const outMin = parseTimeToMinutes(outNorm)!;

  if (cutoffMin < startMin) {
    return {
      valid: false,
      errorEn: 'Cutoff time cannot be earlier than Start Time. Did you mean PM?',
      errorBn: 'হাজিরার শেষ সময় শুরুর সময়ের আগে হতে পারে না। আপনি কি PM (দুপুর/বিকাল) বোঝাতে চেয়েছেন?',
    };
  }
  if (cutoffMin === startMin) {
    return {
      valid: false,
      errorEn: 'Attendance Cutoff Time must be later than Start Time.',
      errorBn: 'হাজিরার শেষ সময় অবশ্যই শুরুর সময়ের পরে হতে হবে।',
    };
  }
  if (lateMin < startMin) {
    return {
      valid: false,
      errorEn: 'Late Threshold cannot be earlier than Start Time. Did you mean PM?',
      errorBn: 'বিলম্বের সীমা শুরুর সময়ের আগে হতে পারে না। আপনি কি PM বোঝাতে চেয়েছেন?',
    };
  }
  if (cutoffMin < lateMin) {
    return {
      valid: false,
      errorEn: 'Attendance Cutoff Time cannot be earlier than Late Threshold.',
      errorBn: 'হাজিরার শেষ সময় বিলম্বের সীমার আগে হতে পারে না।',
    };
  }
  if (outMin <= startMin) {
    return {
      valid: false,
      errorEn: 'Standard Out-Time must be later than Start Time. Did you mean PM?',
      errorBn: 'নির্ধারিত প্রস্থান সময় শুরুর সময়ের পরে হতে হবে। আপনি কি PM বোঝাতে চেয়েছেন?',
    };
  }

  return {
    valid: true,
    normalized: {
      attendanceStartTime: startNorm,
      lateThresholdTime: lateNorm,
      attendanceCutoffTime: cutoffNorm,
      standardOutTime: outNorm,
    },
  };
}

export function evaluateAttendanceCutoffState(
  settings: Pick<
    SchoolSettings,
    'attendanceStartTime' | 'lateThresholdTime' | 'attendanceCutoffTime' | 'attendanceCutoffEnabled'
  >,
  nowHHMM?: string
): {
  cutoffEnabled: boolean;
  isScheduleValid: boolean;
  startMin: number;
  lateMin: number;
  cutoffMin: number;
  nowMin: number;
  isBeforeStart: boolean;
  isPastCutoff: boolean;
  startTimeStr: string;
  lateTimeStr: string;
  cutoffTimeStr: string;
} {
  const cutoffEnabled = settings.attendanceCutoffEnabled !== false;
  const startTimeStr = normalizeTimeTo24h(settings.attendanceStartTime) || '08:00';
  const lateTimeStr = normalizeTimeTo24h(settings.lateThresholdTime) || '08:30';
  const cutoffTimeStr = normalizeTimeTo24h(settings.attendanceCutoffTime) || '10:30';

  const startMin = parseTimeToMinutes(startTimeStr) ?? 8 * 60;
  const lateMin = parseTimeToMinutes(lateTimeStr) ?? 8 * 60 + 30;
  const cutoffMin = parseTimeToMinutes(cutoffTimeStr) ?? 10 * 60 + 30;
  const nowMin = parseTimeToMinutes(nowHHMM || getCurrentHHMM()) ?? 9 * 60;

  const isScheduleValid = cutoffMin > startMin;
  const isBeforeStart = nowMin < startMin;
  const isPastCutoff = cutoffEnabled && isScheduleValid && nowMin >= startMin && nowMin > cutoffMin;

  return {
    cutoffEnabled,
    isScheduleValid,
    startMin,
    lateMin,
    cutoffMin,
    nowMin,
    isBeforeStart,
    isPastCutoff,
    startTimeStr,
    lateTimeStr,
    cutoffTimeStr,
  };
}

export function buildAttendanceDocId(dateISO: string, memberId: string): string {
  const cleanDate = normalizeLocalDateISO(dateISO) || getTodayISO();
  const cleanMember = String(memberId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 110);
  return `${cleanDate}_${cleanMember || 'member'}`.slice(0, 128);
}

export function formatMinutesToDuration(mins: number): string {
  if (!mins || mins <= 0) return '0h 0m';
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return `${h}h ${m}m`;
}

export function formatHoursMinutes(totalMinutes: number, lang: 'en' | 'bn' = 'en'): string {
  const safe = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (lang === 'bn') {
    return `${toBanglaDigits(hrs)} ঘণ্টা ${toBanglaDigits(mins)} মিনিট`;
  }
  const hLabel = hrs === 1 ? 'hr' : 'hrs';
  const mLabel = mins === 1 ? 'min' : 'mins';
  return `${hrs} ${hLabel} ${mins} ${mLabel}`;
}

export function formatDaysHoursMinutes(
  totalMinutes: number,
  minutesPerSchoolDay = 360,
  lang: 'en' | 'bn' = 'en'
): string {
  const safePerDay = Math.max(60, Math.round(minutesPerSchoolDay || 360));
  const safeTotal = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const days = Math.floor(safeTotal / safePerDay);
  const remAfterDays = safeTotal % safePerDay;
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;

  if (lang === 'bn') {
    return `${toBanglaDigits(days)} দিন, ${toBanglaDigits(hours)} ঘণ্টা, ${toBanglaDigits(mins)} মিনিট`;
  }
  const dLabel = days === 1 ? 'Day' : 'Days';
  const hLabel = hours === 1 ? 'Hour' : 'Hours';
  const mLabel = mins === 1 ? 'Minute' : 'Minutes';
  return `${days} ${dLabel}, ${hours} ${hLabel}, ${mins} ${mLabel}`;
}

export function calculateWorkAndOvertime(
  inTime: string,
  outTime: string,
  _standardOutTime?: string,
  _overtimeEnabled?: boolean
): { workMinutes: number; overtimeMinutes: number } {
  const inMin = parseTimeToMinutes(inTime) ?? 0;
  const outMin = parseTimeToMinutes(outTime) ?? 0;
  const workMinutes = Math.max(0, outMin - inMin);
  return { workMinutes, overtimeMinutes: 0 };
}

export function toLocalDateISO(date: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: BANGLADESH_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to device local clock if Intl timezone data is unavailable
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeLocalDateISO(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

export function getTodayISO(): string {
  return toLocalDateISO(new Date());
}

export function getCurrentHHMM(): string {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: BANGLADESH_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const h = parts.find((p) => p.type === 'hour')?.value;
    const m = parts.find((p) => p.type === 'minute')?.value;
    if (h && m) {
      const hh = h === '24' ? '00' : h.padStart(2, '0');
      return `${hh}:${m.padStart(2, '0')}`;
    }
  } catch {
    // Fallback to device local clock
  }
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function getDayOfWeekForISO(dateISO: string): number {
  const clean = normalizeLocalDateISO(dateISO);
  if (!clean) return -1;
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return -1;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isConfiguredSchoolHoliday(dateISO: string, schoolHolidays?: string[]): boolean {
  if (!Array.isArray(schoolHolidays) || schoolHolidays.length === 0) return false;
  const clean = normalizeLocalDateISO(dateISO);
  if (!clean) return false;
  return schoolHolidays.some((h) => normalizeLocalDateISO(h) === clean);
}

export function isSchoolHolidayDate(
  dateISO: string,
  schoolHolidays?: string[]
): { isHoliday: boolean; isFriday: boolean; isConfigured: boolean } {
  const isFriday = getDayOfWeekForISO(dateISO) === 5;
  const isConfigured = isConfiguredSchoolHoliday(dateISO, schoolHolidays);
  return {
    isHoliday: isFriday || isConfigured,
    isFriday,
    isConfigured,
  };
}

export function toEnglishDigits(value: string | number | undefined | null): string {
  const bnDigits = '০১২৩৪৫৬৭৮৯';
  return String(value ?? '').replace(/[০-৯]/g, (ch) => {
    const idx = bnDigits.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
}

/**
 * Safely parses any numeric mark input (number or numeric string, including Bangla digits).
 * Preserves `0` and `"0"` as valid numeric `0`; returns `null` ONLY for empty/null/undefined/NaN/negative.
 */
export function parseSafeMarkNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  const str = toEnglishDigits(String(val)).trim();
  if (!str) return null;
  const parsed = parseFloat(str);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function normalizeSubjectText(name?: string | null): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function buildCanonicalMarkCompositeKey(input: {
  studentId: string;
  session?: string;
  examName: string;
  subject: string;
  subjectCode?: string;
  subjectId?: string;
}): string {
  const cleanStudentId = String(input.studentId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  const year = String(extractEducationYear(input.session || input.examName || '2026') || '2026')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  const normExam = normalizeExamKey(input.examName);
  const tutDate = normExam === 'tutorial' ? extractTutorialExamDate(input.examName) : '';
  const normalizedExamId = String(tutDate ? `${normExam}_${tutDate}` : normExam)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  const normalizedSubjectId = String(
    normalizeSubjectKey(input.subject, input.subjectCode, input.subjectId) || 'subject'
  )
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${cleanStudentId}_${year}_${normalizedExamId}_${normalizedSubjectId}`;
}

const LEGACY_SUBJECT_CODE_ALIASES: Record<string, string> = {
  '151': '155', // General Knowledge
  '152': '139', // Arabic
  '153': '148', // Drawing
};

function findOfficialSubjectByCode(code: string): OfficialSubjectDef | null {
  const cleanCode = toEnglishDigits(code).trim();
  if (!cleanCode) return null;
  const canonicalCode = LEGACY_SUBJECT_CODE_ALIASES[cleanCode] || cleanCode;
  return OFFICIAL_SUBJECTS.find((s) => s.code === canonicalCode) || null;
}

function matchOfficialSubjectExactOrAlias(
  rawName: string,
  codeTrim: string
): OfficialSubjectDef | null {
  if (codeTrim) {
    const byExplicitCode = findOfficialSubjectByCode(codeTrim);
    if (byExplicitCode) return byExplicitCode;
  }
  if (!rawName) return null;

  const clean = rawName.trim();
  const codeOnlyPrefix = clean.match(/^code\s*:\s*(\d{2,4})$/i);
  if (codeOnlyPrefix) {
    const byCode = findOfficialSubjectByCode(codeOnlyPrefix[1]);
    if (byCode) return byCode;
  }

  const codePrefixMatch = clean.match(/^(\d{2,4})\s*[-–—:]\s*(.+)$/);
  if (codePrefixMatch) {
    const byCode = findOfficialSubjectByCode(codePrefixMatch[1]);
    if (byCode) return byCode;
    const nested = matchOfficialSubjectExactOrAlias(codePrefixMatch[2], '');
    if (nested) return nested;
  }

  const lower = normalizeSubjectText(clean);
  const compactAlpha = lower.replace(/[.()\-–—,&/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const compactNoSpace = lower.replace(/[^a-z0-9\u0980-\u09ff]/g, '');

  const exact = OFFICIAL_SUBJECTS.find(
    (s) =>
      s.code === clean ||
      s.name.toLowerCase() === lower ||
      (s.shortName ? s.shortName.toLowerCase() === lower : false)
  );
  if (exact) return exact;

  // 1. Bangladesh and Global Studies (150) — MUST run BEFORE Bangla (101)
  if (
    compactNoSpace === 'bgs' ||
    /\bbgs\b/.test(compactAlpha) ||
    compactAlpha.includes('bangladesh and global') ||
    compactAlpha.includes('bangladesh global') ||
    compactAlpha.includes('bangladesh studies') ||
    compactAlpha.includes('global studies') ||
    compactAlpha.includes('social science') ||
    compactAlpha.includes('social studies') ||
    lower.includes('বাংলাদেশ ও বিশ্ব') ||
    lower.includes('বিশ্বপরিচ') ||
    lower.includes('সমাজ') ||
    lower.includes('বিজিএস')
  ) {
    return findOfficialSubjectByCode('150');
  }

  // 2. Christian Religion and Moral Education (114) — MUST run BEFORE Islam / Moral (111)
  if (
    compactAlpha.includes('christian') ||
    lower.includes('খ্রিস্ট') ||
    lower.includes('খ্রিষ্ট')
  ) {
    return findOfficialSubjectByCode('114');
  }

  // 3. Hindu Religion and Moral Education (112) — MUST run BEFORE Islam / Moral (111)
  if (
    compactAlpha.includes('hindu') ||
    lower.includes('হিন্দু') ||
    lower.includes('সনাতন')
  ) {
    return findOfficialSubjectByCode('112');
  }

  // 4. Islam and Moral Education (111)
  if (
    compactAlpha.includes('islam') ||
    compactAlpha.includes('islamic') ||
    compactAlpha.includes('moral education') ||
    compactAlpha === 'moral' ||
    compactAlpha === 'religion' ||
    lower.includes('ইসলাম') ||
    lower.includes('ধর্ম ও নৈতিক')
  ) {
    return findOfficialSubjectByCode('111');
  }

  // 5. General Knowledge (155) — MUST run BEFORE Science (127)
  if (
    compactNoSpace === 'gk' ||
    /\bgk\b/.test(compactAlpha) ||
    compactAlpha.includes('general knowledge') ||
    compactAlpha === 'general' ||
    lower.includes('সাধারণ জ্ঞান') ||
    lower.includes('সাধারন জ্ঞান')
  ) {
    return findOfficialSubjectByCode('155');
  }

  // 6. Drawing (148) — MUST run BEFORE Math (so 'অঙ্কন' never collides with 'অঙ্ক')
  if (
    compactAlpha.includes('draw') ||
    /\bart(s)?\b/.test(compactAlpha) ||
    compactAlpha.includes('fine art') ||
    lower.includes('অঙ্কন') ||
    lower.includes('অংকন') ||
    lower.includes('আঁকা') ||
    lower.includes('চারু')
  ) {
    return findOfficialSubjectByCode('148');
  }

  // 7. Bangla (101)
  if (
    compactAlpha.includes('bangla') ||
    compactAlpha.includes('bengali') ||
    lower.includes('বাংলা')
  ) {
    return findOfficialSubjectByCode('101');
  }

  // 8. English (107)
  if (
    compactAlpha.includes('english') ||
    compactAlpha === 'eng' ||
    /\beng\b/.test(compactAlpha) ||
    lower.includes('ইংরেজি') ||
    lower.includes('ইংরেজী')
  ) {
    return findOfficialSubjectByCode('107');
  }

  // 9. Mathematics (109)
  if (
    compactAlpha.includes('math') ||
    compactAlpha.includes('arithmetic') ||
    lower.includes('গণিত') ||
    lower.includes('গনিত') ||
    lower === 'অঙ্ক' ||
    lower === 'অংক'
  ) {
    return findOfficialSubjectByCode('109');
  }

  // 10. Science (127)
  if (
    compactAlpha.includes('science') ||
    lower.includes('বিজ্ঞান')
  ) {
    return findOfficialSubjectByCode('127');
  }

  // 11. Arabic (139)
  if (
    compactAlpha.includes('arabic') ||
    compactAlpha === 'arbi' ||
    lower.includes('আরবি') ||
    lower.includes('আরবী')
  ) {
    return findOfficialSubjectByCode('139');
  }

  // 12. Computer (154)
  if (
    compactAlpha.includes('comp') ||
    compactNoSpace === 'ict' ||
    /\bict\b/.test(compactAlpha) ||
    compactAlpha.includes('information and communication') ||
    lower.includes('কম্পিউটার') ||
    lower.includes('আইসিটি') ||
    lower.includes('তথ্য ও যোগাযোগ')
  ) {
    return findOfficialSubjectByCode('154');
  }

  return null;
}

export function resolveOfficialSubject(
  subjectNameOrCode?: string,
  explicitCode?: string
): OfficialSubjectDef {
  const codeTrim = toEnglishDigits(String(explicitCode || '')).trim();
  const rawTrim = String(subjectNameOrCode || '').trim();
  const matched = matchOfficialSubjectExactOrAlias(rawTrim, codeTrim);
  if (matched) return matched;

  // Never fall back to OFFICIAL_SUBJECTS[0].code ('101') for custom/unrecognized subjects —
  // doing so caused custom subjects to collide with Bangla (101) and drop marks.
  const strippedName = rawTrim.replace(/^\d{2,4}\s*[-–—:]\s*/, '').trim();
  return {
    code: codeTrim,
    name: strippedName || rawTrim,
  };
}

export function formatSubjectLabel(subject: string, subjectCode?: string): string {
  const trimmed = String(subject || '').trim();
  if (/^\d{2,4}\s*[-–—]\s*/.test(trimmed)) return trimmed;
  const resolved = resolveOfficialSubject(trimmed, subjectCode);
  const displayCode = String(subjectCode || resolved.code || '').trim();
  const displayName = trimmed
    ? trimmed.replace(/^\d{2,4}\s*[-–—:]\s*/, '').trim() || resolved.name
    : resolved.name;
  return displayCode ? `${displayCode} - ${displayName}` : displayName;
}

export function normalizeMarkSystemConfig(input?: Partial<MarkSystemConfig> | null): MarkSystemConfig {
  const fallback = createDefaultMarkSystem();
  if (!input || typeof input !== 'object') return fallback;

  const rawScale = Array.isArray(input.gradeScale) && input.gradeScale.length >= 2
    ? input.gradeScale
    : fallback.gradeScale;
  const gradeScale: GradeBandRule[] = rawScale
    .map((band) => ({
      grade: String(band?.grade || 'F').trim().slice(0, 6) || 'F',
      minPercent: Math.max(0, Math.min(100, Number(band?.minPercent) || 0)),
      gpa: Math.max(0, Math.min(5, Number(band?.gpa) || 0)),
    }))
    .sort((a, b) => b.minPercent - a.minPercent);

  const classes: Record<string, ClassSubjectMarkRule[]> = {};
  const sourceClasses =
    input.classes && typeof input.classes === 'object' ? input.classes : {};

  for (const cls of CLASS_LIST) {
    const fallbackRules = fallback.classes[cls] || [];
    const savedList = Array.isArray(sourceClasses[cls]) ? sourceClasses[cls] : null;
    if (!savedList || savedList.length === 0) {
      classes[cls] = fallbackRules.map((r) => ({ ...r }));
      continue;
    }
    classes[cls] = OFFICIAL_SUBJECTS.map((official) => {
      const officialKey = normalizeSubjectKey(official.name, official.code);
      const found = savedList.find(
        (item) =>
          item &&
          (normalizeSubjectKey(item.name, item.code) === officialKey ||
            String(item.name || '').trim().toLowerCase() === official.name.toLowerCase() ||
            String(item.code || '').trim() === official.code)
      );
      const def = fallbackRules.find((r) => r.name === official.name) || {
        code: official.code,
        name: official.name,
        enabled: true,
        fullMarks: 100,
        passMarks: 33,
        writtenMarks: 100,
        oralMarks: 0,
        practicalMarks: 0,
        isReligion: official.isReligion,
      };
      if (!found) return { ...def };
      const fullMarks = Math.max(1, Math.min(500, Number(found.fullMarks) || def.fullMarks));
      const passMarks = Math.max(
        0,
        Math.min(fullMarks, found.passMarks !== undefined ? Number(found.passMarks) : def.passMarks)
      );
      const writtenMarks = Math.max(
        0,
        Math.min(fullMarks, found.writtenMarks !== undefined ? Number(found.writtenMarks) : fullMarks)
      );
      const oralMarks = Math.max(
        0,
        Math.min(fullMarks, found.oralMarks !== undefined ? Number(found.oralMarks) : 0)
      );
      const practicalMarks = Math.max(
        0,
        Math.min(fullMarks, found.practicalMarks !== undefined ? Number(found.practicalMarks) : 0)
      );
      return {
        code: String(found.code || official.code).trim().slice(0, 12) || official.code,
        name: official.name,
        enabled: Boolean(found.enabled),
        fullMarks,
        passMarks,
        writtenMarks,
        oralMarks,
        practicalMarks,
        ...(official.isReligion ? { isReligion: true } : {}),
      };
    });
  }

  const examOverrides: Record<string, ExamSubjectMarkOverride> = {};
  if (input.examOverrides && typeof input.examOverrides === 'object') {
    const entries = Object.entries(input.examOverrides).slice(0, 400);
    for (const [rawKey, rawVal] of entries) {
      const cleanKey = String(rawKey || '').trim().slice(0, 180);
      if (!cleanKey || !rawVal || typeof rawVal !== 'object') continue;
      const fullMarks = Math.max(1, Math.min(500, Math.round(Number(rawVal.fullMarks) || 100)));
      const passMarks = Math.max(
        0,
        Math.min(fullMarks, Math.round(Number(rawVal.passMarks ?? Math.round((fullMarks * 33) / 100))))
      );
      const writtenMarks =
        rawVal.writtenMarks !== undefined
          ? Math.max(0, Math.min(fullMarks, Math.round(Number(rawVal.writtenMarks) || 0)))
          : undefined;
      const oralMarks =
        rawVal.oralMarks !== undefined
          ? Math.max(0, Math.min(fullMarks, Math.round(Number(rawVal.oralMarks) || 0)))
          : undefined;
      const practicalMarks =
        rawVal.practicalMarks !== undefined
          ? Math.max(0, Math.min(fullMarks, Math.round(Number(rawVal.practicalMarks) || 0)))
          : undefined;
      examOverrides[cleanKey] = {
        fullMarks,
        passMarks,
        ...(writtenMarks !== undefined ? { writtenMarks } : {}),
        ...(oralMarks !== undefined ? { oralMarks } : {}),
        ...(practicalMarks !== undefined ? { practicalMarks } : {}),
        ...(rawVal.updatedAt ? { updatedAt: String(rawVal.updatedAt) } : {}),
        ...(rawVal.updatedBy ? { updatedBy: String(rawVal.updatedBy) } : {}),
      };
    }
  }

  return {
    version: Number(input.version) || 1,
    ...(input.updatedAt ? { updatedAt: String(input.updatedAt) } : {}),
    ...(input.updatedBy ? { updatedBy: String(input.updatedBy) } : {}),
    gradeScale,
    classes,
    ...(Object.keys(examOverrides).length > 0 ? { examOverrides } : {}),
  };
}

export function extractEducationYear(academicSession?: string): string {
  const normalized = toEnglishDigits(String(academicSession || '')).trim();
  const match = normalized.match(/\b(20\d{2})\b/);
  return match ? match[1] : String(new Date().getFullYear());
}

export function buildExaminationOptions(
  educationYear: string,
  lang: 'en' | 'bn' = 'en'
): Array<{ key: string; value: string; label: string }> {
  const year = extractEducationYear(educationYear);
  const yearDisplay = lang === 'bn' ? toBanglaDigits(year) : year;
  return OFFICIAL_EXAMINATIONS.map((exam) => ({
    key: exam.key,
    value: `${exam.nameEn} ${year}`,
    label: lang === 'bn' ? `${exam.nameBn} ${yearDisplay}` : `${exam.nameEn} ${year}`,
  }));
}

export function buildMainExaminationOptions(
  educationYear: string,
  lang: 'en' | 'bn' = 'en'
): Array<{ key: string; value: string; label: string }> {
  return buildExaminationOptions(educationYear, lang).filter((ex) => ex.key !== 'tutorial');
}

export function formatTutorialExamName(educationYear: string, examDate: string): string {
  const year = extractEducationYear(educationYear);
  const cleanDate = toEnglishDigits(String(examDate || '')).trim();
  return cleanDate ? `Tutorial Examination ${year} (${cleanDate})` : `Tutorial Examination ${year}`;
}

export function isTutorialExamName(examName: string): boolean {
  return String(examName || '').trim().toLowerCase().startsWith('tutorial examination');
}

export function extractTutorialExamDate(examName: string): string {
  const normalized = toEnglishDigits(String(examName || ''));
  const isoMatch = normalized.match(/\((\d{4}-\d{2}-\d{2})\)/);
  if (isoMatch) return isoMatch[1];
  const dmyMatch = normalized.match(/\((\d{1,2})[/-](\d{1,2})[/-](\d{4})\)/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  const bareIso = normalized.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (bareIso) return bareIso[1];
  return '';
}

/**
 * Canonical class key normalizer so "One", " one ", "Class One", "1", or "১ম" all match cleanly.
 */
export function normalizeClassNameKey(raw?: string | null): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^(class|cls|শ্রেণি|শ্রেণী)\s*[-:.]?\s*/i, '')
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const aliases: Record<string, string> = {
    play: 'play',
    'play group': 'play',
    playgroup: 'play',
    প্লে: 'play',
    nursery: 'nursery',
    নার্সারি: 'nursery',
    kg: 'kg',
    'k.g': 'kg',
    'k.g.': 'kg',
    কেজি: 'kg',
    one: 'one',
    '1': 'one',
    '1st': 'one',
    i: 'one',
    '১': 'one',
    '১ম': 'one',
    প্রথম: 'one',
    two: 'two',
    '2': 'two',
    '2nd': 'two',
    ii: 'two',
    '২': 'two',
    '২য়': 'two',
    '২য়': 'two',
    দ্বিতীয়: 'two',
    দ্বিতীয়: 'two',
    three: 'three',
    '3': 'three',
    '3rd': 'three',
    iii: 'three',
    '৩': 'three',
    '৩য়': 'three',
    '৩য়': 'three',
    তৃতীয়: 'three',
    তৃতীয়: 'three',
    four: 'four',
    '4': 'four',
    '4th': 'four',
    iv: 'four',
    '৪': 'four',
    '৪র্থ': 'four',
    চতুর্থ: 'four',
    five: 'five',
    '5': 'five',
    '5th': 'five',
    v: 'five',
    '৫': 'five',
    '৫ম': 'five',
    পঞ্চম: 'five',
  };
  return aliases[cleaned] || cleaned;
}

/**
 * Canonical exam key normalizer so minor casing, spacing, or naming variants
 * ("First Term", "1st Terminal Exam 2026", "First Terminal Examination 2026") always match.
 */
export function normalizeExamKey(examName?: string | null): string {
  const raw = toEnglishDigits(String(examName || ''))
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!raw) return '';
  const spaced = raw.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (
    raw === 'tutorial' ||
    spaced.includes('tutorial') ||
    raw.includes('টিউটোরিয়াল') ||
    raw.includes('টিউটোরিয়াল')
  ) {
    return 'tutorial';
  }
  if (
    raw === 'first_terminal' ||
    /\b(1st|first)\b/.test(spaced) ||
    raw.includes('প্রথম সাময়িক') ||
    raw.includes('প্রথম সাময়িক')
  ) {
    return 'first_terminal';
  }
  if (
    raw === 'second_terminal' ||
    /\b(2nd|second)\b/.test(spaced) ||
    raw.includes('দ্বিতীয় সাময়িক') ||
    raw.includes('দ্বিতীয় সাময়িক')
  ) {
    return 'second_terminal';
  }
  if (
    raw === 'pre_test' ||
    spaced.includes('pre test') ||
    spaced.includes('pretest') ||
    spaced.includes('pre annual') ||
    raw.includes('প্রাক-বার্ষিক') ||
    raw.includes('প্রাক বার্ষিক')
  ) {
    return 'pre_test';
  }
  if (
    raw === 'annual' ||
    spaced.includes('annual') ||
    spaced.includes('final') ||
    raw.includes('বার্ষিক')
  ) {
    return 'annual';
  }
  // Strip trailing 4-digit year and parenthesized dates for generic custom exams
  return raw
    .replace(/\(\d{4}-\d{2}-\d{2}\)/g, '')
    .replace(/\(\d{1,2}[/-]\d{1,2}[/-]\d{4}\)/g, '')
    .replace(/\b20\d{2}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractResultYear(
  record: { session?: string; examName?: string; updatedAt?: unknown; createdAt?: unknown },
  fallbackYear?: string
): string {
  const fromExam = toEnglishDigits(String(record.examName || '')).match(/\b(20\d{2})\b/);
  if (fromExam) return fromExam[1];
  const fromSession = toEnglishDigits(String(record.session || '')).match(/\b(20\d{2})\b/);
  if (fromSession) return fromSession[1];
  return extractEducationYear(fallbackYear);
}

/**
 * Single canonical subject key / ID shared across Mark Entry, MarkSheet, Tabulation-1,
 * Tabulation-2, localStorage, Firestore `/marks`, and server sync.
 * Always resolves aliases (e.g. "BGS", "b.g.s.", "150 - BGS", "Islam", "বাংলা") to the
 * single canonical key `${code}:${officialNameLower}`.
 */
export function normalizeSubjectKey(
  subject?: string | null,
  subjectCode?: string | null,
  explicitSubjectId?: string | null
): string {
  const rawId = String(explicitSubjectId || '').trim();
  if (rawId) {
    const idMatched = matchOfficialSubjectExactOrAlias(rawId, '');
    if (idMatched) return `${idMatched.code}:${idMatched.name.toLowerCase()}`;
  }

  const rawCode = toEnglishDigits(String(subjectCode || '')).trim();
  const rawName = String(subject || '').trim();

  const matched = matchOfficialSubjectExactOrAlias(rawName, rawCode);
  if (matched) {
    return `${matched.code}:${matched.name.toLowerCase()}`;
  }

  if (rawName) {
    const lower = normalizeSubjectText(rawName.replace(/^\d{2,4}\s*[-–—:]\s*/, ''));
    if (lower) return rawCode ? `${rawCode}:${lower}` : lower;
    const fallbackLower = normalizeSubjectText(rawName);
    return rawCode ? `${rawCode}:${fallbackLower}` : fallbackLower;
  }
  if (rawId) return normalizeSubjectText(rawId);
  return rawCode;
}

/**
 * Normalizes any legacy `clearedSubjectKeys` entry (such as `code:150`, `bgs`,
 * `bangladesh and global studies`, or `150:bangladesh and global studies`) into the
 * single canonical `normalizeSubjectKey` format.
 */
export function normalizeClearedSubjectKey(rawKey?: string | null): string {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) return '';
  const codeOnly = trimmed.match(/^code\s*:\s*(\d{2,4})$/i);
  if (codeOnly) {
    return normalizeSubjectKey('', codeOnly[1]);
  }
  return normalizeSubjectKey(trimmed, '');
}

export function matchesExamFilter(
  record: Pick<ExamResultRecord, 'className' | 'examName' | 'session' | 'updatedAt' | 'createdAt'>,
  target: {
    className?: string;
    examKey?: string;
    examName?: string;
    educationYear?: string;
    tutorialDate?: string;
    fallbackYear?: string;
  }
): boolean {
  if (target.className) {
    if (normalizeClassNameKey(record.className) !== normalizeClassNameKey(target.className)) {
      return false;
    }
  }
  const targetYear = target.educationYear ? extractEducationYear(target.educationYear) : '';
  if (targetYear) {
    const recYear = extractResultYear(record, target.fallbackYear || targetYear);
    if (recYear !== targetYear) return false;
  }
  const targetExamKey = target.examKey
    ? normalizeExamKey(target.examKey)
    : target.examName
      ? normalizeExamKey(target.examName)
      : '';
  const recExamKey = normalizeExamKey(record.examName);
  if (targetExamKey && recExamKey !== targetExamKey) {
    return false;
  }
  if (targetExamKey === 'tutorial') {
    const targetDate = String(target.tutorialDate || '').trim() || extractTutorialExamDate(target.examName || '');
    if (targetDate) {
      const recDate = extractTutorialExamDate(record.examName);
      if (recDate !== targetDate) return false;
    }
  }
  return true;
}

export function isSameExamBucket(
  a: Pick<ExamResultRecord, 'className' | 'examName' | 'session'>,
  b: Pick<ExamResultRecord, 'className' | 'examName' | 'session'>,
  fallbackYear?: string
): boolean {
  if (normalizeClassNameKey(a.className) !== normalizeClassNameKey(b.className)) return false;
  const keyA = normalizeExamKey(a.examName);
  const keyB = normalizeExamKey(b.examName);
  if (keyA !== keyB) return false;
  const yearA = extractResultYear(a, fallbackYear);
  const yearB = extractResultYear(b, fallbackYear);
  if (yearA !== yearB) return false;
  if (keyA === 'tutorial') {
    const dateA = extractTutorialExamDate(a.examName);
    const dateB = extractTutorialExamDate(b.examName);
    if (dateA !== dateB) return false;
  }
  return true;
}

function toEpochMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const n = Date.parse(ts);
    return Number.isNaN(n) ? 0 : n;
  }
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function isAttemptedSubjectMark(sub?: SubjectMark | null): boolean {
  if (!sub || typeof sub !== 'object') return false;
  if (sub.absent === true) return false;
  if ((sub as unknown as { isAbsent?: boolean }).isAbsent === true) return false;
  const gradeUpper = String(sub.grade || '').trim().toUpperCase();
  if (
    gradeUpper === 'AB' ||
    gradeUpper === 'ABS' ||
    gradeUpper === 'ABSENT' ||
    gradeUpper === 'N/A' ||
    gradeUpper === '-' ||
    gradeUpper === '—'
  ) {
    return false;
  }
  const raw = (sub as unknown as { obtainedMarks?: unknown }).obtainedMarks;
  if (parseSafeMarkNumber(raw) !== null) return true;
  // Also recognize valid entered component marks (including explicit 0) if obtainedMarks wasn't set
  const w = parseSafeMarkNumber((sub as unknown as { writtenMarks?: unknown }).writtenMarks);
  const o = parseSafeMarkNumber((sub as unknown as { oralMarks?: unknown }).oralMarks);
  const p = parseSafeMarkNumber((sub as unknown as { practicalMarks?: unknown }).practicalMarks);
  return w !== null || o !== null || p !== null;
}

/**
 * Resolves the complete ordered list of English subject columns configured for a
 * given Class (`Play`..`Five`) — applying exam-specific overrides when `examName` is
 * supplied — and merging in any additional subjects present on saved student rows so
 * no class subject is ever omitted from the Tabulation Sheet.
 */
export function getTabulationSubjectColumnsForClass(
  className?: string | null,
  markSystem?: Partial<MarkSystemConfig> | null,
  rows?: Array<{ subjects?: SubjectMark[] }>,
  examName?: string | null
): TabulationSubjectColumn[] {
  const normalizedMs = normalizeMarkSystemConfig(markSystem);
  const classKey = normalizeClassNameKey(className);
  const canonicalClass =
    CLASS_LIST.find((cls) => normalizeClassNameKey(cls) === classKey) ||
    String(className || '').trim();
  const cleanExamName = String(examName || '').trim();

  const colMap = new Map<string, TabulationSubjectColumn>();
  const orderedKeys: string[] = [];

  const configuredRules = canonicalClass ? normalizedMs.classes[canonicalClass] : undefined;
  if (Array.isArray(configuredRules) && configuredRules.length > 0) {
    for (const baseRule of configuredRules) {
      if (!baseRule || !baseRule.enabled) continue;
      const rule = cleanExamName
        ? resolveExamSubjectRule(normalizedMs, cleanExamName, canonicalClass, baseRule.name)
        : baseRule;
      const official = resolveOfficialSubject(rule.name, rule.code);
      const key = normalizeSubjectKey(rule.name || official.name, rule.code || official.code);
      if (!key || colMap.has(key)) continue;
      const fullMarks = Math.max(1, Number(rule.fullMarks) || 100);
      const writtenFull = Math.max(0, Number(rule.writtenMarks) || 0);
      const oralFull = Math.max(0, Number(rule.oralMarks) || 0);
      const practicalFull = Math.max(0, Number(rule.practicalMarks) || 0);
      colMap.set(key, {
        key,
        code: String(rule.code || official.code || '').trim(),
        name: String(rule.name || official.name || '').trim(),
        fullMarks,
        passMarks:
          rule.passMarks !== undefined && Number.isFinite(Number(rule.passMarks))
            ? Number(rule.passMarks)
            : Math.round((fullMarks * 33) / 100),
        writtenFull:
          writtenFull === 0 && oralFull === 0 && practicalFull === 0 ? fullMarks : writtenFull,
        oralFull,
        practicalFull,
        ...(rule.isReligion || official.isReligion ? { isReligion: true } : {}),
      });
      orderedKeys.push(key);
    }
  }

  // Merge in any extra recorded subject or component marks present in student rows
  // (without reordering configured class subjects)
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!Array.isArray(row?.subjects)) continue;
      for (const sub of row.subjects) {
        if (!sub || (!sub.subject && !sub.subjectCode && !sub.subjectId)) continue;
        if (!isAttemptedSubjectMark(sub)) continue;
        const official = resolveOfficialSubject(sub.subjectId || sub.subject, sub.subjectCode);
        const key = normalizeSubjectKey(
          sub.subject || official.name,
          sub.subjectCode || official.code,
          sub.subjectId
        );
        if (!key) continue;
        const subWFull = Math.max(0, Number(sub.writtenFull) || 0);
        const subOFull = Math.max(0, Number(sub.oralFull) || 0);
        const subPFull = Math.max(0, Number(sub.practicalFull) || 0);
        const subWMark = parseSafeMarkNumber(sub.writtenMarks);
        const subOMark = parseSafeMarkNumber(sub.oralMarks);
        const subPMark = parseSafeMarkNumber(sub.practicalMarks);
        const existing = colMap.get(key);
        if (!existing) {
          const fullMarks = Math.max(1, Number(sub.fullMarks) || 100);
          const inferredW = subWFull > 0 ? subWFull : subWMark !== null ? fullMarks : 0;
          const inferredO = subOFull > 0 ? subOFull : subOMark !== null ? fullMarks : 0;
          const inferredP = subPFull > 0 ? subPFull : subPMark !== null ? fullMarks : 0;
          colMap.set(key, {
            key,
            code: String(sub.subjectCode || official.code || '').trim(),
            name: String(official.name || sub.subject || '').trim(),
            fullMarks,
            passMarks: sub.passMarks !== undefined ? Number(sub.passMarks) : undefined,
            writtenFull:
              inferredW === 0 && inferredO === 0 && inferredP === 0 ? fullMarks : inferredW,
            oralFull: inferredO,
            practicalFull: inferredP,
            ...(official.isReligion ? { isReligion: true } : {}),
          });
          orderedKeys.push(key);
        } else {
          if (Number(sub.fullMarks) > 0 && existing.fullMarks !== Number(sub.fullMarks)) {
            // Reflect exam-specific fullMarks override (e.g. Tutorial exam out of 20 or 50)
            existing.fullMarks = Number(sub.fullMarks);
          }
          // Only infer component splits from student rows when the subject has NO configured split at all;
          // never add unconfigured components (e.g. Oral/Practical) onto a configured single-mark subject.
          const existingHasConfiguredSplit =
            (Number(existing.writtenFull) || 0) > 0 ||
            (Number(existing.oralFull) || 0) > 0 ||
            (Number(existing.practicalFull) || 0) > 0;
          if (!existingHasConfiguredSplit) {
            if (subWFull > 0 || subWMark !== null) {
              existing.writtenFull = subWFull > 0 ? subWFull : existing.fullMarks;
            }
            if (subOFull > 0 || subOMark !== null) {
              existing.oralFull = subOFull > 0 ? subOFull : existing.fullMarks;
            }
            if (subPFull > 0 || subPMark !== null) {
              existing.practicalFull = subPFull > 0 ? subPFull : existing.fullMarks;
            }
          }
        }
      }
    }
  }

  return orderedKeys
    .map((k) => colMap.get(k))
    .filter((c): c is TabulationSubjectColumn => Boolean(c));
}

export interface ResolvedMarksheetSubjectRow {
  subjectCode: string;
  subject: string;
  fullMarks: number;
  obtainedMarks: number | null;
  grade: string;
  gpa: number | null;
  isAttempted: boolean;
}

function isReligionMarksheetColumn(col: {
  name?: string;
  code?: string;
  isReligion?: boolean;
}): boolean {
  if (col.isReligion) return true;
  const nameLower = String(col.name || '').trim().toLowerCase();
  const code = String(col.code || '').trim();
  return (
    code === '111' ||
    code === '112' ||
    code === '113' ||
    code === '114' ||
    nameLower.includes('islam') ||
    nameLower.includes('hindu') ||
    nameLower.includes('christian') ||
    nameLower.includes('buddhist') ||
    nameLower.includes('religion') ||
    nameLower.includes('moral education')
  );
}

/**
 * Resolves the complete ordered list of active subjects for a student's MarkSheet
 * so it matches the exact active class subjects and total marks denominator used in
 * Tabulation-1 and Tabulation-2 (never cutting off unentered subjects while combining
 * alternate Religion subjects into a single student slot).
 */
export function resolveActiveMarksheetSubjects(params: {
  className?: string | null;
  examName?: string | null;
  subjects?: SubjectMark[] | null;
  markSystem?: Partial<MarkSystemConfig> | null;
  peerRows?: Array<{ subjects?: SubjectMark[] }>;
}): { rows: ResolvedMarksheetSubjectRow[]; totalFullMarks: number } {
  const studentSubjects = Array.isArray(params.subjects) ? params.subjects : [];
  const attemptedMap = new Map<string, SubjectMark>();
  const attemptedByOfficialName = new Map<string, SubjectMark>();
  let studentReligionSub: SubjectMark | null = null;

  for (const sub of studentSubjects) {
    if (!sub || !isAttemptedSubjectMark(sub)) continue;
    const official = resolveOfficialSubject(sub.subjectId || sub.subject, sub.subjectCode);
    const key = normalizeSubjectKey(
      sub.subject || official.name,
      sub.subjectCode || official.code,
      sub.subjectId
    );
    if (key) attemptedMap.set(key, sub);
    if (official.name) attemptedByOfficialName.set(normalizeSubjectText(official.name), sub);
    if (sub.subject) attemptedByOfficialName.set(normalizeSubjectText(sub.subject), sub);
    if (
      !studentReligionSub &&
      isReligionMarksheetColumn({
        name: official.name || sub.subject,
        code: sub.subjectCode || official.code,
        isReligion: official.isReligion,
      })
    ) {
      studentReligionSub = sub;
    }
  }

  const peerSource =
    Array.isArray(params.peerRows) && params.peerRows.length > 0
      ? params.peerRows
      : [{ subjects: studentSubjects }];

  const baseCols = getTabulationSubjectColumnsForClass(
    params.className,
    params.markSystem,
    peerSource,
    params.examName
  );

  // Combine multiple alternate religion rules (e.g. Islam + Hindu) into a single Religion slot
  const activeGradeScale = params.markSystem?.gradeScale;
  const rows: ResolvedMarksheetSubjectRow[] = [];
  let religionHandled = false;
  const matchedKeys = new Set<string>();

  for (const col of baseCols) {
    if (isReligionMarksheetColumn(col)) {
      if (religionHandled) continue;
      religionHandled = true;
      if (studentReligionSub) {
        const official = resolveOfficialSubject(
          studentReligionSub.subjectId || studentReligionSub.subject || col.name,
          studentReligionSub.subjectCode || col.code
        );
        const relKey = normalizeSubjectKey(
          studentReligionSub.subject || official.name,
          studentReligionSub.subjectCode || official.code,
          studentReligionSub.subjectId
        );
        if (relKey) matchedKeys.add(relKey);
        const relFull = Math.max(
          1,
          parseSafeMarkNumber(studentReligionSub.fullMarks) ??
            parseSafeMarkNumber(col.fullMarks) ??
            100
        );
        const normalizedRel = normalizeSubjectMarkEntry(
          { ...studentReligionSub, fullMarks: relFull },
          activeGradeScale
        );
        rows.push({
          subjectCode: String(studentReligionSub.subjectCode || official.code || col.code || '').trim(),
          subject: official.name || col.name || 'Religion',
          fullMarks: normalizedRel.fullMarks,
          obtainedMarks: normalizedRel.obtainedMarks,
          grade: normalizedRel.grade,
          gpa: normalizedRel.gpa,
          isAttempted: true,
        });
      } else {
        rows.push({
          subjectCode: String(col.code || '111').trim(),
          subject: 'Religion',
          fullMarks: Math.max(1, Number(col.fullMarks || 100)),
          obtainedMarks: null,
          grade: '—',
          gpa: null,
          isAttempted: false,
        });
      }
      continue;
    }

    const officialCol = resolveOfficialSubject(col.name, col.code);
    const colCanonicalKey = normalizeSubjectKey(col.name, col.code, col.key);
    const matched =
      attemptedMap.get(colCanonicalKey) ||
      attemptedMap.get(col.key) ||
      attemptedByOfficialName.get(normalizeSubjectText(officialCol.name)) ||
      attemptedByOfficialName.get(normalizeSubjectText(col.name)) ||
      null;

    if (matched) {
      const mOfficial = resolveOfficialSubject(
        matched.subjectId || matched.subject || officialCol.name,
        matched.subjectCode || officialCol.code
      );
      const mKey = normalizeSubjectKey(
        matched.subject || mOfficial.name,
        matched.subjectCode || mOfficial.code,
        matched.subjectId
      );
      if (mKey) matchedKeys.add(mKey);
      matchedKeys.add(colCanonicalKey);
      matchedKeys.add(col.key);
      const mFull = Math.max(
        1,
        parseSafeMarkNumber(matched.fullMarks) ?? parseSafeMarkNumber(col.fullMarks) ?? 100
      );
      const normalizedMatched = normalizeSubjectMarkEntry(
        { ...matched, fullMarks: mFull },
        activeGradeScale
      );
      rows.push({
        subjectCode: String(matched.subjectCode || mOfficial.code || col.code || '').trim(),
        subject: mOfficial.name || col.name,
        fullMarks: normalizedMatched.fullMarks,
        obtainedMarks: normalizedMatched.obtainedMarks,
        grade: normalizedMatched.grade,
        gpa: normalizedMatched.gpa,
        isAttempted: true,
      });
    } else {
      rows.push({
        subjectCode: String(col.code || officialCol.code || '').trim(),
        subject: officialCol.name || col.name,
        fullMarks: Math.max(1, Number(col.fullMarks || 100)),
        obtainedMarks: null,
        grade: '—',
        gpa: null,
        isAttempted: false,
      });
    }
  }

  // Fallback: if any attempted student subject wasn't matched by configured columns, preserve it
  for (const sub of studentSubjects) {
    if (!sub || !isAttemptedSubjectMark(sub)) continue;
    const official = resolveOfficialSubject(sub.subjectId || sub.subject, sub.subjectCode);
    const key = normalizeSubjectKey(
      sub.subject || official.name,
      sub.subjectCode || official.code,
      sub.subjectId
    );
    if (key && matchedKeys.has(key)) continue;
    if (
      religionHandled &&
      isReligionMarksheetColumn({
        name: official.name || sub.subject,
        code: sub.subjectCode || official.code,
        isReligion: official.isReligion,
      })
    ) {
      continue;
    }
    const normalizedSub = normalizeSubjectMarkEntry(sub, activeGradeScale);
    rows.push({
      subjectCode: String(sub.subjectCode || official.code || '').trim(),
      subject: official.name || sub.subject,
      fullMarks: normalizedSub.fullMarks,
      obtainedMarks: normalizedSub.obtainedMarks,
      grade: normalizedSub.grade,
      gpa: normalizedSub.gpa,
      isAttempted: true,
    });
  }

  const totalFullMarks = rows.reduce((sum, r) => sum + Math.max(0, Number(r.fullMarks) || 0), 0);
  return { rows, totalFullMarks };
}

export function normalizeSubjectMarkEntry(
  sub: SubjectMark,
  gradeScale?: GradeBandRule[]
): SubjectMark {
  const fullMarks = Math.max(1, parseSafeMarkNumber(sub.fullMarks) ?? 100);
  const parsedPass = parseSafeMarkNumber(sub.passMarks);
  const passMarks =
    parsedPass !== null ? Math.min(fullMarks, parsedPass) : Math.round((fullMarks * 33) / 100);

  const wParsed = parseSafeMarkNumber(sub.writtenMarks);
  const oParsed = parseSafeMarkNumber(sub.oralMarks);
  const pParsed = parseSafeMarkNumber(sub.practicalMarks);
  const hasBreakdown = wParsed !== null || oParsed !== null || pParsed !== null;
  const componentSum = (wParsed ?? 0) + (oParsed ?? 0) + (pParsed ?? 0);
  const rawObtained = parseSafeMarkNumber(sub.obtainedMarks);

  // Preserve `0` as a valid entered mark while protecting legacy records where components were 0
  // alongside a non-zero obtainedMarks total.
  const obtainedMarks = hasBreakdown
    ? componentSum > 0
      ? Math.max(0, Math.min(fullMarks, componentSum))
      : rawObtained !== null && rawObtained > 0
        ? Math.max(0, Math.min(fullMarks, rawObtained))
        : 0
    : rawObtained !== null
      ? Math.max(0, Math.min(fullMarks, rawObtained))
      : 0;

  const computed = scoreToGrade(obtainedMarks, fullMarks, passMarks, gradeScale);
  const official = resolveOfficialSubject(sub.subjectId || sub.subject, sub.subjectCode);
  const canonicalId = normalizeSubjectKey(
    sub.subject || official.name,
    sub.subjectCode || official.code,
    sub.subjectId
  );

  return {
    ...sub,
    subjectId: canonicalId,
    subjectCode: String(official.code || sub.subjectCode || '').trim(),
    subject: String(official.name || sub.subject || '').trim(),
    fullMarks,
    passMarks,
    ...(wParsed !== null ? { writtenMarks: wParsed } : {}),
    ...(oParsed !== null ? { oralMarks: oParsed } : {}),
    ...(pParsed !== null ? { practicalMarks: pParsed } : {}),
    obtainedMarks,
    grade: computed.grade,
    gpa: computed.gpa,
  };
}

export function mergeSubjectMarksList(
  lists: SubjectMark[][],
  gradeScale?: GradeBandRule[]
): SubjectMark[] {
  const map = new Map<string, SubjectMark>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const rawSub of list) {
      if (!rawSub || (!rawSub.subject && !rawSub.subjectCode && !rawSub.subjectId)) continue;
      if (!isAttemptedSubjectMark(rawSub)) continue;
      const key = normalizeSubjectKey(rawSub.subject, rawSub.subjectCode, rawSub.subjectId);
      if (!key) continue;
      map.set(key, normalizeSubjectMarkEntry(rawSub, gradeScale));
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const codeA = parseInt(String(a.subjectCode || '9999'), 10);
    const codeB = parseInt(String(b.subjectCode || '9999'), 10);
    if (Number.isFinite(codeA) && Number.isFinite(codeB) && codeA !== codeB) {
      return codeA - codeB;
    }
    return String(a.subject || '').localeCompare(String(b.subject || ''));
  });
}

export function normalizeRollKey(roll?: string | number | null): string {
  const raw = String(roll ?? '')
    .trim()
    .replace(/[০-৯]/g, (ch) => BN_TO_EN_DIGITS[ch] ?? ch)
    .trim();
  if (!raw) return '';
  if (/^\d+$/.test(raw)) {
    return String(parseInt(raw, 10));
  }
  return raw.toLowerCase().replace(/\s+/g, '');
}

export function normalizeSectionKey(section?: string | null): string {
  const cleaned = String(section ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return cleaned || 'a';
}

export function getStudentRosterSlotKey(
  stu: Pick<StudentRecord, 'className' | 'section' | 'rollNumber' | 'session'>
): string {
  const cls = normalizeClassNameKey(stu.className);
  const roll = normalizeRollKey(stu.rollNumber);
  if (!cls || !roll) return '';
  const sec = normalizeSectionKey(stu.section);
  const yr = extractEducationYear(stu.session || '');
  return `${cls}|${sec}|${roll}|${yr}`;
}

function scoreStudentProfileRichness(stu: StudentRecord): number {
  let score = 0;
  if (stu.avatarUrl && stu.avatarUrl.trim()) score += 4;
  if (stu.fullNameBn && stu.fullNameBn.trim()) score += 2;
  if (stu.fatherName && stu.fatherName.trim()) score += 2;
  if (stu.motherName && stu.motherName.trim()) score += 2;
  if (stu.phoneNumber && stu.phoneNumber.trim()) score += 3;
  if (stu.guardianName && stu.guardianName.trim()) score += 1;
  if (stu.dateOfBirth && stu.dateOfBirth.trim()) score += 1;
  if (stu.address && stu.address.trim()) score += 1;
  if (stu.identityDoc?.dataUrl) score += 2;
  if (stu.fatherNidDoc?.dataUrl) score += 1;
  if (stu.motherNidDoc?.dataUrl) score += 1;
  if (Array.isArray(stu.nidDocuments) && stu.nidDocuments.length > 0) score += 1;
  if (Array.isArray(stu.extraDues) && stu.extraDues.length > 0) score += 2;
  return score;
}

function mergeStudentProfileFields(winner: StudentRecord, loser: StudentRecord): StudentRecord {
  const pickStr = (w?: string | null, l?: string | null): string =>
    w && String(w).trim() ? String(w) : l && String(l).trim() ? String(l) : '';

  const mergedExtraDues = (() => {
    const wDues = Array.isArray(winner.extraDues) ? winner.extraDues : [];
    const lDues = Array.isArray(loser.extraDues) ? loser.extraDues : [];
    if (lDues.length === 0) return winner.extraDues;
    if (wDues.length === 0) return lDues;
    const byId = new Map<string, (typeof wDues)[number]>();
    for (const d of lDues) if (d?.id) byId.set(d.id, d);
    for (const d of wDues) if (d?.id) byId.set(d.id, d);
    return Array.from(byId.values());
  })();

  const mergedNids =
    Array.isArray(winner.nidDocuments) && winner.nidDocuments.length > 0
      ? winner.nidDocuments
      : loser.nidDocuments;

  const preservedPhoto = resolvePreferredPhotoUrl(
    winner.photoDataUrl,
    winner.avatarUrl,
    loser.photoDataUrl,
    loser.avatarUrl
  );
  const mergedSiblingIds = Array.from(
    new Set([
      ...(Array.isArray(winner.siblingIds) ? winner.siblingIds : []),
      ...(Array.isArray(loser.siblingIds) ? loser.siblingIds : []),
    ])
  ).filter((sid) => sid && sid !== winner.id);

  return {
    ...loser,
    ...winner,
    id: winner.id,
    fullName: pickStr(winner.fullName, loser.fullName),
    fullNameBn: pickStr(winner.fullNameBn, loser.fullNameBn) || undefined,
    fatherName: pickStr(winner.fatherName, loser.fatherName) || undefined,
    fatherNameBn: pickStr(winner.fatherNameBn, loser.fatherNameBn) || undefined,
    motherName: pickStr(winner.motherName, loser.motherName) || undefined,
    motherNameBn: pickStr(winner.motherNameBn, loser.motherNameBn) || undefined,
    className: pickStr(winner.className, loser.className),
    section: pickStr(winner.section, loser.section) || 'A',
    rollNumber: pickStr(winner.rollNumber, loser.rollNumber),
    session: pickStr(winner.session, loser.session),
    guardianName: pickStr(winner.guardianName, loser.guardianName),
    guardianNameBn: pickStr(winner.guardianNameBn, loser.guardianNameBn) || undefined,
    guardianRelation: pickStr(winner.guardianRelation, loser.guardianRelation) || undefined,
    phoneCode: pickStr(winner.phoneCode, loser.phoneCode) || '+880',
    phoneNumber: pickStr(winner.phoneNumber, loser.phoneNumber),
    normalizedPhone: pickStr(winner.normalizedPhone, loser.normalizedPhone),
    address: pickStr(winner.address, loser.address),
    avatarUrl: preservedPhoto || undefined,
    photoDataUrl: preservedPhoto || undefined,
    ...(mergedSiblingIds.length > 0 ? { siblingIds: mergedSiblingIds } : {}),
    bloodGroup: pickStr(winner.bloodGroup, loser.bloodGroup) || undefined,
    dateOfBirth: pickStr(winner.dateOfBirth, loser.dateOfBirth) || undefined,
    gender: pickStr(winner.gender, loser.gender) || undefined,
    identityDoc: winner.identityDoc?.dataUrl ? winner.identityDoc : loser.identityDoc,
    fatherNidDoc: winner.fatherNidDoc?.dataUrl ? winner.fatherNidDoc : loser.fatherNidDoc,
    motherNidDoc: winner.motherNidDoc?.dataUrl ? winner.motherNidDoc : loser.motherNidDoc,
    nidDocuments: mergedNids,
    extraDues: mergedExtraDues,
  };
}

export interface StudentDeduplicationResult {
  students: StudentRecord[];
  idRemap: Map<string, string>;
  removedStudentIds: string[];
  mergedProfiles: StudentRecord[];
  changed: boolean;
}

/**
 * Deduplicates student profiles strictly by unique `studentId` (`id`) ONLY.
 * - NEVER drops a student missing an `id` (assigns a fresh unique `CCSC-STU-...` ID).
 * - NEVER merges or deletes two distinct students just because they share a guardian
 *   phone number (siblings!), temporarily share a Roll number, or accidentally collided on the same `id`
 *   (assigns a fresh unique ID to preserve BOTH students intact).
 */
export function deduplicateStudentProfiles(
  studentsList: StudentRecord[],
  _resultsList?: ExamResultRecord[]
): StudentDeduplicationResult {
  const idRemap = new Map<string, string>();
  const removedStudentIds: string[] = [];
  const mergedProfiles: StudentRecord[] = [];
  if (!Array.isArray(studentsList) || studentsList.length === 0) {
    return { students: [], idRemap, removedStudentIds, mergedProfiles, changed: false };
  }

  const byId = new Map<string, StudentRecord>();
  const usedIds = new Set<string>(
    studentsList.map((s) => String(s?.id || '').trim()).filter(Boolean)
  );
  let changed = false;

  for (const rawStu of studentsList) {
    if (!rawStu || typeof rawStu !== 'object') continue;
    let stu = rawStu;
    let sid = String(stu.id || '').trim();
    if (!sid) {
      sid = generateUniqueAccountId('STU', usedIds, stu.session);
      usedIds.add(sid);
      stu = { ...stu, id: sid };
      changed = true;
    }

    const prev = byId.get(sid);
    if (!prev) {
      byId.set(sid, stu);
    } else if (areDistinctPeopleWithSameId(prev, stu)) {
      // Accidental ID collision between TWO distinct students (e.g., siblings):
      // Assign a fresh unique ID immediately WITHOUT deleting or merging either record!
      const freshId = generateUniqueAccountId('STU', usedIds, stu.session);
      usedIds.add(freshId);
      const rescued = { ...stu, id: freshId };
      byId.set(freshId, rescued);
      changed = true;
    } else {
      changed = true;
      const prevTs = toEpochMs(prev.updatedAt || prev.createdAt);
      const nextTs = toEpochMs(stu.updatedAt || stu.createdAt);
      const merged =
        nextTs >= prevTs
          ? mergeStudentProfileFields(stu, prev)
          : mergeStudentProfileFields(prev, stu);
      byId.set(sid, merged);
      mergedProfiles.push(merged);
    }
  }

  return {
    students: Array.from(byId.values()),
    idRemap,
    removedStudentIds,
    mergedProfiles,
    changed,
  };
}

interface CanonicalStudentLookup {
  byId: Map<string, StudentRecord>;
  activeById: Map<string, StudentRecord>;
  activeByClassRollYear: Map<string, StudentRecord>;
  activeByClassRoll: Map<string, StudentRecord>;
  idRemap: Map<string, string>;
}

function buildCanonicalStudentLookup(
  studentsList?: StudentRecord[],
  extraIdRemap?: Map<string, string>
): CanonicalStudentLookup {
  const dedup = deduplicateStudentProfiles(studentsList || []);
  const byId = new Map<string, StudentRecord>();
  const activeById = new Map<string, StudentRecord>();
  const activeByClassRollYear = new Map<string, StudentRecord>();
  const activeByClassRoll = new Map<string, StudentRecord>();
  const idRemap = new Map<string, string>(dedup.idRemap);
  if (extraIdRemap) {
    for (const [k, v] of extraIdRemap.entries()) {
      idRemap.set(k, v);
    }
  }

  for (const stu of dedup.students) {
    if (!stu?.id) continue;
    byId.set(stu.id, stu);
    const isInactive = stu.status === 'left' || stu.status === 'alumni';
    if (!isInactive) {
      activeById.set(stu.id, stu);
      const cls = normalizeClassNameKey(stu.className);
      const roll = normalizeRollKey(stu.rollNumber);
      const yr = extractEducationYear(stu.session || '');
      if (cls && roll) {
        if (yr && !activeByClassRollYear.has(`${cls}|${roll}|${yr}`)) {
          activeByClassRollYear.set(`${cls}|${roll}|${yr}`, stu);
        }
        if (!activeByClassRoll.has(`${cls}|${roll}`)) {
          activeByClassRoll.set(`${cls}|${roll}`, stu);
        }
      }
    }
  }

  return { byId, activeById, activeByClassRollYear, activeByClassRoll, idRemap };
}

function resolveCanonicalStudentForRecord(
  rec: Pick<ExamResultRecord, 'studentId' | 'className' | 'rollNumber' | 'examName' | 'session'>,
  lookup: CanonicalStudentLookup
): StudentRecord | undefined {
  const rawId = String(rec.studentId || '').trim();
  const remappedId = (rawId && lookup.idRemap.get(rawId)) || rawId;
  if (remappedId) {
    const exact = lookup.byId.get(remappedId);
    if (exact) return exact;
  }

  // Fallback for orphan result records whose studentId no longer exists in active profiles:
  // match strictly by (Class + Roll [+ Year]) onto the single active student profile.
  const cls = normalizeClassNameKey(rec.className);
  const roll = normalizeRollKey(rec.rollNumber);
  if (cls && roll) {
    const yr = extractResultYear(rec);
    if (yr) {
      const byYr = lookup.activeByClassRollYear.get(`${cls}|${roll}|${yr}`);
      if (byYr) return byYr;
    }
    const byClsRoll = lookup.activeByClassRoll.get(`${cls}|${roll}`);
    if (byClsRoll) return byClsRoll;
  }
  return undefined;
}

export interface ResultDeduplicationResult {
  results: ExamResultRecord[];
  removedResultIds: string[];
  updatedResults: ExamResultRecord[];
  changed: boolean;
}

/**
 * Canonicalizes and deduplicates ALL exam result records against the active student roster:
 * - Remaps orphan/duplicate `studentId`s (and matching Class + Roll orphans) to the single
 *   active student profile's permanent `id`, current `fullName`, and `rollNumber`.
 * - Buckets strictly by `(canonicalStudentId, className, examKey, year, tutorialDate)` —
 *   NEVER by `studentName`, so editing a student's name never creates duplicate rows.
 * - Merges all non-empty entered subject marks into the single surviving record, discards
 *   empty duplicate rows (0 valid subjects), and returns `removedResultIds` + `updatedResults`
 *   so persistent storage can clean up orphan duplicates permanently.
 */
export function deduplicateAndCanonicalizeResults(
  records: ExamResultRecord[],
  studentsList?: StudentRecord[],
  gradeScale?: GradeBandRule[],
  extraIdRemap?: Map<string, string>
): ResultDeduplicationResult {
  if (!Array.isArray(records) || records.length === 0) {
    return { results: [], removedResultIds: [], updatedResults: [], changed: false };
  }

  const lookup = buildCanonicalStudentLookup(studentsList, extraIdRemap);
  const buckets = new Map<string, { recs: ExamResultRecord[]; canonicalStudent?: StudentRecord }>();
  const removedResultIds: string[] = [];
  const updatedResults: ExamResultRecord[] = [];
  let changed = false;

  for (const rec of records) {
    if (!rec?.id) continue;
    const matchedStudent = resolveCanonicalStudentForRecord(rec, lookup);
    const remappedId =
      matchedStudent?.id ||
      (rec.studentId ? lookup.idRemap.get(rec.studentId) || rec.studentId : '');
    const clsKey = normalizeClassNameKey(rec.className || matchedStudent?.className);
    const exKey = normalizeExamKey(rec.examName);
    const yrKey = extractResultYear(rec);
    const tutKey = exKey === 'tutorial' ? extractTutorialExamDate(rec.examName) : '';
    const stuBucket = remappedId
      ? `id:${remappedId}`
      : `slot:${clsKey}:${normalizeRollKey(rec.rollNumber)}`;
    const bucketKey = `${stuBucket}|${clsKey}|${exKey}|${yrKey}|${tutKey}`;

    const entry = buckets.get(bucketKey);
    if (entry) {
      entry.recs.push(rec);
      if (!entry.canonicalStudent && matchedStudent) {
        entry.canonicalStudent = matchedStudent;
      }
    } else {
      buckets.set(bucketKey, { recs: [rec], canonicalStudent: matchedStudent });
    }
  }

  const dedupedResults: ExamResultRecord[] = [];

  for (const { recs, canonicalStudent } of buckets.values()) {
    // Oldest first so newer subject marks override older ones
    const sortedAsc = [...recs].sort(
      (a, b) => toEpochMs(a.updatedAt || a.createdAt) - toEpochMs(b.updatedAt || b.createdAt)
    );
    const latest = sortedAsc[sortedAsc.length - 1];

    // Apply clearedSubjectKeys only from newer records onto older records
    const mergedSubjectMap = new Map<string, SubjectMark>();
    for (const r of sortedAsc) {
      const cleared = new Set(
        (r.clearedSubjectKeys || []).map((k) => normalizeClearedSubjectKey(k)).filter(Boolean)
      );
      if (cleared.size > 0) {
        for (const ck of cleared) {
          mergedSubjectMap.delete(ck);
        }
      }
      if (Array.isArray(r.subjects)) {
        for (const rawSub of r.subjects) {
          if (!isAttemptedSubjectMark(rawSub)) continue;
          const sKey = normalizeSubjectKey(rawSub.subject, rawSub.subjectCode, rawSub.subjectId);
          if (!sKey) continue;
          mergedSubjectMap.set(sKey, normalizeSubjectMarkEntry(rawSub, gradeScale));
        }
      }
    }

    const subjects = Array.from(mergedSubjectMap.values()).sort((a, b) => {
      const codeA = parseInt(String(a.subjectCode || '9999'), 10);
      const codeB = parseInt(String(b.subjectCode || '9999'), 10);
      if (Number.isFinite(codeA) && Number.isFinite(codeB) && codeA !== codeB) {
        return codeA - codeB;
      }
      return String(a.subject || '').localeCompare(String(b.subject || ''));
    });

    // Discard empty duplicate/orphan records with 0 valid entered marks
    if (subjects.length === 0) {
      for (const r of recs) {
        removedResultIds.push(r.id);
      }
      changed = true;
      continue;
    }

    const canonicalStudentId =
      canonicalStudent?.id ||
      (latest.studentId ? lookup.idRemap.get(latest.studentId) || latest.studentId : '');

    // Choose the best surviving primary doc ID: prefer a record already bound to canonicalStudentId
    // (and preferring deterministic `res_...` IDs), otherwise the newest record.
    const primaryRec =
      [...sortedAsc]
        .reverse()
        .find((r) => r.studentId === canonicalStudentId && r.id.startsWith('res_')) ||
      [...sortedAsc].reverse().find((r) => r.studentId === canonicalStudentId) ||
      latest;

    for (const r of recs) {
      if (r.id !== primaryRec.id) {
        removedResultIds.push(r.id);
      }
    }

    const summary = calculateOverallResult(subjects, gradeScale);
    const nextStudentName = canonicalStudent?.fullName || latest.studentName;
    const nextRollNumber = canonicalStudent?.rollNumber || latest.rollNumber;
    const remainingClearedKeys = Array.from(
      new Set(
        (latest.clearedSubjectKeys || [])
          .map((k) => normalizeClearedSubjectKey(k))
          .filter(
            (k) =>
              k &&
              !subjects.some(
                (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === k
              )
          )
      )
    );

    const canonicalRec: ExamResultRecord = {
      ...primaryRec,
      ...latest,
      id: primaryRec.id,
      studentId: canonicalStudentId,
      studentName: nextStudentName,
      rollNumber: nextRollNumber,
      subjects,
      ...(remainingClearedKeys.length > 0
        ? { clearedSubjectKeys: remainingClearedKeys }
        : { clearedSubjectKeys: undefined }),
      totalMarks: summary.totalMarks,
      obtainedTotal: summary.obtainedTotal,
      gpa: summary.gpa,
      letterGrade: summary.letterGrade,
    };

    const wasModified =
      recs.length > 1 ||
      primaryRec.studentId !== canonicalStudentId ||
      primaryRec.studentName !== nextStudentName ||
      primaryRec.rollNumber !== nextRollNumber ||
      (primaryRec.subjects?.length || 0) !== subjects.length;

    if (wasModified) {
      changed = true;
      updatedResults.push(canonicalRec);
    }

    dedupedResults.push(canonicalRec);
  }

  return {
    results: dedupedResults,
    removedResultIds,
    updatedResults,
    changed,
  };
}

/**
 * Merges any duplicate/split ExamResultRecord rows for the same student within the same
 * (class, exam, year[, tutorialDate]) bucket and live-recalculates every student's
 * Subject-wise Marks, Grand Total, GPA, and Letter Grade.
 *
 * Strictly resolves each row against active Student profiles by permanent `studentId`
 * (with Class + Roll fallback for legacy orphan records), NEVER creating extra rows
 * for old student name variants or empty duplicate records.
 */
export function mergeAndRecalculateTabulationResults(
  records: ExamResultRecord[],
  gradeScale?: GradeBandRule[],
  studentsList?: StudentRecord[],
  groupByExamToo = false,
  options?: { activeStudentsOnly?: boolean }
): ExamResultRecord[] {
  if (!Array.isArray(records) || records.length === 0) return [];
  const lookup = buildCanonicalStudentLookup(studentsList);
  const enforceActiveOnly = Boolean(
    options?.activeStudentsOnly && studentsList && studentsList.length > 0
  );

  const buckets = new Map<string, { recs: ExamResultRecord[]; canonicalStudent?: StudentRecord }>();
  for (const rec of records) {
    if (!rec) continue;
    const matchedStudent = resolveCanonicalStudentForRecord(rec, lookup);
    if (enforceActiveOnly) {
      if (!matchedStudent || matchedStudent.status === 'left') {
        continue;
      }
    }
    const canonicalStudentId =
      matchedStudent?.id ||
      (rec.studentId ? lookup.idRemap.get(rec.studentId) || rec.studentId : '');
    const clsKey = normalizeClassNameKey(rec.className || matchedStudent?.className);
    const stuKey = canonicalStudentId
      ? `id:${canonicalStudentId}`
      : `slot:${clsKey}:${normalizeRollKey(rec.rollNumber)}`;
    const examPart = groupByExamToo
      ? `|${clsKey}|${normalizeExamKey(rec.examName)}|${extractResultYear(rec)}|${extractTutorialExamDate(rec.examName)}`
      : '';
    const bucketKey = `${stuKey}${examPart}`;
    const entry = buckets.get(bucketKey);
    if (entry) {
      entry.recs.push(rec);
      if (!entry.canonicalStudent && matchedStudent) {
        entry.canonicalStudent = matchedStudent;
      }
    } else {
      buckets.set(bucketKey, { recs: [rec], canonicalStudent: matchedStudent });
    }
  }

  const merged: ExamResultRecord[] = [];
  const usedIds = new Set<string>();
  for (const { recs, canonicalStudent } of buckets.values()) {
    // Oldest first so newer subject marks override older ones in mergeSubjectMarksList
    const sortedAsc = [...recs].sort(
      (a, b) => toEpochMs(a.updatedAt || a.createdAt) - toEpochMs(b.updatedAt || b.createdAt)
    );
    const latest = sortedAsc[sortedAsc.length - 1];
    const mergedSubjectMap = new Map<string, SubjectMark>();
    for (const r of sortedAsc) {
      const cleared = new Set(
        (r.clearedSubjectKeys || []).map((k) => normalizeClearedSubjectKey(k)).filter(Boolean)
      );
      if (cleared.size > 0) {
        for (const ck of cleared) {
          mergedSubjectMap.delete(ck);
        }
      }
      if (Array.isArray(r.subjects)) {
        for (const rawSub of r.subjects) {
          if (!isAttemptedSubjectMark(rawSub)) continue;
          const sKey = normalizeSubjectKey(rawSub.subject, rawSub.subjectCode, rawSub.subjectId);
          if (!sKey) continue;
          mergedSubjectMap.set(sKey, normalizeSubjectMarkEntry(rawSub, gradeScale));
        }
      }
    }
    const subjects = Array.from(mergedSubjectMap.values()).sort((a, b) => {
      const codeA = parseInt(String(a.subjectCode || '9999'), 10);
      const codeB = parseInt(String(b.subjectCode || '9999'), 10);
      if (Number.isFinite(codeA) && Number.isFinite(codeB) && codeA !== codeB) {
        return codeA - codeB;
      }
      return String(a.subject || '').localeCompare(String(b.subject || ''));
    });
    // Discard empty duplicate/orphan rows that have no valid entered marks
    if (subjects.length === 0) continue;

    const summary = calculateOverallResult(subjects, gradeScale);
    const canonicalStudentId =
      canonicalStudent?.id ||
      (latest.studentId ? lookup.idRemap.get(latest.studentId) || latest.studentId : '');
    const primaryRec =
      [...sortedAsc].reverse().find((r) => r.studentId === canonicalStudentId) || latest;

    const baseId = String(primaryRec.id || latest.id || `res_${canonicalStudentId || merged.length}`);
    let uniqueId = baseId;
    if (usedIds.has(uniqueId)) {
      const suffix = canonicalStudentId || String(merged.length + 1);
      uniqueId = `${baseId}__${suffix}`;
      let counter = 2;
      while (usedIds.has(uniqueId)) {
        uniqueId = `${baseId}__${suffix}_${counter}`;
        counter += 1;
      }
    }
    usedIds.add(uniqueId);

    merged.push({
      ...primaryRec,
      ...latest,
      id: uniqueId,
      studentId: canonicalStudentId,
      studentName: canonicalStudent?.fullName || latest.studentName,
      rollNumber: canonicalStudent?.rollNumber || latest.rollNumber,
      subjects,
      totalMarks: summary.totalMarks,
      obtainedTotal: summary.obtainedTotal,
      gpa: summary.gpa,
      letterGrade: summary.letterGrade,
    });
  }
  return merged;
}

/**
 * Merges two ExamResultRecord arrays (e.g., server state + localStorage cache) without losing
 * recently saved subjects or overwriting newer local marks with stale data.
 * Also collapses duplicate records sharing the same (studentId, class, examKey, year, tutorialDate)
 * even when they were created with different document IDs.
 */
export function mergeExamResultLists(
  primary: ExamResultRecord[],
  secondary?: ExamResultRecord[] | null,
  gradeScale?: GradeBandRule[],
  deletedIds?: Set<string>
): ExamResultRecord[] {
  const byBucket = new Map<string, ExamResultRecord>();
  const bucketKeyFor = (item: ExamResultRecord): string => {
    const stuId = String(item.studentId || '').trim();
    const cls = normalizeClassNameKey(item.className);
    const ex = normalizeExamKey(item.examName);
    const yr = extractResultYear(item);
    const tut = ex === 'tutorial' ? extractTutorialExamDate(item.examName) : '';
    if (stuId && cls && ex) {
      return `stu:${stuId}|${cls}|${ex}|${yr}|${tut}`;
    }
    return `id:${item.id}`;
  };

  const addList = (list?: ExamResultRecord[] | null) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item?.id) continue;
      if (deletedIds && deletedIds.has(item.id)) continue;
      const key = bucketKeyFor(item);
      const existing = byBucket.get(key);
      if (!existing) {
        byBucket.set(key, item);
        continue;
      }
      const existingTs = toEpochMs(existing.updatedAt || existing.createdAt);
      const incomingTs = toEpochMs(item.updatedAt || item.createdAt);
      const older = incomingTs >= existingTs ? existing : item;
      const newer = incomingTs >= existingTs ? item : existing;
      const newerClearedSet = new Set(
        (newer.clearedSubjectKeys || []).map((k) => normalizeClearedSubjectKey(k)).filter(Boolean)
      );
      const olderFilteredSubjects =
        newerClearedSet.size > 0
          ? (older.subjects || []).filter(
              (s) => !newerClearedSet.has(normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId))
            )
          : older.subjects || [];
      const mergedSubjects = mergeSubjectMarksList(
        [olderFilteredSubjects, newer.subjects || []],
        gradeScale
      );
      const summary = calculateOverallResult(mergedSubjects, gradeScale);
      const remainingClearedKeys = Array.from(newerClearedSet).filter(
        (k) =>
          !mergedSubjects.some(
            (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === k
          )
      );
      byBucket.set(key, {
        ...older,
        ...newer,
        id: newer.id || older.id,
        subjects: mergedSubjects,
        ...(remainingClearedKeys.length > 0
          ? { clearedSubjectKeys: remainingClearedKeys }
          : { clearedSubjectKeys: undefined }),
        totalMarks: summary.totalMarks,
        obtainedTotal: summary.obtainedTotal,
        gpa: summary.gpa,
        letterGrade: summary.letterGrade,
      });
    }
  };
  addList(secondary);
  addList(primary);

  // Guarantee strictly unique record IDs across all buckets (if two distinct buckets
  // somehow shared the same legacy document ID, keep the newer record's ID intact and
  // disambiguate only if needed or drop duplicate stale bucket for the same ID).
  const byUniqueId = new Map<string, ExamResultRecord>();
  for (const rec of byBucket.values()) {
    const existing = byUniqueId.get(rec.id);
    if (!existing) {
      byUniqueId.set(rec.id, rec);
      continue;
    }
    // Same ID appeared in two different buckets (e.g. stale cache vs updated record with edited class/session/studentId)
    const existingTs = toEpochMs(existing.updatedAt || existing.createdAt);
    const incomingTs = toEpochMs(rec.updatedAt || rec.createdAt);
    if (incomingTs >= existingTs) {
      byUniqueId.set(rec.id, rec);
    }
  }
  return Array.from(byUniqueId.values());
}

/**
 * Formats any date input (YYYY-MM-DD, ISO timestamp, Date, Firestore Timestamp, or DD/MM/YYYY)
 * strictly into DD/MM/YYYY format (with localized Bengali digits when lang === 'bn').
 */
export function formatDateDMY(
  input?: string | Date | Timestamp | null,
  lang: 'en' | 'bn' = 'en',
  emptyFallback = '—'
): string {
  if (input === null || input === undefined || input === '') return emptyFallback;
  let formatted = '';

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return emptyFallback;

    // Already DD/MM/YYYY or DD-MM-YYYY
    const dmyExact = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmyExact) {
      const dd = dmyExact[1].padStart(2, '0');
      const mm = dmyExact[2].padStart(2, '0');
      formatted = `${dd}/${mm}/${dmyExact[3]}`;
    } else {
      // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm...
      const isoPrefix = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoPrefix) {
        formatted = `${isoPrefix[3]}/${isoPrefix[2]}/${isoPrefix[1]}`;
      } else {
        const parsed = new Date(trimmed);
        if (!Number.isNaN(parsed.getTime())) {
          const dd = String(parsed.getDate()).padStart(2, '0');
          const mm = String(parsed.getMonth() + 1).padStart(2, '0');
          const yyyy = String(parsed.getFullYear());
          formatted = `${dd}/${mm}/${yyyy}`;
        } else {
          formatted = trimmed;
        }
      }
    }
  } else if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return emptyFallback;
    const dd = String(input.getDate()).padStart(2, '0');
    const mm = String(input.getMonth() + 1).padStart(2, '0');
    const yyyy = String(input.getFullYear());
    formatted = `${dd}/${mm}/${yyyy}`;
  } else if (typeof input === 'object' && 'toDate' in input && typeof input.toDate === 'function') {
    const d = input.toDate();
    if (Number.isNaN(d.getTime())) return emptyFallback;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = String(d.getFullYear());
    formatted = `${dd}/${mm}/${yyyy}`;
  } else {
    return emptyFallback;
  }

  return lang === 'bn' ? toBanglaDigits(formatted) : formatted;
}

/**
 * Replaces every embedded ISO YYYY-MM-DD date inside freeform text (notifications, exam titles,
 * late stamps, schedules) with strict DD/MM/YYYY format.
 */
export function formatDatesInTextDMY(text: string, lang: 'en' | 'bn' = 'en'): string {
  if (!text) return '';
  const replaced = String(text).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_m, y, mo, d) => {
    const dmy = `${d}/${mo}/${y}`;
    return lang === 'bn' ? toBanglaDigits(dmy) : dmy;
  });
  return lang === 'bn' ? replaced : replaced;
}

/**
 * Formats YYYY-MM month keys as MM/YYYY (localized digits for BN).
 */
export function formatMonthYearMY(ym?: string | null, lang: 'en' | 'bn' = 'en'): string {
  const trimmed = String(ym || '').trim();
  if (!trimmed) return '—';
  const m = trimmed.match(/^(\d{4})-(\d{2})$/);
  const out = m ? `${m[2]}/${m[1]}` : trimmed;
  return lang === 'bn' ? toBanglaDigits(out) : out;
}

export function localizeExamName(examName: string, lang: 'en' | 'bn' = 'en'): string {
  const raw = String(examName || '').trim();
  if (!raw) return '';
  const formattedRaw = formatDatesInTextDMY(raw, 'en');
  if (lang !== 'bn') return formattedRaw;
  for (const exam of OFFICIAL_EXAMINATIONS) {
    if (formattedRaw.toLowerCase().startsWith(exam.nameEn.toLowerCase())) {
      const rest = formattedRaw.slice(exam.nameEn.length).trim();
      return rest ? `${exam.nameBn} ${toBanglaDigits(rest)}` : exam.nameBn;
    }
  }
  return toBanglaDigits(formattedRaw);
}

export function makeExamSubjectKey(
  examName: string,
  className: string,
  subjectName: string
): string {
  return `${examName.trim().toLowerCase()}::${className.trim()}::${subjectName.trim().toLowerCase()}`;
}

export function resolveExamSubjectRule(
  markSystem: MarkSystemConfig,
  examName: string,
  className: string,
  subjectName: string
): ClassSubjectMarkRule & { hasExamOverride: boolean } {
  const targetClassKey = normalizeClassNameKey(className);
  const canonicalClass =
    Object.keys(markSystem.classes || {}).find(
      (k) => normalizeClassNameKey(k) === targetClassKey
    ) || className;
  const classRules = markSystem.classes[canonicalClass] || [];
  const official = resolveOfficialSubject(subjectName);
  const targetSubKey = normalizeSubjectKey(subjectName, official.code);
  const baseRule: ClassSubjectMarkRule = classRules.find(
    (r) =>
      normalizeSubjectKey(r.name, r.code) === targetSubKey ||
      r.name.toLowerCase() === official.name.toLowerCase() ||
      (official.code && r.code === official.code)
  ) || {
    code: official.code,
    name: official.name,
    enabled: true,
    fullMarks: 100,
    passMarks: 33,
    writtenMarks: 100,
    oralMarks: 0,
    practicalMarks: 0,
    isReligion: official.isReligion,
  };

  if (!examName.trim()) {
    return { ...baseRule, hasExamOverride: false };
  }

  const key = makeExamSubjectKey(examName, canonicalClass, baseRule.name);
  let override = markSystem.examOverrides?.[key];
  if (!override && markSystem.examOverrides) {
    const targetExamKey = normalizeExamKey(examName);
    const targetYear = extractEducationYear(examName);
    const targetTutDate = targetExamKey === 'tutorial' ? extractTutorialExamDate(examName) : '';
    for (const [ovKey, ovVal] of Object.entries(markSystem.examOverrides)) {
      const parts = ovKey.split('::');
      if (parts.length !== 3) continue;
      const [ovExam, ovCls, ovSub] = parts;
      if (normalizeClassNameKey(ovCls) !== targetClassKey) continue;
      if (normalizeSubjectKey(ovSub) !== targetSubKey) continue;
      if (normalizeExamKey(ovExam) !== targetExamKey) continue;
      const ovYear = extractEducationYear(ovExam);
      if (targetYear && ovYear && ovYear !== targetYear) continue;
      if (targetExamKey === 'tutorial') {
        const ovTut = extractTutorialExamDate(ovExam);
        if (targetTutDate && ovTut && ovTut !== targetTutDate) continue;
      }
      override = ovVal;
      break;
    }
  }
  if (!override) {
    return { ...baseRule, hasExamOverride: false };
  }

  const fullMarks = Math.max(1, Math.min(500, Number(override.fullMarks) || baseRule.fullMarks));
  const passMarks = Math.max(
    0,
    Math.min(fullMarks, override.passMarks !== undefined ? Number(override.passMarks) : baseRule.passMarks)
  );

  // Use explicit override breakdown if valid and sums to fullMarks; otherwise match base breakdown when fullMarks unchanged, or single-total writtenMarks = fullMarks
  const hasExplicitBreakdown =
    override.writtenMarks !== undefined ||
    override.oralMarks !== undefined ||
    override.practicalMarks !== undefined;
  let writtenMarks = fullMarks;
  let oralMarks = 0;
  let practicalMarks = 0;

  if (hasExplicitBreakdown) {
    const w = Math.max(0, Number(override.writtenMarks ?? 0));
    const o = Math.max(0, Number(override.oralMarks ?? 0));
    const p = Math.max(0, Number(override.practicalMarks ?? 0));
    if (w + o + p === fullMarks) {
      writtenMarks = w;
      oralMarks = o;
      practicalMarks = p;
    }
  } else if (fullMarks === baseRule.fullMarks) {
    writtenMarks = baseRule.writtenMarks;
    oralMarks = baseRule.oralMarks;
    practicalMarks = baseRule.practicalMarks;
  } else if (baseRule.writtenMarks === 0 && baseRule.oralMarks === 0 && baseRule.practicalMarks > 0) {
    writtenMarks = 0;
    oralMarks = 0;
    practicalMarks = fullMarks;
  }

  return {
    ...baseRule,
    fullMarks,
    passMarks,
    writtenMarks,
    oralMarks,
    practicalMarks,
    hasExamOverride: true,
  };
}

export function scoreToGrade(
  obtained: number,
  full: number,
  passMarks?: number,
  gradeScale?: GradeBandRule[]
): { grade: string; gpa: number } {
  const safeFull = full > 0 ? full : 100;
  const safeObtained = Math.max(0, Number(obtained) || 0);
  if (passMarks !== undefined && passMarks > 0 && safeObtained < passMarks) {
    return { grade: 'F', gpa: 0.0 };
  }
  const pct = (safeObtained / safeFull) * 100;
  const scale =
    Array.isArray(gradeScale) && gradeScale.length > 0
      ? [...gradeScale].sort((a, b) => b.minPercent - a.minPercent)
      : DEFAULT_GRADE_SCALE;
  for (const band of scale) {
    if (pct >= band.minPercent) {
      return { grade: band.grade, gpa: Number(band.gpa) };
    }
  }
  return { grade: 'F', gpa: 0.0 };
}

export function getEffectiveSubjectPassMarks(
  sub: Pick<SubjectMark, 'fullMarks' | 'passMarks'>
): number {
  const full = Math.max(1, Number(sub.fullMarks) || 100);
  if (
    sub.passMarks !== undefined &&
    sub.passMarks !== null &&
    Number.isFinite(Number(sub.passMarks)) &&
    Number(sub.passMarks) > 0
  ) {
    return Number(sub.passMarks);
  }
  if (full === 100) return 33;
  if (full === 50) return 17;
  return Math.ceil((full * 33) / 100);
}

export function isSubjectFailed(sub: SubjectMark): boolean {
  if (!isAttemptedSubjectMark(sub)) return false;
  const obtained = Number(sub.obtainedMarks) || 0;
  const passMarks = getEffectiveSubjectPassMarks(sub);
  if (obtained < passMarks) return true;
  if (String(sub.grade || '').trim().toUpperCase() === 'F') return true;
  if (sub.gpa !== undefined && Number(sub.gpa) <= 0) return true;
  return false;
}

export function countAttemptedSubjects(record: { subjects?: SubjectMark[] }): number {
  if (!Array.isArray(record.subjects)) return 0;
  return record.subjects.reduce((count, sub) => count + (isAttemptedSubjectMark(sub) ? 1 : 0), 0);
}

export function countPassedSubjects(record: {
  subjects?: SubjectMark[];
  passedSubjectCount?: number;
}): number {
  if (Array.isArray(record.subjects) && record.subjects.length > 0) {
    return record.subjects.reduce(
      (count, sub) => count + (isAttemptedSubjectMark(sub) && !isSubjectFailed(sub) ? 1 : 0),
      0
    );
  }
  if (
    typeof record.passedSubjectCount === 'number' &&
    Number.isFinite(record.passedSubjectCount) &&
    record.passedSubjectCount >= 0
  ) {
    return Math.floor(record.passedSubjectCount);
  }
  return 0;
}

export function countFailedSubjects(record: {
  subjects?: SubjectMark[];
  letterGrade?: string;
  gpa?: number;
  failedSubjectCount?: number;
}): number {
  if (Array.isArray(record.subjects) && record.subjects.length > 0) {
    const attempted = record.subjects.filter(isAttemptedSubjectMark);
    if (attempted.length > 0) {
      return attempted.reduce((count, sub) => count + (isSubjectFailed(sub) ? 1 : 0), 0);
    }
  }
  if (
    typeof record.failedSubjectCount === 'number' &&
    Number.isFinite(record.failedSubjectCount) &&
    record.failedSubjectCount >= 0
  ) {
    return Math.floor(record.failedSubjectCount);
  }
  const grade = String(record.letterGrade || '').trim().toUpperCase();
  if (grade === 'F' || Number(record.gpa || 0) <= 0) return 1;
  return 0;
}

export function isMeritEligiblePassed(r: {
  subjects?: SubjectMark[];
  failedSubjectCount?: number;
  passedSubjectCount?: number;
  obtainedTotal?: number;
  gpa?: number;
  letterGrade?: string;
}): boolean {
  const attempted = Array.isArray(r.subjects)
    ? countAttemptedSubjects(r)
    : Number(r.obtainedTotal || 0) > 0 || Number(r.gpa || 0) > 0
      ? 1
      : 0;
  if (attempted <= 0) return false;
  if (countFailedSubjects(r) > 0) return false;
  const grade = String(r.letterGrade || '').trim().toUpperCase();
  if (grade === 'F') return false;
  return Number(r.gpa || 0) > 0;
}

export interface MeritComparableStudent {
  subjects?: SubjectMark[];
  failedSubjectCount?: number;
  passedSubjectCount?: number;
  obtainedTotal?: number;
  totalMarks?: number;
  gpa?: number;
  letterGrade?: string;
  rollNumber?: string | number;
  roll?: string | number;
  isPass?: boolean;
  isPassed?: boolean;
  passed?: boolean;
}

/**
 * Single Canonical School-Wide Merit Comparator:
 * 1) Passed students ALWAYS come before Failed students
 * 2) For BOTH Passed and Failed students, sort strictly by HIGHEST TOTAL MARKS first (descending)
 * 3) Tie-breaker 1: Whenever Total Marks are equal, LOWER ROLL NUMBER comes FIRST (ascending)
 * 4) Final fallback (only if both Total Marks and Roll Number are identical): Highest GPA (descending)
 */
export function compareStudentsByMerit(
  a: MeritComparableStudent,
  b: MeritComparableStudent
): number {
  const resolvePassed = (r: MeritComparableStudent): boolean => {
    if (typeof r.isPass === 'boolean') return Boolean(r.isPass && Number(r.gpa) > 0);
    if (typeof r.isPassed === 'boolean') return Boolean(r.isPassed && Number(r.gpa) > 0);
    if (typeof r.passed === 'boolean') return Boolean(r.passed && Number(r.gpa) > 0);
    return isMeritEligiblePassed(r);
  };

  const resolveObtainedTotal = (r: MeritComparableStudent): number => {
    if (r.obtainedTotal !== undefined && r.obtainedTotal !== null) {
      return Number(r.obtainedTotal) || 0;
    }
    return Number(r.totalMarks) || 0;
  };

  const resolveRoll = (r: MeritComparableStudent): string => {
    if (r.rollNumber !== undefined && r.rollNumber !== null && String(r.rollNumber).trim() !== '') {
      return String(r.rollNumber);
    }
    if (r.roll !== undefined && r.roll !== null) {
      return String(r.roll);
    }
    return '';
  };

  // 1. Passed students ALWAYS come before Failed students
  const aPassed = resolvePassed(a);
  const bPassed = resolvePassed(b);
  if (aPassed !== bPassed) return aPassed ? -1 : 1;

  // 2. Highest TOTAL MARKS first (descending)
  const totalDiff = resolveObtainedTotal(b) - resolveObtainedTotal(a);
  if (totalDiff !== 0) return totalDiff;

  // 3. Tie-breaker: Whenever Total Marks are equal, LOWER ROLL NUMBER comes FIRST (ascending)
  const rollDiff = compareRollAsc(resolveRoll(a), resolveRoll(b));
  if (rollDiff !== 0) return rollDiff;

  // 4. Final fallback (only if both Total Marks and Roll are identical): Highest GPA (descending)
  const gpaA = Math.round((Number(a.gpa) || 0) * 100);
  const gpaB = Math.round((Number(b.gpa) || 0) * 100);
  return gpaB - gpaA;
}

export const compareMeritRanking = compareStudentsByMerit;

export function calculateOverallResult(
  subjects: SubjectMark[],
  gradeScale?: GradeBandRule[]
): {
  totalMarks: number;
  obtainedTotal: number;
  gpa: number;
  letterGrade: string;
} {
  const attempted = Array.isArray(subjects) ? subjects.filter(isAttemptedSubjectMark) : [];
  if (!attempted.length) {
    return { totalMarks: 0, obtainedTotal: 0, gpa: 0, letterGrade: 'F' };
  }
  const totalMarks = attempted.reduce((s, x) => s + (Number(x.fullMarks) || 0), 0);
  const obtainedTotal = attempted.reduce((s, x) => s + (Number(x.obtainedMarks) || 0), 0);
  const hasFail = attempted.some((s) => isSubjectFailed(s));
  if (hasFail) {
    return { totalMarks, obtainedTotal, gpa: 0, letterGrade: 'F' };
  }
  const avgGpa = Number(
    (attempted.reduce((s, x) => s + (Number(x.gpa) || 0), 0) / attempted.length).toFixed(2)
  );
  const scale =
    Array.isArray(gradeScale) && gradeScale.length > 0
      ? [...gradeScale].filter((b) => b.grade !== 'F').sort((a, b) => b.gpa - a.gpa)
      : DEFAULT_GRADE_SCALE.filter((b) => b.grade !== 'F');
  let letterGrade = scale[scale.length - 1]?.grade || 'D';
  for (const band of scale) {
    if (avgGpa >= band.gpa) {
      letterGrade = band.grade;
      break;
    }
  }
  return { totalMarks, obtainedTotal, gpa: avgGpa, letterGrade };
}

export function formatTimestamp(ts?: Timestamp | string, lang: 'en' | 'bn' = 'en'): string {
  if (!ts) return lang === 'bn' ? 'এইমাত্র' : 'Just now';
  let date: Date;
  if (typeof ts === 'string') {
    date = new Date(ts);
  } else if (typeof ts === 'object' && 'toDate' in ts && typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else {
    return lang === 'bn' ? 'এইমাত্র' : 'Just now';
  }
  if (Number.isNaN(date.getTime())) return lang === 'bn' ? 'এইমাত্র' : 'Just now';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return lang === 'bn' ? 'এইমাত্র' : 'Just now';
  if (diffSec < 3600) {
    const mins = Math.floor(diffSec / 60);
    return lang === 'bn' ? `${toBanglaDigits(mins)} মিনিট আগে` : `${mins}m ago`;
  }
  if (diffSec < 86400) {
    const hrs = Math.floor(diffSec / 3600);
    return lang === 'bn' ? `${toBanglaDigits(hrs)} ঘণ্টা আগে` : `${hrs}h ago`;
  }
  if (diffSec < 604800) {
    const days = Math.floor(diffSec / 86400);
    return lang === 'bn' ? `${toBanglaDigits(days)} দিন আগে` : `${days}d ago`;
  }
  return formatDateDMY(date, lang);
}

export function getRoleLabel(role: UserRole, lang: 'en' | 'bn' = 'en'): string {
  const en: Record<UserRole, string> = {
    headteacher: 'Headteacher',
    assistant_headteacher: 'Assistant Headteacher',
    admin: 'Admin',
    teacher: 'Teacher',
    staff: 'Staff',
    accountant: 'Accountant',
    student: 'Student',
  };
  const bn: Record<UserRole, string> = {
    headteacher: 'প্রধান শিক্ষক',
    assistant_headteacher: 'সহকারী প্রধান শিক্ষক',
    admin: 'অ্যাডমিন',
    teacher: 'শিক্ষক',
    staff: 'কর্মচারী',
    accountant: 'হিসাবরক্ষক',
    student: 'শিক্ষার্থী',
  };
  return lang === 'bn' ? bn[role] || en[role] : en[role];
}

export function formatDateDMYDash(
  input?: string | Date | Timestamp | null,
  lang: 'en' | 'bn' = 'en',
  emptyFallback = '—'
): string {
  const slashFmt = formatDateDMY(input, lang, emptyFallback);
  if (!slashFmt || slashFmt === emptyFallback) return emptyFallback;
  return slashFmt.replace(/\//g, '-');
}

export function canAccessShortcut(role: UserRole, shortcutId: string): boolean {
  const matrix: Record<UserRole, string[]> = {
    headteacher: [
      'notices',
      'students',
      'staff',
      'admission',
      'admit_card',
      'exam_routine',
      'results',
      'economic_account',
      'qr_scanner',
      'certificates',
      'leaves',
      'govt_holidays',
    ],
    assistant_headteacher: [
      'notices',
      'students',
      'staff',
      'admission',
      'admit_card',
      'exam_routine',
      'results',
      'qr_scanner',
      'certificates',
      'leaves',
      'govt_holidays',
    ],
    admin: [
      'notices',
      'students',
      'staff',
      'admission',
      'admit_card',
      'exam_routine',
      'results',
      'economic_account',
      'qr_scanner',
      'certificates',
      'leaves',
      'govt_holidays',
    ],
    teacher: [
      'notices',
      'students',
      'staff',
      'admission',
      'admit_card',
      'exam_routine',
      'results',
      'qr_scanner',
      'certificates',
      'leaves',
      'govt_holidays',
    ],
    staff: ['notices', 'students', 'admit_card', 'exam_routine', 'qr_scanner', 'leaves', 'govt_holidays'],
    accountant: ['notices', 'students', 'qr_scanner', 'leaves', 'govt_holidays'],
    student: ['notices', 'admission', 'admit_card', 'exam_routine', 'results', 'certificates', 'govt_holidays'],
  };
  return (matrix[role] || []).includes(shortcutId);
}

export function getUiText(lang: 'en' | 'bn') {
  if (lang === 'bn') {
    return {
      schoolShort: 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
      home: 'হোম',
      attendance: 'উপস্থিতি',
      qrScanner: 'কিউআর স্ক্যানার',
      notices: 'নোটিশ',
      notifications: 'বিজ্ঞপ্তি',
      menu: 'মেনু',
      searchPlaceholder: 'শিক্ষার্থী, শিক্ষক, রোল, অভিভাবক বা মোবাইল খুঁজুন...',
      allShortcuts: 'সব শর্টকাট',
      settingsPrivacy: 'সেটিংস ও প্রাইভেসি',
      seeProfile: 'আপনার প্রোফাইল দেখুন',
      logOut: 'লগ আউট',
      logInRegister: 'লগ ইন / রেজিস্টার',
      totalStudents: 'মোট শিক্ষার্থী',
      totalTeachers: 'মোট শিক্ষক',
      presentToday: 'আজ উপস্থিত',
      pendingApprovals: 'অপেক্ষমাণ অনুমোদন',
      recentNotices: 'সাম্প্রতিক স্কুল নোটিশ ও কার্যক্রম',
      takeAttendance: 'উপস্থিতি নিন',
      postNotice: 'নোটিশ প্রকাশ',
      collectFee: 'ফি সংগ্রহ',
      admitCard: 'প্রবেশপত্র',
    };
  }
  return {
    schoolShort: 'Council Collegiate School & College',
    home: 'Home',
    attendance: 'Attendance',
    qrScanner: 'QR Scanner',
    notices: 'Notices',
    notifications: 'Notifications',
    menu: 'Menu',
    searchPlaceholder: 'Search students, teachers, roll, guardian, or mobile...',
    allShortcuts: 'All shortcuts',
    settingsPrivacy: 'Settings & Privacy',
    seeProfile: 'See your profile',
    logOut: 'Log Out',
    logInRegister: 'Log In / Register',
    totalStudents: 'Total Students',
    totalTeachers: 'Total Teachers',
    presentToday: 'Present Today',
    pendingApprovals: 'Pending Approvals',
    recentNotices: 'Recent School Notices & Activity',
    takeAttendance: 'Take Attendance',
    postNotice: 'Post Notice',
    collectFee: 'Collect Fee',
    admitCard: 'Admit Card',
  };
}

export interface StudentFeeBreakdownItem {
  id: string;
  label: string;
  labelBn?: string;
  detail: string;
  payable: number;
  paid: number;
  due: number;
  status: 'paid' | 'partial' | 'due';
}

export interface MonthFeeRow {
  monthIndex: number; // 1..12
  monthNameEn: string;
  monthNameBn: string;
  payable: number;
  paid: number;
  due: number;
  status: 'paid' | 'partial' | 'unpaid' | 'not_set';
  period: 'past' | 'current' | 'upcoming';
}

export interface StudentDueLineItem {
  id: string;
  category: 'month' | 'exam' | 'admission' | 'session' | 'others' | 'extra_due';
  labelEn: string;
  labelBn: string;
  payable: number;
  paid: number;
  due: number;
}

export interface StudentExtraDueRow {
  id: string;
  note: string;
  educationYear: string;
  amount: number;
  paid: number;
  due: number;
  status: 'paid' | 'partial' | 'due';
  addedByName?: string;
  addedAt: string;
}

export interface PresentMonthFeeStatus {
  monthIndex: number;
  year: string;
  monthNameEn: string;
  monthNameBn: string;
  payable: number;
  paid: number;
  due: number;
  status: 'paid' | 'partial' | 'unpaid' | 'not_set';
  isCurrentYear: boolean;
}

export interface StudentFeeSummary {
  educationYear: string;
  isManualDueOnlyYear: boolean;
  carriedForward2026Due: number;
  due2026: number;
  currentYearFeeTotal: number;
  monthlyRate: number;
  classDefaultMonthlyFee: number;
  applicableMonthlyFee: number;
  isMonthlyFeeConfigured: boolean;
  isFeeConfigured: boolean;
  hasCustomMonthlyFee: boolean;
  monthlyDiscountType: 'none' | 'fixed' | 'percent';
  monthlyDiscountValue: number;
  monthlyDiscountAmount: number;
  monthlyDiscountNote: string;
  annualDiscountTotal: number;
  classDefaultAdmissionFee: number;
  hasCustomAdmissionFee: boolean;
  isNewAdmission: boolean;
  includeAdmissionFee: boolean;
  admissionFeeApplied: number;
  examRate: number;
  startMonthIndex: number;
  endMonthIndex: number;
  elapsedMonths: number;
  billableMonthsInYear: number;
  isFrozenByLeft: boolean;
  frozenLeftDate?: string;
  classFeeStructure: ClassFeeStructure;
  yearlyTotal: number;
  totalPayable: number;
  accruedPayable: number;
  accruedDueAmount: number;
  advanceAmount: number;
  balanceStatus: 'due' | 'paid' | 'advance' | 'not_set' | 'no_due_added';
  totalPaid: number;
  totalDue: number;
  remainingYearlyBalance: number;
  previousDuesTotal: number;
  previousDueItems: StudentDueLineItem[];
  extraDuesTotal: number;
  extraDuesPaid: number;
  extraDuesDue: number;
  extraDueRows: StudentExtraDueRow[];
  presentMonth: PresentMonthFeeStatus;
  monthlyLedger: MonthFeeRow[];
  examFeeRows: Array<{
    key: ExamFeeKey;
    labelEn: string;
    labelBn: string;
    payable: number;
    paid: number;
    due: number;
    status: 'paid' | 'partial' | 'due';
  }>;
  otherFeeRows: Array<{
    id: 'admission' | 'session' | 'others';
    labelEn: string;
    labelBn: string;
    payable: number;
    paid: number;
    due: number;
    status: 'paid' | 'partial' | 'due';
  }>;
  receiptCount: number;
  items: StudentFeeBreakdownItem[];
}

function clampFeeAmount(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return Math.max(0, Math.round(fallback));
  return Math.max(0, Math.min(1000000, Math.round(n)));
}

export function createDefaultClassFeeStructure(
  fallbackSettings?: Pick<SchoolSettings, 'defaultMonthlyFee' | 'defaultExamFee'>
): ClassFeeStructure {
  return {
    monthlyFee: clampFeeAmount(fallbackSettings?.defaultMonthlyFee, 0),
    admissionFee: 0,
    examFees: {
      first_terminal: 0,
      second_terminal: 0,
      pre_test: 0,
      annual: clampFeeAmount(fallbackSettings?.defaultExamFee, 0),
    },
    sessionFee: 0,
    othersFee: 0,
  };
}

export function normalizeFeeStructure(
  input?: unknown,
  fallbackSettings?: Pick<SchoolSettings, 'defaultMonthlyFee' | 'defaultExamFee'>
): FeeStructureByYear {
  const result: FeeStructureByYear = {};
  if (!input || typeof input !== 'object') return result;

  const yearEntries = Object.entries(input as Record<string, unknown>).slice(0, 12);
  for (const [rawYear, rawClasses] of yearEntries) {
    const year = extractEducationYear(rawYear);
    if (!year || !rawClasses || typeof rawClasses !== 'object') continue;
    const yearMap: Record<string, ClassFeeStructure> = {};
    for (const cls of CLASS_LIST) {
      const rawClassObj = (rawClasses as Record<string, unknown>)[cls];
      if (!rawClassObj || typeof rawClassObj !== 'object') continue;
      const obj = rawClassObj as Record<string, unknown>;
      const rawExam = (obj.examFees && typeof obj.examFees === 'object' ? obj.examFees : {}) as Record<
        string,
        unknown
      >;
      yearMap[cls] = {
        monthlyFee: clampFeeAmount(obj.monthlyFee, fallbackSettings?.defaultMonthlyFee ?? 0),
        admissionFee: clampFeeAmount(obj.admissionFee, 0),
        examFees: {
          first_terminal: clampFeeAmount(rawExam.first_terminal, 0),
          second_terminal: clampFeeAmount(rawExam.second_terminal, 0),
          pre_test: clampFeeAmount(rawExam.pre_test, 0),
          annual: clampFeeAmount(rawExam.annual, 0),
        },
        sessionFee: clampFeeAmount(obj.sessionFee, 0),
        othersFee: clampFeeAmount(obj.othersFee, 0),
      };
    }
    if (Object.keys(yearMap).length > 0) {
      result[year] = yearMap;
    }
  }
  return result;
}

export function resolveClassFeeStructure(
  settings: Pick<SchoolSettings, 'defaultMonthlyFee' | 'defaultExamFee' | 'academicSession' | 'feeStructure'>,
  educationYear: string,
  className: string
): ClassFeeStructure {
  const year = extractEducationYear(educationYear || settings.academicSession);
  const normalized = normalizeFeeStructure(settings.feeStructure);
  const saved = normalized[year]?.[className];
  if (saved) return saved;
  // Carry forward the most recently configured class-wise fee structure if the target year isn't configured yet
  const configuredYearsDesc = Object.keys(normalized).sort((a, b) => Number(b) - Number(a));
  for (const fallbackYear of configuredYearsDesc) {
    const classSaved = normalized[fallbackYear]?.[className];
    if (classSaved) return classSaved;
  }
  return createDefaultClassFeeStructure();
}

export function getEducationYearOptions(
  activeSession?: string,
  feeStructure?: FeeStructureByYear,
  extraYears?: Array<string | undefined | null>
): string[] {
  const active = Number(extractEducationYear(activeSession)) || new Date().getFullYear();
  const years = new Set<string>([
    '2025',
    '2026',
    '2027',
    '2028',
    String(active - 1),
    String(active),
    String(active + 1),
    String(active + 2),
  ]);
  if (feeStructure && typeof feeStructure === 'object') {
    for (const key of Object.keys(feeStructure)) {
      const y = extractEducationYear(key);
      if (y) years.add(y);
    }
  }
  if (Array.isArray(extraYears)) {
    for (const raw of extraYears) {
      if (!raw) continue;
      const y = extractEducationYear(raw);
      if (y) years.add(y);
    }
  }
  return Array.from(years).sort((a, b) => Number(a) - Number(b));
}

export function getStudentSessionYear(
  student: Pick<StudentRecord, 'session' | 'admissionYear'>,
  fallbackSession?: string
): string {
  const rawSession = String(student.session || '').trim();
  if (rawSession && !/^(null|undefined|none|n\/a|-)$/i.test(rawSession)) {
    const extracted = extractEducationYear(rawSession);
    if (extracted) return extracted;
  }
  const rawAdmYear = String(student.admissionYear || '').trim();
  if (rawAdmYear && !/^(null|undefined|none|n\/a|-)$/i.test(rawAdmYear)) {
    const extracted = extractEducationYear(rawAdmYear);
    if (extracted) return extracted;
  }
  return extractEducationYear(fallbackSession || '2026') || '2026';
}

export function isStudentEnrolledInYear(
  student: Pick<StudentRecord, 'session' | 'admissionYear'>,
  selectedEducationYear: string,
  fallbackSession?: string
): boolean {
  const target = extractEducationYear(selectedEducationYear);
  if (!target) return true;
  const rawSession = String(student.session || '').trim();
  const hasExplicitSession = Boolean(rawSession && !/^(null|undefined|none|n\/a|-)$/i.test(rawSession));
  // If session is missing/empty, default it to "2026" (or active session) so active students are never hidden when viewing 2026
  if (!hasExplicitSession && target === (extractEducationYear(fallbackSession || '2026') || '2026')) {
    return true;
  }
  const stuYear = getStudentSessionYear(student, fallbackSession);
  return stuYear === target;
}

export function getApplicableMonthlyFee(
  student: Pick<
    StudentRecord,
    | 'className'
    | 'dmfEnabled'
    | 'customMonthlyFee'
    | 'monthlyDiscountType'
    | 'monthlyDiscountValue'
    | 'monthlyDiscountNote'
  >,
  settings: Pick<SchoolSettings, 'defaultMonthlyFee' | 'defaultExamFee' | 'academicSession' | 'feeStructure'>,
  educationYear?: string
): {
  classDefault: number;
  applicable: number;
  hasCustom: boolean;
  discountType: 'none' | 'fixed' | 'percent';
  discountValue: number;
  discountAmount: number;
  discountNote: string;
} {
  const year = extractEducationYear(educationYear || settings.academicSession);
  const clsFee = resolveClassFeeStructure(settings, year, student.className);
  const classDefault = clsFee.monthlyFee;
  const rawType = student.monthlyDiscountType;
  const rawVal = student.monthlyDiscountValue;
  const discountNote = String(student.monthlyDiscountNote || '').trim();

  const hasStructuredDiscount =
    (rawType === 'fixed' || rawType === 'percent') &&
    rawVal !== undefined &&
    rawVal !== null &&
    String(rawVal).trim() !== '' &&
    Number.isFinite(Number(rawVal)) &&
    Number(rawVal) > 0;

  if (hasStructuredDiscount) {
    if (rawType === 'percent') {
      const pct = Math.min(100, Math.max(0, Number(rawVal)));
      const discountAmount = Math.min(classDefault, Math.round((classDefault * pct) / 100));
      const applicable = Math.max(0, classDefault - discountAmount);
      return {
        classDefault,
        applicable,
        hasCustom: discountAmount > 0,
        discountType: 'percent',
        discountValue: pct,
        discountAmount,
        discountNote,
      };
    }
    const fixedAmt = Math.min(classDefault, clampFeeAmount(rawVal, 0));
    const applicable = Math.max(0, classDefault - fixedAmt);
    return {
      classDefault,
      applicable,
      hasCustom: fixedAmt > 0,
      discountType: 'fixed',
      discountValue: fixedAmt,
      discountAmount: fixedAmt,
      discountNote,
    };
  }

  const rawCustom = student.customMonthlyFee;
  const hasCustom =
    rawType !== 'none' &&
    (student.dmfEnabled === undefined || student.dmfEnabled === true) &&
    rawCustom !== undefined &&
    rawCustom !== null &&
    String(rawCustom).trim() !== '' &&
    Number.isFinite(Number(rawCustom)) &&
    Number(rawCustom) >= 0;
  const applicable = hasCustom ? clampFeeAmount(rawCustom, classDefault) : classDefault;
  const legacyDiscountAmount = hasCustom ? Math.max(0, classDefault - applicable) : 0;
  return {
    classDefault,
    applicable,
    hasCustom,
    discountType: legacyDiscountAmount > 0 ? 'fixed' : 'none',
    discountValue: legacyDiscountAmount,
    discountAmount: legacyDiscountAmount,
    discountNote,
  };
}

export function getApplicableAdmissionFee(
  student: Pick<StudentRecord, 'className' | 'dafEnabled' | 'customAdmissionFee'>,
  settings: Pick<SchoolSettings, 'defaultMonthlyFee' | 'defaultExamFee' | 'academicSession' | 'feeStructure'>,
  educationYear?: string
): { classDefault: number; applicable: number; hasCustom: boolean } {
  const year = extractEducationYear(educationYear || settings.academicSession);
  const clsFee = resolveClassFeeStructure(settings, year, student.className);
  const classDefault = clsFee.admissionFee;
  const rawCustom = student.customAdmissionFee;
  const hasCustom =
    (student.dafEnabled === undefined || student.dafEnabled === true) &&
    rawCustom !== undefined &&
    rawCustom !== null &&
    String(rawCustom).trim() !== '' &&
    Number.isFinite(Number(rawCustom)) &&
    Number(rawCustom) >= 0;
  const applicable = hasCustom ? clampFeeAmount(rawCustom, classDefault) : classDefault;
  return { classDefault, applicable, hasCustom };
}

export function isNewAdmissionForEducationYear(
  student: Pick<
    StudentRecord,
    'status' | 'session' | 'admissionType' | 'admissionYear' | 'includeAdmissionFee'
  >,
  educationYear: string
): boolean {
  // Promoted and alumni students are NEVER charged Admission Fee
  if (student.status === 'promoted' || student.status === 'alumni') return false;
  // Must be explicitly marked as New Admission (or legacy includeAdmissionFee === true)
  const isMarkedNew =
    student.admissionType === 'new_admission' ||
    (student.admissionType === undefined && student.includeAdmissionFee === true);
  if (!isMarkedNew) return false;
  const targetYear = extractEducationYear(educationYear);
  const studentAdmYear = extractEducationYear(
    student.admissionYear || student.session || targetYear
  );
  return studentAdmYear === targetYear;
}

export function getClassYearlyFeeTotal(
  clsFee: ClassFeeStructure,
  monthlyFeeOverride?: number | null,
  includeAdmission = false
): number {
  const monthly =
    monthlyFeeOverride !== undefined &&
    monthlyFeeOverride !== null &&
    Number.isFinite(Number(monthlyFeeOverride)) &&
    Number(monthlyFeeOverride) >= 0
      ? clampFeeAmount(monthlyFeeOverride)
      : clsFee.monthlyFee;
  return (
    monthly * 12 +
    clsFee.examFees.first_terminal +
    clsFee.examFees.second_terminal +
    clsFee.examFees.pre_test +
    clsFee.examFees.annual +
    clsFee.sessionFee +
    clsFee.othersFee +
    (includeAdmission ? clsFee.admissionFee : 0)
  );
}

function parseMonthIndexFromLabel(monthStr?: string): number | null {
  const raw = String(monthStr || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  for (const m of CALENDAR_MONTHS) {
    if (
      lower.includes(m.en.toLowerCase()) ||
      raw.includes(m.bn) ||
      new RegExp(`\\b${m.shortEn.toLowerCase()}\\b`).test(lower)
    ) {
      return m.index;
    }
  }
  const isoMatch = raw.match(/\b20\d{2}-(\d{2})\b/);
  if (isoMatch) {
    const idx = parseInt(isoMatch[1], 10);
    if (idx >= 1 && idx <= 12) return idx;
  }
  return null;
}

function matchesEducationYearForReceipt(
  receipt: FeeReceiptRecord,
  educationYear: string,
  activeYear: string
): boolean {
  if (receipt.session && /\b20\d{2}\b/.test(receipt.session)) {
    return extractEducationYear(receipt.session) === educationYear;
  }
  if (receipt.month && /\b20\d{2}\b/.test(receipt.month)) {
    return extractEducationYear(receipt.month) === educationYear;
  }
  if (receipt.createdAt) {
    let dt: Date | null = null;
    if (typeof receipt.createdAt === 'string') {
      dt = new Date(receipt.createdAt);
    } else if (typeof receipt.createdAt === 'object' && 'toDate' in receipt.createdAt && typeof receipt.createdAt.toDate === 'function') {
      dt = receipt.createdAt.toDate();
    }
    if (dt && !Number.isNaN(dt.getTime())) {
      return String(dt.getFullYear()) === educationYear;
    }
  }
  return educationYear === activeYear;
}

export function findLinkedStudentsForProfile(
  profile:
    | Pick<
        UserProfile,
        | 'uid'
        | 'id'
        | 'linkedStudentId'
        | 'normalizedPhone'
        | 'phoneCode'
        | 'phoneNumber'
        | 'studentClass'
        | 'studentRoll'
        | 'fullName'
      >
    | Partial<UserProfile>
    | null,
  students: StudentRecord[]
): StudentRecord[] {
  if (!profile || students.length === 0) return [];

  // Strict 1:1 studentId link ONLY — NEVER match by phone number, guardian phone, or name
  // so siblings sharing a guardian phone can never overwrite or mix each other's profiles.
  const linkedId = String(profile.linkedStudentId || '').trim();
  if (linkedId) {
    const exact = students.find((s) => s.id === linkedId);
    if (exact) return [exact];
  }

  const uid = String(profile.uid || profile.id || '').trim();
  if (uid.startsWith('usr_stu_')) {
    const exactByUid = students.find(
      (s) => `usr_stu_${String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}` === uid
    );
    if (exactByUid) return [exactByUid];
  }

  return [];
}

export function calculateStudentFeeSummary(
  student: Pick<
    StudentRecord,
    | 'id'
    | 'className'
    | 'session'
    | 'status'
    | 'leftDate'
    | 'admissionType'
    | 'admissionYear'
    | 'dafEnabled'
    | 'customAdmissionFee'
    | 'dmfEnabled'
    | 'customMonthlyFee'
    | 'monthlyDiscountType'
    | 'monthlyDiscountValue'
    | 'monthlyDiscountNote'
    | 'includeAdmissionFee'
    | 'extraDues'
  >,
  allFees: FeeReceiptRecord[],
  settings: Pick<SchoolSettings, 'defaultMonthlyFee' | 'defaultExamFee' | 'academicSession' | 'feeStructure'>,
  targetYear?: string
): StudentFeeSummary {
  const activeYear = extractEducationYear(settings.academicSession);
  const educationYear = extractEducationYear(targetYear || student.session || settings.academicSession);
  const eduYearNum = Number(educationYear) || new Date().getFullYear();

  const now = new Date();
  const currentCalYear = now.getFullYear();
  const currentCalMonth = Math.max(1, Math.min(12, now.getMonth() + 1));

  // If student left school, freeze automatic monthly tuition accrual from their Leaving Date month onward
  const isFrozenByLeft = student.status === 'left';
  let frozenLeftYear = currentCalYear;
  let frozenLeftMonth = currentCalMonth;
  let normalizedLeftDate = '';
  if (isFrozenByLeft) {
    const rawLeft = String(student.leftDate || '').trim();
    if (/^\d{4}-(0[1-9]|1[0-2])/.test(rawLeft)) {
      frozenLeftYear = Number(rawLeft.slice(0, 4));
      frozenLeftMonth = Math.max(1, Math.min(12, Number(rawLeft.slice(5, 7))));
      normalizedLeftDate = rawLeft.slice(0, 10);
    } else {
      normalizedLeftDate = `${currentCalYear}-${String(currentCalMonth).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
  }

  // Never backfill tuition or fees into academic years earlier than the student's enrolled Education Year
  const studentStartYearRaw = student.admissionYear || student.session;
  const studentStartYearNum = studentStartYearRaw
    ? Number(extractEducationYear(studentStartYearRaw)) || 0
    : 0;
  const isBeforeEnrollmentYear = studentStartYearNum > 0 && eduYearNum < studentStartYearNum;

  const isPastYear = eduYearNum < currentCalYear;
  const isCurrentYear = eduYearNum === currentCalYear;
  // Academic Year Rule:
  // - Year 2026 (and earlier): Manual Added Due Only — NO automatic monthly tuition accrual.
  // - Year 2027 onward: Automatic Monthly Fee through December (Jan–Dec = up to 12 months × rate)
  //   plus applicable Exam/Session/Admission fees and carried-forward unpaid 2026 Due balance.
  const isManualDueOnlyYear = eduYearNum <= 2026;
  const startMonthIndex = 1;
  const endMonthIndex =
    isManualDueOnlyYear || isBeforeEnrollmentYear
      ? 0
      : isFrozenByLeft
        ? eduYearNum < frozenLeftYear
          ? 12
          : eduYearNum === frozenLeftYear
            ? frozenLeftMonth
            : 0
        : 12;
  const billableMonthsInYear =
    endMonthIndex >= startMonthIndex ? endMonthIndex - startMonthIndex + 1 : 0;
  const elapsedMonths = billableMonthsInYear;
  const presentMonthIndex = isFrozenByLeft
    ? Math.max(1, Math.min(12, billableMonthsInYear || 1))
    : isCurrentYear
      ? currentCalMonth
      : isPastYear
        ? 12
        : 1;
  const isAfterLeftYear = isFrozenByLeft && eduYearNum > frozenLeftYear;
  const isNonBillableYear = isManualDueOnlyYear || isAfterLeftYear || isBeforeEnrollmentYear;

  const classFeeStructure = resolveClassFeeStructure(settings, educationYear, student.className);
  const {
    classDefault: rawClassDefault,
    applicable: rawApplicableMonthlyFee,
    hasCustom: hasCustomMonthlyFee,
    discountType: monthlyDiscountType,
    discountValue: monthlyDiscountValue,
    discountAmount: monthlyDiscountAmount,
    discountNote: monthlyDiscountNote,
  } = getApplicableMonthlyFee(student, settings, educationYear);
  const classDefault = isManualDueOnlyYear ? 0 : rawClassDefault;
  const applicableMonthlyFee = isManualDueOnlyYear ? 0 : rawApplicableMonthlyFee;

  const studentReceipts = allFees.filter(
    (f) => f.studentId === student.id && matchesEducationYearForReceipt(f, educationYear, activeYear)
  );

  // Month-by-month paid buckets (1..12)
  const monthPaidMap: Record<number, number> = {};
  for (let m = 1; m <= 12; m++) monthPaidMap[m] = 0;
  let unallocatedMonthlyPool = 0;

  // Exam paid buckets
  const examPaidMap: Record<ExamFeeKey, number> = {
    first_terminal: 0,
    second_terminal: 0,
    pre_test: 0,
    annual: 0,
  };
  let unallocatedExamPool = 0;

  let paidAdmission = 0;
  let paidSession = 0;
  let paidOthers = 0;
  let paidExtraDuesPool = 0;
  let totalPaid = 0;
  let totalWaiverCredit = 0;

  const getReceiptWaiverCredit = (r: FeeReceiptRecord): number => {
    const disc = Math.max(0, Math.round(Number(r.discountApplied) || 0));
    if (disc <= 0) return 0;
    const note = String(r.discountNote || '').toLowerCase();
    if (note.includes('monthly discount') || note.includes('admission fee discount (daf)')) {
      return 0;
    }
    return disc;
  };

  for (const r of studentReceipts) {
    const amt = Math.max(0, Number(r.amount) || 0);
    const waiver = getReceiptWaiverCredit(r);
    const settledAmt = amt + waiver;
    if (settledAmt <= 0) continue;
    totalPaid += amt;
    totalWaiverCredit += waiver;
    const kind = (r.feeType || '').toLowerCase();

    if (
      kind.includes('previous / extra due') ||
      kind.includes('extra due') ||
      kind.includes('previous due') ||
      kind.includes('due payment') ||
      kind.includes('added due') ||
      kind.includes('বকেয়া')
    ) {
      paidExtraDuesPool += settledAmt;
    } else if (kind.includes('monthly') || kind.includes('tuition') || kind.includes('মাসিক')) {
      const explicitMonth = parseMonthIndexFromLabel(r.month);
      if (explicitMonth !== null) {
        const cap =
          applicableMonthlyFee > 0
            ? Math.max(0, applicableMonthlyFee - monthPaidMap[explicitMonth])
            : settledAmt;
        const direct = applicableMonthlyFee > 0 ? Math.min(settledAmt, cap) : settledAmt;
        monthPaidMap[explicitMonth] += direct;
        const overflow = settledAmt - direct;
        if (overflow > 0) unallocatedMonthlyPool += overflow;
      } else {
        unallocatedMonthlyPool += settledAmt;
      }
    } else if (kind.includes('first terminal') || kind.includes('1st terminal') || kind.includes('প্রথম সাময়িক')) {
      examPaidMap.first_terminal += settledAmt;
    } else if (kind.includes('second terminal') || kind.includes('2nd terminal') || kind.includes('দ্বিতীয় সাময়িক')) {
      examPaidMap.second_terminal += settledAmt;
    } else if (
      kind.includes('pre-annual') ||
      kind.includes('pre annual') ||
      kind.includes('pre-test') ||
      kind.includes('pre test') ||
      kind.includes('প্রাক')
    ) {
      examPaidMap.pre_test += settledAmt;
    } else if (kind.includes('annual') || kind.includes('final') || kind.includes('বার্ষিক')) {
      examPaidMap.annual += settledAmt;
    } else if (kind.includes('exam') || kind.includes('পরীক্ষা')) {
      unallocatedExamPool += settledAmt;
    } else if (kind.includes('admission') || kind.includes('ভর্তি')) {
      paidAdmission += settledAmt;
    } else if (kind.includes('session') || kind.includes('সেশন')) {
      paidSession += settledAmt;
    } else {
      paidOthers += settledAmt;
    }
  }
  const totalCredited = totalPaid + totalWaiverCredit;

  // Distribute unallocated monthly tuition FIFO across Month 1..12
  if (unallocatedMonthlyPool > 0) {
    for (let m = 1; m <= 12 && unallocatedMonthlyPool > 0; m++) {
      const remainingNeed = Math.max(0, applicableMonthlyFee - monthPaidMap[m]);
      if (remainingNeed > 0) {
        const take = Math.min(unallocatedMonthlyPool, remainingNeed);
        monthPaidMap[m] += take;
        unallocatedMonthlyPool -= take;
      }
    }
    // Any remaining advance beyond 12 months stays counted in totalPaid and current month
    if (unallocatedMonthlyPool > 0) {
      monthPaidMap[presentMonthIndex] += unallocatedMonthlyPool;
      unallocatedMonthlyPool = 0;
    }
  }

  // Distribute generic exam payments FIFO across configured exam fees
  if (unallocatedExamPool > 0) {
    for (const ex of EXAM_FEE_OPTIONS) {
      if (unallocatedExamPool <= 0) break;
      const target = classFeeStructure.examFees[ex.key];
      const need = Math.max(0, target - examPaidMap[ex.key]);
      if (need > 0) {
        const take = Math.min(unallocatedExamPool, need);
        examPaidMap[ex.key] += take;
        unallocatedExamPool -= take;
      }
    }
    if (unallocatedExamPool > 0) {
      examPaidMap.annual += unallocatedExamPool;
      unallocatedExamPool = 0;
    }
  }

  // Admission Fee applies to students enrolled in this Education Year (or with explicit DAF set)
  const {
    classDefault: classDefaultAdmissionFee,
    applicable: applicableAdmissionFee,
    hasCustom: hasCustomAdmissionFee,
  } = getApplicableAdmissionFee(student, settings, educationYear);
  const isNewAdmission = !isNonBillableYear && isNewAdmissionForEducationYear(student, educationYear);
  const includeAdmissionFee = isNewAdmission;
  const admissionFeeApplied = isNewAdmission ? applicableAdmissionFee : 0;

  // Build 12-month ledger (January through December; 2026 manual-due-only year, pre-enrollment years, or months after Left Date have payable = 0)
  const monthlyLedger: MonthFeeRow[] = CALENDAR_MONTHS.map((m) => {
    const isMonthFrozen =
      isManualDueOnlyYear ||
      isBeforeEnrollmentYear ||
      m.index < startMonthIndex ||
      (isFrozenByLeft && m.index > endMonthIndex);
    const payable = isMonthFrozen ? 0 : applicableMonthlyFee;
    const paid = Math.min(payable > 0 ? payable : monthPaidMap[m.index], monthPaidMap[m.index]);
    const due = Math.max(0, payable - paid);
    const period: MonthFeeRow['period'] = isMonthFrozen
      ? 'upcoming'
      : isPastYear
        ? 'past'
        : isCurrentYear
          ? m.index < currentCalMonth
            ? 'past'
            : m.index === currentCalMonth
              ? 'current'
              : 'upcoming'
          : 'upcoming';
    const status: MonthFeeRow['status'] =
      payable === 0
        ? paid > 0
          ? 'paid'
          : 'not_set'
        : due === 0
          ? 'paid'
          : paid > 0
            ? 'partial'
            : 'unpaid';
    return {
      monthIndex: m.index,
      monthNameEn: m.en,
      monthNameBn: m.bn,
      payable,
      paid,
      due,
      status,
      period,
    };
  });

  // Present month breakdown
  const currentMonthDef = CALENDAR_MONTHS[presentMonthIndex - 1] || CALENDAR_MONTHS[0];
  const presentRow = monthlyLedger[presentMonthIndex - 1] || monthlyLedger[0];
  const presentMonth: PresentMonthFeeStatus = {
    monthIndex: currentMonthDef.index,
    year: educationYear,
    monthNameEn: currentMonthDef.en,
    monthNameBn: currentMonthDef.bn,
    payable: presentRow.payable,
    paid: presentRow.paid,
    due: presentRow.due,
    status: presentRow.status,
    isCurrentYear,
  };

  // Exam fee rows
  const examFeeRows = EXAM_FEE_OPTIONS.map((ex) => {
    const configured = isNonBillableYear ? 0 : classFeeStructure.examFees[ex.key];
    const paid = examPaidMap[ex.key];
    const payable = Math.max(configured, paid);
    const due = Math.max(0, configured - paid);
    const status: 'paid' | 'partial' | 'due' =
      configured === 0 && paid === 0 ? 'paid' : due === 0 ? 'paid' : paid > 0 ? 'partial' : 'due';
    return {
      key: ex.key,
      labelEn: ex.nameEn,
      labelBn: ex.nameBn,
      payable,
      paid,
      due,
      status,
    };
  });

  // Other fee rows (Admission ONLY for New Admission, Session, Others)
  const admissionPayable = isNewAdmission ? Math.max(admissionFeeApplied, paidAdmission) : 0;
  const admissionDue = isNewAdmission ? Math.max(0, admissionFeeApplied - paidAdmission) : 0;
  const configuredSessionFee = isNonBillableYear ? 0 : classFeeStructure.sessionFee;
  const configuredOthersFee = isNonBillableYear ? 0 : classFeeStructure.othersFee;
  const sessionPayable = Math.max(configuredSessionFee, paidSession);
  const sessionDue = Math.max(0, configuredSessionFee - paidSession);
  const othersPayable = Math.max(configuredOthersFee, paidOthers);
  const othersDue = Math.max(0, configuredOthersFee - paidOthers);

  const otherFeeRows: StudentFeeSummary['otherFeeRows'] = [
    ...(isNewAdmission
      ? [
          {
            id: 'admission' as const,
            labelEn: hasCustomAdmissionFee ? 'Admission Fee (DAF Discounted)' : 'Admission Fee',
            labelBn: hasCustomAdmissionFee ? 'ভর্তি ফি (DAF ডিসকাউন্ট)' : 'ভর্তি ফি',
            payable: admissionPayable,
            paid: paidAdmission,
            due: admissionDue,
            status: (admissionDue === 0 ? 'paid' : paidAdmission > 0 ? 'partial' : 'due') as 'paid' | 'partial' | 'due',
          },
        ]
      : []),
    ...(sessionPayable > 0
      ? [
          {
            id: 'session' as const,
            labelEn: 'Session Fee',
            labelBn: 'সেশন ফি',
            payable: sessionPayable,
            paid: paidSession,
            due: sessionDue,
            status: (sessionDue === 0 ? 'paid' : paidSession > 0 ? 'partial' : 'due') as 'paid' | 'partial' | 'due',
          },
        ]
      : []),
    ...(othersPayable > 0
      ? [
          {
            id: 'others' as const,
            labelEn: 'Others Fee',
            labelBn: 'অন্যান্য ফি',
            payable: othersPayable,
            paid: paidOthers,
            due: othersDue,
            status: (othersDue === 0 ? 'paid' : paidOthers > 0 ? 'partial' : 'due') as 'paid' | 'partial' | 'due',
          },
        ]
      : []),
  ];

  // Build Previous Dues list (unpaid past months + unpaid arrived exam/admission/session/others fees)
  const previousDueItems: StudentDueLineItem[] = [];
  for (const row of monthlyLedger) {
    if (row.period === 'past' && row.due > 0) {
      previousDueItems.push({
        id: `month-${row.monthIndex}`,
        category: 'month',
        labelEn: `${row.monthNameEn} ${educationYear} Monthly Fee`,
        labelBn: `${row.monthNameBn} ${toBanglaDigits(educationYear)} মাসিক বেতন`,
        payable: row.payable,
        paid: row.paid,
        due: row.due,
      });
    }
  }

  if (includeAdmissionFee && admissionDue > 0 && (isPastYear || isCurrentYear)) {
    previousDueItems.push({
      id: 'admission',
      category: 'admission',
      labelEn: hasCustomAdmissionFee ? 'Admission Fee (DAF)' : 'Admission Fee',
      labelBn: hasCustomAdmissionFee ? 'ভর্তি ফি (DAF)' : 'ভর্তি ফি',
      payable: admissionFeeApplied,
      paid: paidAdmission,
      due: admissionDue,
    });
  }
  if (sessionDue > 0 && (isPastYear || isCurrentYear)) {
    previousDueItems.push({
      id: 'session',
      category: 'session',
      labelEn: 'Session Fee',
      labelBn: 'সেশন ফি',
      payable: classFeeStructure.sessionFee,
      paid: paidSession,
      due: sessionDue,
    });
  }
  for (const ex of EXAM_FEE_OPTIONS) {
    const exRow = examFeeRows.find((r) => r.key === ex.key);
    if (!exRow || exRow.due <= 0) continue;
    const isDueBySchedule = isPastYear || (isCurrentYear && currentCalMonth >= ex.dueMonth);
    if (isDueBySchedule) {
      previousDueItems.push({
        id: `exam-${ex.key}`,
        category: 'exam',
        labelEn: `${ex.nameEn} Fee`,
        labelBn: `${ex.nameBn} ফি`,
        payable: classFeeStructure.examFees[ex.key],
        paid: exRow.paid,
        due: exRow.due,
      });
    }
  }
  if (othersDue > 0 && (isPastYear || isCurrentYear)) {
    previousDueItems.push({
      id: 'others',
      category: 'others',
      labelEn: 'Others Fee',
      labelBn: 'অন্যান্য ফি',
      payable: classFeeStructure.othersFee,
      paid: paidOthers,
      due: othersDue,
    });
  }

  // Manual Previous / Extra Due Fee items added by Headteacher
  const matchingExtraDues = (Array.isArray(student.extraDues) ? student.extraDues : []).filter((d) => {
    if (!d || typeof d !== 'object') return false;
    const amt = Math.max(0, Math.round(Number(d.amount) || 0));
    if (amt <= 0) return false;
    if (!d.educationYear) return true;
    return extractEducationYear(d.educationYear) === educationYear;
  });

  // In 2026 (Manual Added Due Only year), ALL 2026 receipts (paid + waiver) settle the 2026 manually added due balance.
  let remainingExtraPaidPool = isManualDueOnlyYear ? totalCredited : paidExtraDuesPool;
  const extraDueRows: StudentExtraDueRow[] = matchingExtraDues.map((d) => {
    const amount = Math.max(0, Math.round(Number(d.amount) || 0));
    const paid = Math.min(amount, remainingExtraPaidPool);
    remainingExtraPaidPool = Math.max(0, remainingExtraPaidPool - paid);
    const due = Math.max(0, amount - paid);
    const status: StudentExtraDueRow['status'] = due === 0 ? 'paid' : paid > 0 ? 'partial' : 'due';
    return {
      id: d.id,
      note: String(d.note || 'Previous / Extra Due').trim(),
      educationYear: extractEducationYear(d.educationYear || educationYear),
      amount,
      paid,
      due,
      status,
      addedByName: d.addedByName,
      addedAt: d.addedAt || '',
    };
  });

  const extraDuesTotal = extraDueRows.reduce((s, r) => s + r.amount, 0);
  const extraDuesPaid = extraDueRows.reduce((s, r) => s + r.paid, 0);
  const extraDuesDue = extraDueRows.reduce((s, r) => s + r.due, 0);

  // Starting from January 2027 (Education Year 2027 and onward), automatically carry forward any unpaid 2026 due balance
  const carriedForward2026Due = (() => {
    if (eduYearNum < 2027) return 0;
    const dues2026 = (Array.isArray(student.extraDues) ? student.extraDues : [])
      .filter((d) => {
        if (!d || typeof d !== 'object') return false;
        const amt = Math.max(0, Math.round(Number(d.amount) || 0));
        if (amt <= 0) return false;
        return d.educationYear ? extractEducationYear(d.educationYear) === '2026' : false;
      })
      .reduce((sum, d) => sum + Math.max(0, Math.round(Number(d.amount) || 0)), 0);
    if (dues2026 <= 0) return 0;
    const settled2026 = allFees
      .filter(
        (f) => f.studentId === student.id && matchesEducationYearForReceipt(f, '2026', activeYear)
      )
      .reduce(
        (sum, f) => sum + Math.max(0, Number(f.amount) || 0) + getReceiptWaiverCredit(f),
        0
      );
    let unpaid2026 = Math.max(0, dues2026 - settled2026);
    if (unpaid2026 > 0 && eduYearNum > 2027) {
      // Deduct any explicit 2026 carry-forward payments recorded in intervening years (2027 .. targetYear-1)
      const interveningCarrySettled = allFees
        .filter((f) => {
          if (f.studentId !== student.id) return false;
          const yr = Number(extractEducationYear(f.session || activeYear)) || 0;
          if (yr < 2027 || yr >= eduYearNum) return false;
          const desc = `${f.feeType || ''} ${f.month || ''} ${f.notes || ''}`.toLowerCase();
          return desc.includes('2026') || desc.includes('previous') || desc.includes('extra due');
        })
        .reduce(
          (sum, f) => sum + Math.max(0, Number(f.amount) || 0) + getReceiptWaiverCredit(f),
          0
        );
      unpaid2026 = Math.max(0, unpaid2026 - interveningCarrySettled);
    }
    return unpaid2026;
  })();

  if (carriedForward2026Due > 0) {
    const paidTowardsCarry = Math.min(carriedForward2026Due, remainingExtraPaidPool);
    remainingExtraPaidPool = Math.max(0, remainingExtraPaidPool - paidTowardsCarry);
    const carryDueRemaining = Math.max(0, carriedForward2026Due - paidTowardsCarry);
    if (carryDueRemaining > 0) {
      previousDueItems.push({
        id: 'carried-forward-2026-due',
        category: 'extra_due',
        labelEn: 'Due 2026 (Carried-Forward Balance)',
        labelBn: 'বকেয়া ২০২৬ (Due 2026 জের)',
        payable: carriedForward2026Due,
        paid: paidTowardsCarry,
        due: carryDueRemaining,
      });
    }
  }

  for (const exDue of extraDueRows) {
    if (exDue.due > 0) {
      previousDueItems.push({
        id: `extra-due-${exDue.id}`,
        category: 'extra_due',
        labelEn: `Previous / Extra Due: ${exDue.note}`,
        labelBn: `পূর্ববর্তী / বকেয়া ফি: ${exDue.note}`,
        payable: exDue.amount,
        paid: exDue.paid,
        due: exDue.due,
      });
    }
  }

  const previousDuesTotal = previousDueItems.reduce((sum, item) => sum + item.due, 0);

  // Full Education Year Total:
  // - 2026 (Manual Added Due Only): strictly equals manually added due entries for 2026 (zero automatic monthly/exam/session/admission).
  // - 2027 onward: January–December monthly tuition + applicable exams, session, admission, others, added dues & carried-forward 2026 due.
  const effectiveExamTotal = isNonBillableYear
    ? 0
    : EXAM_FEE_OPTIONS.reduce((sum, ex) => {
        if (isFrozenByLeft && ex.dueMonth > billableMonthsInYear) return sum;
        return sum + classFeeStructure.examFees[ex.key];
      }, 0);
  const effectiveSessionFee = isNonBillableYear ? 0 : classFeeStructure.sessionFee;
  const effectiveOthersFee = isNonBillableYear ? 0 : classFeeStructure.othersFee;

  const yearlyTotal = isManualDueOnlyYear
    ? extraDuesTotal
    : admissionFeeApplied +
      billableMonthsInYear * applicableMonthlyFee +
      effectiveExamTotal +
      effectiveSessionFee +
      effectiveOthersFee +
      extraDuesTotal +
      carriedForward2026Due;

  const remainingYearlyBalance = Math.max(0, yearlyTotal - totalCredited);

  const accruedMonthlyPayable = isManualDueOnlyYear ? 0 : billableMonthsInYear * applicableMonthlyFee;
  const accruedExamPayable = isManualDueOnlyYear ? 0 : effectiveExamTotal;
  const accruedOneTimePayable = isManualDueOnlyYear
    ? extraDuesTotal
    : (includeAdmissionFee ? admissionFeeApplied : 0) +
      effectiveSessionFee +
      effectiveOthersFee +
      extraDuesTotal +
      carriedForward2026Due;
  const accruedPayable = accruedMonthlyPayable + accruedExamPayable + accruedOneTimePayable;
  const accruedDueAmount = Math.max(0, accruedPayable - totalCredited);
  const advanceAmount = Math.max(
    0,
    totalPaid - Math.max(0, accruedPayable - totalWaiverCredit)
  );
  const isMonthlyFeeConfigured = !isManualDueOnlyYear && applicableMonthlyFee > 0;
  const isFeeConfigured = isManualDueOnlyYear
    ? accruedPayable > 0
    : isMonthlyFeeConfigured || accruedPayable > 0;

  // Strict Academic-Year Balance Status:
  // - 2026 (Manual Added Due Only):
  //     Added Dues === 0 && Total Paid === 0 -> 'no_due_added' ("No Due Added", gray)
  //     Remaining Due > 0                   -> 'due' ("Due: ৳X", red)
  //     Advance > 0                         -> 'advance' ("Advance: ৳X", blue)
  //     Added Dues > 0 && Due === 0         -> 'paid' ("Paid (Clear)", green)
  // - 2027+ (Automatic Monthly Fee Through December):
  //     Unconfigured rate & Payable === 0   -> 'not_set' ("Fee Not Added", amber/gray)
  //     Remaining Due > 0                   -> 'due' ("Due: ৳X", red)
  //     Advance > 0                         -> 'advance' ("Advance: ৳X", blue)
  //     Payable > 0 && Due === 0            -> 'paid' ("Paid (Clear)", green)
  const balanceStatus: StudentFeeSummary['balanceStatus'] = isManualDueOnlyYear
    ? accruedPayable === 0
      ? totalPaid > 0
        ? 'advance'
        : 'no_due_added'
      : accruedDueAmount > 0
        ? 'due'
        : advanceAmount > 0
          ? 'advance'
          : 'paid'
    : accruedPayable === 0 && !isMonthlyFeeConfigured
      ? totalPaid > 0
        ? 'advance'
        : 'not_set'
      : accruedDueAmount > 0
        ? 'due'
        : advanceAmount > 0
          ? 'advance'
          : accruedPayable > 0
            ? 'paid'
            : 'not_set';

  const totalDue = accruedDueAmount;
  const totalExamConfigured = effectiveExamTotal;

  // Backward-compatible summary items list
  const paidMonthlyTotal = monthlyLedger.reduce((s, m) => s + m.paid, 0);
  const monthlyYearlyPayable = billableMonthsInYear * applicableMonthlyFee;
  const monthlyYearlyDue = Math.max(0, monthlyYearlyPayable - paidMonthlyTotal);
  const totalExamPaid = examFeeRows.reduce((s, e) => s + e.paid, 0);
  const totalExamDue = examFeeRows.reduce((s, e) => s + e.due, 0);

  const items: StudentFeeBreakdownItem[] = [
    {
      id: 'tuition',
      label: 'Monthly Fee (12 Months)',
      labelBn: 'মাসিক বেতন (১২ মাস)',
      detail: `12 × ৳${applicableMonthlyFee.toLocaleString()} (${educationYear})`,
      payable: monthlyYearlyPayable,
      paid: paidMonthlyTotal,
      due: monthlyYearlyDue,
      status: monthlyYearlyDue === 0 ? 'paid' : paidMonthlyTotal > 0 ? 'partial' : 'due',
    },
    ...(totalExamConfigured > 0 || totalExamPaid > 0
      ? [
          {
            id: 'exam',
            label: 'Examination Fees (4 Exams)',
            labelBn: 'পরীক্ষার ফি (৪টি পরীক্ষা)',
            detail: `Education Year ${educationYear}`,
            payable: Math.max(totalExamConfigured, totalExamPaid),
            paid: totalExamPaid,
            due: totalExamDue,
            status: (totalExamDue === 0 ? 'paid' : totalExamPaid > 0 ? 'partial' : 'due') as
              | 'paid'
              | 'partial'
              | 'due',
          },
        ]
      : []),
    ...otherFeeRows.map((o) => ({
      id: o.id,
      label: o.labelEn,
      labelBn: o.labelBn,
      detail: `Education Year ${educationYear}`,
      payable: o.payable,
      paid: o.paid,
      due: o.due,
      status: o.status,
    })),
    ...(extraDuesTotal > 0 || paidExtraDuesPool > 0
      ? [
          {
            id: 'extra_due',
            label: 'Previous / Extra Due Fee',
            labelBn: 'পূর্ববর্তী / বকেয়া ফি',
            detail: `${extraDueRows.length} item(s)`,
            payable: Math.max(extraDuesTotal, paidExtraDuesPool),
            paid: extraDuesPaid,
            due: extraDuesDue,
            status: (extraDuesDue === 0 ? 'paid' : extraDuesPaid > 0 ? 'partial' : 'due') as
              | 'paid'
              | 'partial'
              | 'due',
          },
        ]
      : []),
  ];

  const currentYearFeeTotal = isManualDueOnlyYear
    ? extraDuesTotal
    : Math.max(0, yearlyTotal - carriedForward2026Due);
  const due2026 =
    educationYear === '2026'
      ? Math.max(0, Math.round(accruedDueAmount))
      : Math.max(0, Math.round(carriedForward2026Due));

  return {
    educationYear,
    isManualDueOnlyYear,
    carriedForward2026Due,
    due2026,
    currentYearFeeTotal,
    monthlyRate: applicableMonthlyFee,
    classDefaultMonthlyFee: classDefault,
    applicableMonthlyFee,
    isMonthlyFeeConfigured,
    isFeeConfigured,
    hasCustomMonthlyFee,
    monthlyDiscountType,
    monthlyDiscountValue,
    monthlyDiscountAmount,
    monthlyDiscountNote,
    annualDiscountTotal: monthlyDiscountAmount * 12,
    classDefaultAdmissionFee,
    hasCustomAdmissionFee,
    isNewAdmission,
    includeAdmissionFee,
    admissionFeeApplied,
    examRate: totalExamConfigured || Math.max(0, Number(settings.defaultExamFee) || 0),
    startMonthIndex,
    endMonthIndex,
    elapsedMonths,
    billableMonthsInYear,
    isFrozenByLeft,
    ...(normalizedLeftDate ? { frozenLeftDate: normalizedLeftDate } : {}),
    classFeeStructure,
    yearlyTotal,
    totalPayable: yearlyTotal,
    accruedPayable,
    accruedDueAmount,
    advanceAmount,
    balanceStatus,
    totalPaid,
    totalDue,
    remainingYearlyBalance,
    previousDuesTotal,
    previousDueItems,
    extraDuesTotal,
    extraDuesPaid,
    extraDuesDue,
    extraDueRows,
    presentMonth,
    monthlyLedger,
    examFeeRows,
    otherFeeRows,
    receiptCount: studentReceipts.length,
    items,
  };
}

/**
 * Returns true if the student is no longer active on class rosters (Graduated/Alumni or Left School).
 */
export function isInactiveArchivedStudent(
  student?: Pick<StudentRecord, 'status'> | null
): boolean {
  return Boolean(student && (student.status === 'alumni' || student.status === 'left'));
}

/**
 * Checks whether a student with status 'left' still has an unpaid due balance > 0,
 * which blocks Certificate and MarkSheet downloads until their due reaches 0.
 */
export function getLeftStudentUnpaidDueBlock(
  student: StudentRecord | null | undefined,
  allFees: FeeReceiptRecord[],
  settings: Pick<
    SchoolSettings,
    'defaultMonthlyFee' | 'defaultExamFee' | 'academicSession' | 'feeStructure'
  >
): { blocked: boolean; dueAmount: number; leftDate: string } {
  if (!student || student.status !== 'left') {
    return { blocked: false, dueAmount: 0, leftDate: '' };
  }
  const summary = calculateStudentFeeSummary(
    student,
    allFees,
    settings,
    student.session || settings.academicSession
  );
  const dueAmount = Math.max(0, Math.round(summary.accruedDueAmount));
  return {
    blocked: dueAmount > 0,
    dueAmount,
    leftDate: student.leftDate || '',
  };
}

/**
 * Strictly sort student roll numbers numerically in ascending order (1, 2, 3, 10, 11...).
 */
export function compareRollAsc(aRoll?: string | number | null, bRoll?: string | number | null): number {
  const aStr = String(aRoll ?? '').trim();
  const bStr = String(bRoll ?? '').trim();
  const aMatch = aStr.match(/\d+/);
  const bMatch = bStr.match(/\d+/);
  const aNum = aMatch ? parseInt(aMatch[0], 10) : Number.NaN;
  const bNum = bMatch ? parseInt(bMatch[0], 10) : Number.NaN;
  if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aNum !== bNum) {
    return aNum - bNum;
  }
  return aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' });
}

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  return str.replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

export function getLocalizedSchoolName(settings: Pick<SchoolSettings, 'language' | 'schoolName' | 'schoolNameBn'>): string {
  return settings.language === 'bn'
    ? settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'
    : settings.schoolName || 'Council Collegiate School and College';
}

export function isBlockedTabassumName(value?: string | null): boolean {
  const s = String(value || '').trim().toLowerCase();
  if (!s) return false;
  return s.includes('tabassum') || s.includes('তাবাসসুম') || s.includes('তাবাচ্ছুম');
}

export function sanitizeHeadteacherName(
  value?: string | null,
  fallback = 'Md Sohel Rana'
): string {
  const clean = String(value || '').trim();
  if (!clean || isBlockedTabassumName(clean)) return fallback;
  return clean;
}

export function sanitizeHeadteacherNameBn(
  value?: string | null,
  fallback = 'মোঃ সোহেল রানা'
): string {
  const clean = String(value || '').trim();
  if (!clean || isBlockedTabassumName(clean)) return fallback;
  return clean;
}

export function getLocalizedHeadteacherName(
  settings: Pick<SchoolSettings, 'language' | 'headteacherName' | 'headteacherNameBn'>
): string {
  return settings.language === 'bn'
    ? sanitizeHeadteacherNameBn(settings.headteacherNameBn, 'মোঃ সোহেল রানা')
    : sanitizeHeadteacherName(settings.headteacherName, 'Md Sohel Rana');
}

export const OFFICIAL_SCHOOL_ADDRESS = 'Council Bazar, Ranishankail, Thakurgaon';

/**
 * Removes "Rangpur" / "রংপুর" (with surrounding commas or separators) from school branding addresses.
 */
export function stripRangpurFromAddress(value?: string): string {
  return String(value || '')
    .replace(/\s*[,·|–-]?\s*\bRangpur\b(?:\s+Division)?\s*/gi, '')
    .replace(/\s*[,·|–-]?\s*রংপুর(?:\s+বিভাগ)?\s*/g, '')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/(?:^[\s,·|–-]+|[\s,·|–-]+$)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Normalizes any legacy, Dharmagarh, or placeholder school address to the official address:
 * "Council Bazar, Ranishankail, Thakurgaon"
 */
export function normalizeOfficialSchoolAddress(value?: string): string {
  const cleaned = stripRangpurFromAddress(value);
  if (
    !cleaned ||
    /dharmagarh|ধর্মগ|ranisonkail|council\s+road|academic\s+zone/i.test(cleaned)
  ) {
    return OFFICIAL_SCHOOL_ADDRESS;
  }
  return cleaned;
}

export function getOfficialPrintableMeta(settings: SchoolSettings): {
  primaryName: string;
  secondaryName: string;
  addressLine: string;
  estdLabel: string;
  locationLine: string;
  codesLine: string;
  compactHeaderMetaLine: string;
} {
  const isBn = settings.language === 'bn';
  const schoolCode = String(settings.schoolCode || '491957').trim();
  const rawEmis = String(settings.emisCode || '').trim();
  const emisCode = !rawEmis || rawEmis === '00702040143' ? '0070240143' : rawEmis;
  const estd = String(settings.establishedYear || '2024').trim();

  const addressLine = normalizeOfficialSchoolAddress(settings.address);
  const estdLabel = isBn ? `স্থাপিত-${toBanglaDigits(estd)}` : `ESTD-${estd}`;

  const locationLine = addressLine ? `${addressLine} · ${estdLabel}` : estdLabel;

  const codeParts = isBn
    ? [
        schoolCode ? `স্কুল কোড: ${toBanglaDigits(schoolCode)}` : '',
        emisCode ? `ইএমআইএস: ${toBanglaDigits(emisCode)}` : '',
      ]
    : [
        schoolCode ? `School Code: ${schoolCode}` : '',
        emisCode ? `EMIS: ${emisCode}` : '',
      ];
  const codesLine = codeParts.filter(Boolean).join(' · ');

  const compactParts = isBn
    ? [
        addressLine,
        estdLabel,
        schoolCode ? `স্কুল কোড: ${toBanglaDigits(schoolCode)}` : '',
        emisCode ? `ইএমআইএস: ${toBanglaDigits(emisCode)}` : '',
      ]
    : [
        addressLine,
        estdLabel,
        schoolCode ? `School Code: ${schoolCode}` : '',
        emisCode ? `EMIS: ${emisCode}` : '',
      ];
  const compactHeaderMetaLine = compactParts.filter(Boolean).join(' · ');

  return {
    primaryName: isBn
      ? settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'
      : settings.schoolName || 'Council Collegiate School and College',
    secondaryName: isBn
      ? settings.schoolName || 'Council Collegiate School and College'
      : settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
    addressLine,
    estdLabel,
    locationLine,
    codesLine,
    compactHeaderMetaLine,
  };
}

/**
 * Formats a Firestore Timestamp, ISO string, or Date into DD/MM/YYYY · hh:mm AM/PM
 */
export function formatDateTimeDMY(
  value: unknown,
  lang: 'en' | 'bn' = 'en'
): string {
  if (!value) return '—';
  let dt: Date | null = null;
  if (value instanceof Date) {
    dt = value;
  } else if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) dt = parsed;
  } else if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    dt = (value as { toDate: () => Date }).toDate();
  }
  if (!dt || Number.isNaN(dt.getTime())) return '—';

  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = String(dt.getFullYear());
  const rawHours = dt.getHours();
  const minutes = String(dt.getMinutes()).padStart(2, '0');
  const isPm = rawHours >= 12;
  const h12 = String(rawHours % 12 || 12).padStart(2, '0');
  const datePart = `${dd}/${mm}/${yyyy}`;
  const timePart = `${h12}:${minutes} ${isPm ? 'PM' : 'AM'}`;

  if (lang === 'bn') {
    const bnMeridiem = isPm ? 'অপরাহ্ণ' : 'পূর্বাহ্ণ';
    return `${toBanglaDigits(datePart)} · ${toBanglaDigits(`${h12}:${minutes}`)} ${bnMeridiem}`;
  }
  return `${datePart} · ${timePart}`;
}

/**
 * Formats a 1-based rank integer as an ordinal string (1st, 2nd, 3rd, 4th... in EN; ১ম, ২য়, ৩য়, ৪র্থ... in BN).
 */
export function formatOrdinalRank(rank: number | undefined | null, lang: 'en' | 'bn' = 'en'): string {
  const n = Math.floor(Number(rank) || 0);
  if (n <= 0) return '—';
  if (lang === 'bn') {
    if (n === 1) return '১ম';
    if (n === 2) return '২য়';
    if (n === 3) return '৩য়';
    if (n === 4) return '৪র্থ';
    if (n === 5) return '৫ম';
    if (n === 6) return '৬ষ্ঠ';
    if (n === 7) return '৭ম';
    if (n === 8) return '৮ম';
    if (n === 9) return '৯ম';
    if (n === 10) return '১০ম';
    return `${toBanglaDigits(n)}তম`;
  }
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

/**
 * Sorts a class exam's results strictly by compareStudentsByMerit:
 * 1) Passed students ALWAYS before Failed students
 * 2) For BOTH Passed and Failed: Highest Total Marks desc -> Lowest Roll asc -> Highest GPA desc
 * and returns a map of record.id -> 1-based merit position for passed students.
 */
export function computeClassMeritRanks(
  records: Array<
    Pick<ExamResultRecord, 'id' | 'obtainedTotal' | 'gpa' | 'rollNumber'> & {
      subjects?: SubjectMark[];
      letterGrade?: string;
      failedSubjectCount?: number;
    }
  >
): Map<string, number> {
  const sorted = [...records].sort(compareStudentsByMerit);
  const rankMap = new Map<string, number>();
  let nextRank = 1;
  for (const rec of sorted) {
    if (isMeritEligiblePassed(rec)) {
      rankMap.set(rec.id, nextRank++);
    }
  }
  return rankMap;
}

/**
 * Automatically converts English name strings into clean Title Case
 * (e.g. "md sohel rana" or "MD SOHEL RANA" -> "Md Sohel Rana", "md. al-amin" -> "Md. Al-Amin")
 * while preserving Bengali/non-Latin characters untouched.
 * Set `preserveTrailingSpace: true` during live `onChange` typing so spacing feels natural.
 */
export function toTitleCase(
  str: string,
  options?: { preserveTrailingSpace?: boolean }
): string {
  if (!str) return '';
  const titled = String(str).replace(/[A-Za-z]+/g, (word) => {
    if (word.length === 1) return word.toUpperCase();
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  });
  if (options?.preserveTrailingSpace) {
    return titled;
  }
  return titled.replace(/\s+/g, ' ').trim();
}

export const formatTitleCaseName = toTitleCase;

/**
 * Validates that a full name uses English letters (A-Z, a-z), spaces, dots, or hyphens only
 * and contains at least 2 English letters.
 */
export function isValidEnglishName(value: string): boolean {
  const trimmed = String(value || '').trim();
  if (trimmed.length < 2) return false;
  return /^[A-Za-z\s.-]+$/.test(trimmed) && /[A-Za-z]{2,}/.test(trimmed);
}

/**
 * Returns true when the user has typed any character outside English letters, spaces, dots, or hyphens.
 */
export function hasNonEnglishNameChars(value: string): boolean {
  if (!value) return false;
  return /[^A-Za-z\s.-]/.test(value);
}

/**
 * Validates an 11-digit Bangladeshi mobile number (01[3-9]XXXXXXXX / +8801[3-9]XXXXXXXX)
 * or a valid international phone number for other country codes.
 */
export function isValidBangladeshMobile(phoneCode: string, phoneNumber: string): boolean {
  const norm = normalizePhone(phoneCode || '+880', phoneNumber || '');
  if (!norm) return false;
  if ((phoneCode || '+880') === '+880') {
    return /^\+8801[3-9]\d{8}$/.test(norm);
  }
  const digits = norm.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Checks whether any OTHER active student already holds the exact same
 * (Class + Session + Roll Number), ignoring the student's own `id` when editing.
 * Handles Bangla/English digits, leading zeros ("01" === "1"), and class/session normalization.
 */
export function findDuplicateClassSessionRollStudent(
  students: StudentRecord[],
  input: {
    className?: string;
    session?: string;
    rollNumber?: string;
    excludeStudentId?: string;
    defaultSession?: string;
  }
): StudentRecord | null {
  const targetCls = normalizeClassNameKey(input.className || '');
  const targetRoll = normalizeRollKey(input.rollNumber || '');
  if (!targetCls || !targetRoll) return null;

  const fallbackYear = extractEducationYear(input.defaultSession || '2026') || '2026';
  const targetSession = extractEducationYear(input.session || fallbackYear) || fallbackYear;
  const excludeId = String(input.excludeStudentId || '').trim();

  for (const s of students || []) {
    if (!s || !s.id) continue;
    if (excludeId && s.id === excludeId) continue;
    if (s.status === 'left' || s.status === 'alumni') continue;
    const sCls = normalizeClassNameKey(s.className || '');
    const sRoll = normalizeRollKey(s.rollNumber || '');
    if (!sCls || !sRoll) continue;
    const sSession = extractEducationYear(s.session || s.admissionYear || fallbackYear) || fallbackYear;
    if (sCls === targetCls && sSession === targetSession && sRoll === targetRoll) {
      return s;
    }
  }
  return null;
}

export function formatDuplicateClassSessionRollError(
  rollNumber: string,
  className: string,
  session: string,
  lang: 'en' | 'bn' = 'en'
): string {
  const cleanRoll = String(rollNumber || '').trim();
  const cleanClass = String(className || '').trim();
  const cleanSession = extractEducationYear(session || '2026') || String(session || '2026').trim();
  if (lang === 'bn') {
    return `রোল ${cleanRoll} ইতিমধ্যেই শ্রেণি ${cleanClass} (সেশন ${cleanSession})-এ বিদ্যমান। অনুগ্রহ করে ভিন্ন রোল নম্বর দিন।`;
  }
  return `Roll ${cleanRoll} already exists in Class ${cleanClass} (Session ${cleanSession}). Please assign a different Roll number.`;
}

export const DELETED_ARCHIVE_MARKER = '[DELETED]';

export function isStudentGraduated(student?: Pick<StudentRecord, 'status' | 'className'> | null): boolean {
  if (!student) return false;
  return student.status === 'alumni' || student.className === GRADUATED_CLASS_LABEL;
}

export function isStudentArchivedToStore(student?: Pick<StudentRecord, 'status'> | null): boolean {
  if (!student) return false;
  return student.status === 'left';
}

export function isStudentDeletedArchive(
  student?: { status?: StudentRecord['status']; leftReason?: string } | null
): boolean {
  if (!student || student.status !== 'left') return false;
  return String(student.leftReason || '').trim().startsWith(DELETED_ARCHIVE_MARKER);
}

export function isStudentActiveEnrolled(
  student?: Pick<StudentRecord, 'status' | 'className'> | null
): boolean {
  if (!student) return false;
  return !isStudentArchivedToStore(student) && !isStudentGraduated(student);
}

export function isStaffArchivedToStore(member?: { status?: StaffMember['status'] } | null): boolean {
  if (!member) return false;
  return member.status === 'inactive';
}

export function isStaffDeletedArchive(
  member?: { status?: StaffMember['status']; resignationReason?: string } | null
): boolean {
  if (!member || member.status !== 'inactive') return false;
  return String(member.resignationReason || '').trim().startsWith(DELETED_ARCHIVE_MARKER);
}

export function isStaffActiveMember(member?: { status?: StaffMember['status'] } | null): boolean {
  if (!member) return false;
  return !isStaffArchivedToStore(member);
}

export function stripDeletedArchiveMarker(reason?: string | null): string {
  const raw = String(reason || '').trim();
  if (!raw) return '';
  if (raw.startsWith(DELETED_ARCHIVE_MARKER)) {
    return raw.slice(DELETED_ARCHIVE_MARKER.length).replace(/^[\s:–-]+/, '').trim();
  }
  return raw;
}

export function resolveArchiveDateISO(primaryDate?: string, updatedAt?: unknown): string {
  const cleanPrimary = String(primaryDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(cleanPrimary)) {
    return cleanPrimary.slice(0, 10);
  }
  if (typeof updatedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(updatedAt.trim())) {
    return updatedAt.trim().slice(0, 10);
  }
  if (updatedAt && typeof updatedAt === 'object' && 'toDate' in (updatedAt as Record<string, unknown>)) {
    try {
      const d = (updatedAt as { toDate: () => Date }).toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) {
        return d.toISOString().slice(0, 10);
      }
    } catch {
      // fallback
    }
  }
  return getTodayISO();
}


