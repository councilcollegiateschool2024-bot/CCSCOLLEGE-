import type {
  AdmissionRecord,
  AttendanceRecord,
  CertificateRecord,
  ExamResultRecord,
  ExamRoutineRecord,
  ExamScheduleRecord,
  FeeReceiptRecord,
  LeaveRecord,
  MarkSystemConfig,
  MasterExamRoutineRecord,
  NoticeRecord,
  NotificationRecord,
  SchoolExpenseRecord,
  SchoolSettings,
  StaffMember,
  StudentRecord,
  TeacherSalaryTransaction,
  UploadedDocumentFile,
  UserProfile,
} from '../types';
import {
  normalizeMarkSystemConfig,
  resolvePreferredPhotoUrl,
  sanitizePermanentPhotoUrl,
} from './utils';

const MARK_SYSTEM_LS_KEY = 'ccs_mark_system_config_v1';
const EXAM_RESULTS_LS_KEY = 'ccs_exam_results_cache_v1';
const SCHOOL_SETTINGS_LS_KEY = 'ccs_school_settings_permanent_v1';
const FULL_SNAPSHOT_LS_KEY = 'ccs_school_permanent_snapshot_v1';
const PROFILE_MEDIA_LS_KEY = 'ccs_profile_media_permanent_v1';
const DELETED_IDS_LS_KEY = 'ccs_explicit_deleted_ids_v1';
const DELETED_ACCOUNT_IDS_LS_KEY = 'ccs_deleted_account_ids_v1';
const MARKS_WIPE_LS_KEY = 'ccs_marks_wipe_version_v1';
export const MARKS_WIPE_VERSION = 'marks_wipe_2026_v1';
const IDB_NAME = 'ccs_school_permanent_db';
const IDB_VERSION = 1;
const IDB_STORE = 'kv';
const IDB_MARK_KEY = 'markSystemConfig';
const IDB_RESULTS_KEY = 'examResultsCache';
const IDB_SETTINGS_KEY = 'schoolSettingsPermanent';
const IDB_SNAPSHOT_KEY = 'fullSchoolSnapshotPermanent';
const IDB_PROFILE_MEDIA_KEY = 'profileMediaPermanent';
const IDB_DELETED_IDS_KEY = 'explicitDeletedIdsPermanent';
const IDB_DELETED_ACCOUNT_IDS_KEY = 'deletedAccountIdsPermanent';
const IDB_MARKS_WIPE_KEY = 'marksWipeVersionPermanent';

export interface PermanentSchoolSnapshot {
  savedAt: string;
  settings?: Partial<SchoolSettings>;
  users?: UserProfile[];
  students?: StudentRecord[];
  staff?: StaffMember[];
  attendance?: AttendanceRecord[];
  notices?: NoticeRecord[];
  admissions?: AdmissionRecord[];
  examRoutines?: ExamRoutineRecord[];
  examSchedules?: ExamScheduleRecord[];
  examRoutineSheets?: MasterExamRoutineRecord[];
  results?: ExamResultRecord[];
  fees?: FeeReceiptRecord[];
  teacherSalaries?: TeacherSalaryTransaction[];
  schoolExpenses?: SchoolExpenseRecord[];
  leaves?: LeaveRecord[];
  certificates?: CertificateRecord[];
  notifications?: NotificationRecord[];
}

export interface PermanentProfileMediaEntry {
  avatarUrl?: string;
  photoDataUrl?: string;
  signatureDataUrl?: string;
  identityDoc?: UploadedDocumentFile | null;
  fatherNidDoc?: UploadedDocumentFile | null;
  motherNidDoc?: UploadedDocumentFile | null;
  nidDocuments?: UploadedDocumentFile[];
  academicCertificates?: UploadedDocumentFile[];
  trainingCertificates?: UploadedDocumentFile[];
  updatedAt: string;
}

export interface PermanentProfileMediaMap {
  [uid: string]: PermanentProfileMediaEntry;
}

function sanitizeForStorage<T>(value: T): T {
  const seen = new WeakSet();
  return JSON.parse(
    JSON.stringify(value, (_key, val) => {
      if (val && typeof val === 'object') {
        if ('toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
          try {
            return (val as { toDate: () => Date }).toDate().toISOString();
          } catch {
            return '';
          }
        }
        if (seen.has(val)) return undefined;
        seen.add(val);
      }
      return val;
    })
  ) as T;
}

function openPermanentIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openPermanentIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openPermanentIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openPermanentIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Direct per-entity IndexedDB avatar storage under key `avatar_${entityId}`.
 * Immune to localStorage 5MB quota limits and strictly keyed by unique ID (never phone/name).
 */
export async function saveAvatarToIndexedDb(
  entityId: string,
  photoDataUrl: string
): Promise<boolean> {
  const storageKey = getAvatarMediaStorageKey(entityId);
  if (!storageKey) return false;
  const cleanPhoto = sanitizePermanentPhotoUrl(photoDataUrl);
  try {
    if (!cleanPhoto) {
      await idbDelete(storageKey);
      return true;
    }
    await idbSet(storageKey, cleanPhoto);
    return true;
  } catch {
    return false;
  }
}

export async function getAvatarFromIndexedDb(entityId: string): Promise<string> {
  const storageKey = getAvatarMediaStorageKey(entityId);
  if (!storageKey) return '';
  try {
    const val = await idbGet<string>(storageKey);
    return sanitizePermanentPhotoUrl(val);
  } catch {
    return '';
  }
}

export async function deleteAvatarFromIndexedDb(entityId: string): Promise<void> {
  const storageKey = getAvatarMediaStorageKey(entityId);
  if (!storageKey) return;
  try {
    await idbDelete(storageKey);
  } catch {
    // Ignore non-fatal IDB delete errors
  }
}

export async function getAllAvatarsFromIndexedDb(): Promise<Record<string, string>> {
  const db = await openPermanentIdb();
  if (!db) return {};
  return new Promise((resolve) => {
    const result: Record<string, string> = {};
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(result);
          return;
        }
        const keyStr = String(cursor.key || '');
        if (keyStr.startsWith('avatar_')) {
          const clean = sanitizePermanentPhotoUrl(cursor.value);
          if (clean) {
            result[keyStr] = clean;
          }
        }
        cursor.continue();
      };
      req.onerror = () => resolve(result);
    } catch {
      resolve(result);
    }
  });
}

export function getLocalMarkSystemSync(): MarkSystemConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MARK_SYSTEM_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MarkSystemConfig>;
    if (!parsed || typeof parsed !== 'object' || !parsed.classes) return null;
    return normalizeMarkSystemConfig(parsed);
  } catch {
    return null;
  }
}

export async function getIndexedDbMarkSystem(): Promise<MarkSystemConfig | null> {
  const val = await idbGet<Partial<MarkSystemConfig>>(IDB_MARK_KEY);
  if (val && typeof val === 'object' && val.classes) {
    return normalizeMarkSystemConfig(val);
  }
  return null;
}

export async function persistMarkSystemLocally(config: MarkSystemConfig): Promise<void> {
  const normalized = normalizeMarkSystemConfig(config);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(MARK_SYSTEM_LS_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota errors
    }
  }
  await idbSet(IDB_MARK_KEY, normalized);
}

export function pickNewestMarkSystem(
  ...candidates: Array<MarkSystemConfig | null | undefined>
): MarkSystemConfig | null {
  let best: MarkSystemConfig | null = null;
  let bestTime = -1;
  for (const cand of candidates) {
    if (!cand || !cand.classes) continue;
    const t = cand.updatedAt ? Date.parse(cand.updatedAt) : 0;
    const safeT = Number.isNaN(t) ? 0 : t;
    if (!best || safeT > bestTime) {
      best = cand;
      bestTime = safeT;
    }
  }
  return best;
}

export function getLocalSchoolSettingsSync(): Partial<SchoolSettings> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SCHOOL_SETTINGS_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<SchoolSettings>) : null;
  } catch {
    return null;
  }
}

export async function getIndexedDbSchoolSettings(): Promise<Partial<SchoolSettings> | null> {
  const val = await idbGet<Partial<SchoolSettings>>(IDB_SETTINGS_KEY);
  return val && typeof val === 'object' ? val : null;
}

export async function persistSchoolSettingsLocally(settings: Partial<SchoolSettings>): Promise<void> {
  if (!settings || typeof settings !== 'object') return;
  const serializable = sanitizeForStorage(settings);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SCHOOL_SETTINGS_LS_KEY, JSON.stringify(serializable));
    } catch {
      // Ignore storage quota errors
    }
  }
  await idbSet(IDB_SETTINGS_KEY, serializable);
}

export function getLocalResultsSync(): ExamResultRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(EXAM_RESULTS_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ExamResultRecord[]) : [];
  } catch {
    return [];
  }
}

export async function getIndexedDbResults(): Promise<ExamResultRecord[]> {
  const val = await idbGet<ExamResultRecord[]>(IDB_RESULTS_KEY);
  return Array.isArray(val) ? val : [];
}

export async function persistResultsLocally(records: ExamResultRecord[]): Promise<void> {
  if (!Array.isArray(records)) return;
  const clean = sanitizeForStorage(records);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EXAM_RESULTS_LS_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors
    }
  }
  await idbSet(IDB_RESULTS_KEY, clean);
}

export function getLocalSchoolSnapshotSync(): PermanentSchoolSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FULL_SNAPSHOT_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PermanentSchoolSnapshot;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function getIndexedDbSchoolSnapshot(): Promise<PermanentSchoolSnapshot | null> {
  const val = await idbGet<PermanentSchoolSnapshot>(IDB_SNAPSHOT_KEY);
  return val && typeof val === 'object' ? val : null;
}

export async function persistSchoolSnapshotLocally(
  snapshot: Omit<PermanentSchoolSnapshot, 'savedAt'>
): Promise<void> {
  const payload = sanitizeForStorage<PermanentSchoolSnapshot>({
    ...snapshot,
    savedAt: new Date().toISOString(),
  });
  // Store complete snapshot (including high-res profile photos & signatures) in IndexedDB
  await idbSet(IDB_SNAPSHOT_KEY, payload);
  // Mirror to localStorage for instant synchronous hydration on page reload
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FULL_SNAPSHOT_LS_KEY, JSON.stringify(payload));
    } catch {
      // If localStorage quota is tight because of large images/PDFs, store compact copy without large data URLs (IndexedDB still holds full files)
      try {
        const stripDoc = (d?: UploadedDocumentFile | null) =>
          d && d.dataUrl && d.dataUrl.length < 30000 ? d : d ? { ...d, dataUrl: '' } : null;
        const compact: PermanentSchoolSnapshot = {
          ...payload,
          staff: (payload.staff || []).map((m) => {
            const safePhoto = resolvePreferredPhotoUrl(m.photoDataUrl, m.avatarUrl);
            const keepPhoto = safePhoto && safePhoto.length < 180000 ? safePhoto : '';
            return {
              ...m,
              avatarUrl: keepPhoto,
              photoDataUrl: keepPhoto,
              signatureDataUrl: m.signatureDataUrl && m.signatureDataUrl.length < 180000 ? m.signatureDataUrl : '',
              identityDoc: stripDoc(m.identityDoc),
              nidDocuments: (m.nidDocuments || []).map((d) => ({ ...d, dataUrl: '' })),
              academicCertificates: (m.academicCertificates || []).map((d) => ({ ...d, dataUrl: '' })),
              trainingCertificates: (m.trainingCertificates || []).map((d) => ({ ...d, dataUrl: '' })),
            };
          }),
          students: (payload.students || []).map((s) => {
            const safePhoto = resolvePreferredPhotoUrl(s.photoDataUrl, s.avatarUrl);
            const keepPhoto = safePhoto && safePhoto.length < 180000 ? safePhoto : '';
            return {
              ...s,
              avatarUrl: keepPhoto,
              photoDataUrl: keepPhoto,
              identityDoc: stripDoc(s.identityDoc),
              fatherNidDoc: stripDoc(s.fatherNidDoc),
              motherNidDoc: stripDoc(s.motherNidDoc),
              nidDocuments: (s.nidDocuments || []).map((d) => ({ ...d, dataUrl: '' })),
            };
          }),
          users: (payload.users || []).map((u) => {
            const safePhoto = resolvePreferredPhotoUrl(u.photoDataUrl, u.avatarUrl);
            const keepPhoto = safePhoto && safePhoto.length < 180000 ? safePhoto : '';
            return {
              ...u,
              avatarUrl: keepPhoto,
              photoDataUrl: keepPhoto,
              signatureDataUrl:
                u.signatureDataUrl && u.signatureDataUrl.length < 180000 ? u.signatureDataUrl : '',
              identityDoc: stripDoc(u.identityDoc),
              fatherNidDoc: stripDoc(u.fatherNidDoc),
              motherNidDoc: stripDoc(u.motherNidDoc),
              nidDocuments: (u.nidDocuments || []).map((d) => ({ ...d, dataUrl: '' })),
              academicCertificates: (u.academicCertificates || []).map((d) => ({ ...d, dataUrl: '' })),
              trainingCertificates: (u.trainingCertificates || []).map((d) => ({ ...d, dataUrl: '' })),
            };
          }),
        };
        window.localStorage.setItem(FULL_SNAPSHOT_LS_KEY, JSON.stringify(compact));
      } catch {
        // IndexedDB still holds the complete permanent snapshot
      }
    }
  }
}

export function getLocalProfileMediaSync(): PermanentProfileMediaMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PROFILE_MEDIA_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PermanentProfileMediaMap) : {};
  } catch {
    return {};
  }
}

export async function getIndexedDbProfileMedia(): Promise<PermanentProfileMediaMap> {
  const val = await idbGet<PermanentProfileMediaMap>(IDB_PROFILE_MEDIA_KEY);
  return val && typeof val === 'object' ? val : {};
}

export async function getMergedProfileMediaAsync(): Promise<PermanentProfileMediaMap> {
  const lsMap = getLocalProfileMediaSync();
  const [idbMap, directAvatars] = await Promise.all([
    getIndexedDbProfileMedia().catch(() => null),
    getAllAvatarsFromIndexedDb().catch(() => ({} as Record<string, string>)),
  ]);
  const safeIdbMap = idbMap || {};
  const merged: PermanentProfileMediaMap = { ...lsMap };
  for (const [uid, idbEntry] of Object.entries(safeIdbMap)) {
    if (!idbEntry) continue;
    const lsEntry = merged[uid];
    if (!lsEntry) {
      const cleanPhoto = resolvePreferredPhotoUrl(idbEntry.photoDataUrl, idbEntry.avatarUrl);
      merged[uid] = {
        ...idbEntry,
        ...(cleanPhoto ? { avatarUrl: cleanPhoto, photoDataUrl: cleanPhoto } : {}),
      };
      continue;
    }
    const idbTs = idbEntry.updatedAt ? Date.parse(idbEntry.updatedAt) || 0 : 0;
    const lsTs = lsEntry.updatedAt ? Date.parse(lsEntry.updatedAt) || 0 : 0;
    const idbPhoto = resolvePreferredPhotoUrl(idbEntry.photoDataUrl, idbEntry.avatarUrl);
    const lsPhoto = resolvePreferredPhotoUrl(lsEntry.photoDataUrl, lsEntry.avatarUrl);
    // Preserve non-empty permanent photo across IndexedDB & localStorage unless explicitly empty on both
    const bestPhoto =
      idbTs >= lsTs
        ? idbPhoto || lsPhoto
        : lsPhoto || idbPhoto;
    merged[uid] =
      idbTs >= lsTs
        ? {
            ...lsEntry,
            ...idbEntry,
            avatarUrl: bestPhoto || (idbEntry.avatarUrl === '' && lsEntry.avatarUrl === '' ? '' : undefined),
            photoDataUrl: bestPhoto || undefined,
            signatureDataUrl:
              idbEntry.signatureDataUrl !== undefined
                ? idbEntry.signatureDataUrl
                : lsEntry.signatureDataUrl,
          }
        : {
            ...idbEntry,
            ...lsEntry,
            avatarUrl: bestPhoto || (lsEntry.avatarUrl === '' && idbEntry.avatarUrl === '' ? '' : undefined),
            photoDataUrl: bestPhoto || undefined,
            signatureDataUrl:
              lsEntry.signatureDataUrl !== undefined
                ? lsEntry.signatureDataUrl
                : idbEntry.signatureDataUrl,
          };
  }
  // Merge dedicated per-ID IndexedDB `avatar_${id}` entries (always authoritative fallback if bulk map was truncated)
  for (const [avatarKey, photoDataUrl] of Object.entries(directAvatars)) {
    const cleanPhoto = sanitizePermanentPhotoUrl(photoDataUrl);
    if (!cleanPhoto) continue;
    const existingEntry = merged[avatarKey];
    const existingPhoto = resolvePreferredPhotoUrl(existingEntry?.photoDataUrl, existingEntry?.avatarUrl);
    if (!existingPhoto) {
      merged[avatarKey] = {
        ...(existingEntry || { updatedAt: new Date().toISOString() }),
        avatarUrl: cleanPhoto,
        photoDataUrl: cleanPhoto,
      };
    }
  }
  return merged;
}

const PHONE_LIKE_KEY_RE = /^\+?\d{9,16}$/;

export function isPhoneLikeStorageKey(key: string): boolean {
  const cleaned = String(key || '').trim().replace(/[\s()-]/g, '');
  return PHONE_LIKE_KEY_RE.test(cleaned);
}

export function getAvatarMediaStorageKey(entityId: string): string {
  const clean = String(entityId || '').trim();
  if (!clean || isPhoneLikeStorageKey(clean)) return '';
  return clean.startsWith('avatar_') ? clean : `avatar_${clean}`;
}

export function getProfileMediaEntryForId(
  map: PermanentProfileMediaMap | null | undefined,
  entityId?: string | null
): PermanentProfileMediaEntry | undefined {
  if (!map || !entityId) return undefined;
  const clean = String(entityId).trim();
  if (!clean || isPhoneLikeStorageKey(clean)) return undefined;
  const prefixedKey = getAvatarMediaStorageKey(clean);
  return (prefixedKey ? map[prefixedKey] : undefined) || map[clean];
}

export async function persistProfileMediaLocally(
  uid: string,
  media: {
    avatarUrl?: string;
    photoDataUrl?: string;
    signatureDataUrl?: string;
    identityDoc?: UploadedDocumentFile | null;
    fatherNidDoc?: UploadedDocumentFile | null;
    motherNidDoc?: UploadedDocumentFile | null;
    nidDocuments?: UploadedDocumentFile[];
    academicCertificates?: UploadedDocumentFile[];
    trainingCertificates?: UploadedDocumentFile[];
  }
): Promise<{ savedToLocalStorage: boolean; savedToIndexedDb: boolean }> {
  const cleanId = String(uid || '').trim();
  const storageKey = getAvatarMediaStorageKey(cleanId);
  if (!storageKey) return { savedToLocalStorage: false, savedToIndexedDb: false };
  const existing = await getMergedProfileMediaAsync();
  const prev = existing[storageKey] || existing[cleanId] || { updatedAt: '' };
  const hasExplicitPhotoPatch =
    media.photoDataUrl !== undefined || media.avatarUrl !== undefined;
  const rawNextPhoto =
    media.photoDataUrl !== undefined ? media.photoDataUrl : media.avatarUrl;
  const sanitizedNextPhoto = hasExplicitPhotoPatch
    ? rawNextPhoto === ''
      ? ''
      : sanitizePermanentPhotoUrl(rawNextPhoto)
    : resolvePreferredPhotoUrl(prev.photoDataUrl, prev.avatarUrl);
  // If caller passed an invalid/blob URL (non-empty string that failed sanitization), keep previous valid photo
  const finalPhoto =
    hasExplicitPhotoPatch && rawNextPhoto !== '' && !sanitizedNextPhoto
      ? resolvePreferredPhotoUrl(prev.photoDataUrl, prev.avatarUrl)
      : sanitizedNextPhoto;

  const nextEntry: PermanentProfileMediaEntry = {
    avatarUrl: finalPhoto,
    photoDataUrl: finalPhoto,
    signatureDataUrl:
      media.signatureDataUrl !== undefined ? media.signatureDataUrl : prev.signatureDataUrl,
    identityDoc: media.identityDoc !== undefined ? media.identityDoc : prev.identityDoc,
    fatherNidDoc: media.fatherNidDoc !== undefined ? media.fatherNidDoc : prev.fatherNidDoc,
    motherNidDoc: media.motherNidDoc !== undefined ? media.motherNidDoc : prev.motherNidDoc,
    nidDocuments: media.nidDocuments !== undefined ? media.nidDocuments : prev.nidDocuments,
    academicCertificates:
      media.academicCertificates !== undefined
        ? media.academicCertificates
        : prev.academicCertificates,
    trainingCertificates:
      media.trainingCertificates !== undefined
        ? media.trainingCertificates
        : prev.trainingCertificates,
    updatedAt: new Date().toISOString(),
  };
  const nextMap: PermanentProfileMediaMap = {
    ...existing,
    [storageKey]: nextEntry,
  };
  // Remove legacy unprefixed duplicate key for the same ID so avatar_${id} is the single canonical key
  if (cleanId !== storageKey && cleanId in nextMap) {
    delete nextMap[cleanId];
  }

  let savedToLocalStorage = false;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PROFILE_MEDIA_LS_KEY, JSON.stringify(nextMap));
      savedToLocalStorage = true;
    } catch {
      // localStorage quota exceeded — try storing compact avatars-only mirror while IndexedDB stores full media
      try {
        const avatarsOnly: PermanentProfileMediaMap = {};
        for (const [k, entry] of Object.entries(nextMap)) {
          const safeAv = resolvePreferredPhotoUrl(entry.photoDataUrl, entry.avatarUrl);
          avatarsOnly[k] = {
            avatarUrl: safeAv,
            photoDataUrl: safeAv,
            signatureDataUrl: entry.signatureDataUrl,
            updatedAt: entry.updatedAt,
          };
        }
        window.localStorage.setItem(PROFILE_MEDIA_LS_KEY, JSON.stringify(avatarsOnly));
        savedToLocalStorage = true;
      } catch {
        // Fall back to IndexedDB cleanly
        savedToLocalStorage = false;
      }
    }
  }

  let savedToIndexedDb = false;
  try {
    // 1) Write dedicated per-ID IndexedDB key `avatar_${id}` (primary durable photo store)
    if (hasExplicitPhotoPatch) {
      await saveAvatarToIndexedDb(cleanId, finalPhoto);
    } else if (finalPhoto) {
      await saveAvatarToIndexedDb(cleanId, finalPhoto);
    }
    // 2) Write bulk media map for signatures & documents
    await idbSet(IDB_PROFILE_MEDIA_KEY, nextMap);
    savedToIndexedDb = true;
  } catch {
    savedToIndexedDb = false;
  }

  return { savedToLocalStorage, savedToIndexedDb };
}

export async function saveProfilePhotoLocally(
  entityIds: string | string[],
  avatarUrl: string
): Promise<{ ok: boolean; savedToLocalStorage: boolean; savedToIndexedDb: boolean }> {
  const cleanPhoto = avatarUrl === '' ? '' : sanitizePermanentPhotoUrl(avatarUrl);
  // Reject non-empty temporary blob: URLs completely
  if (avatarUrl !== '' && !cleanPhoto) {
    return { ok: false, savedToLocalStorage: false, savedToIndexedDb: false };
  }
  const ids = Array.from(
    new Set(
      (Array.isArray(entityIds) ? entityIds : [entityIds])
        .map((id) => String(id || '').trim())
        .filter((id) => Boolean(id) && !isPhoneLikeStorageKey(id))
    )
  );
  if (ids.length === 0) {
    return { ok: false, savedToLocalStorage: false, savedToIndexedDb: false };
  }
  let anyLs = false;
  let anyIdb = false;
  for (const id of ids) {
    const res = await persistProfileMediaLocally(id, {
      avatarUrl: cleanPhoto,
      photoDataUrl: cleanPhoto,
    });
    if (res.savedToLocalStorage) anyLs = true;
    if (res.savedToIndexedDb) anyIdb = true;
  }
  return {
    ok: anyLs || anyIdb,
    savedToLocalStorage: anyLs,
    savedToIndexedDb: anyIdb,
  };
}

export function getDeletedAccountIdsSync(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_ACCOUNT_IDS_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export async function getIndexedDbDeletedAccountIds(): Promise<string[]> {
  const val = await idbGet<string[]>(IDB_DELETED_ACCOUNT_IDS_KEY);
  return Array.isArray(val)
    ? val.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
}

export async function recordDeletedAccountIdsLocally(
  accountIds: string | string[]
): Promise<string[]> {
  const list = Array.isArray(accountIds) ? accountIds : [accountIds];
  const clean = list.map((id) => String(id || '').trim()).filter(Boolean);
  const existingIdb = await getIndexedDbDeletedAccountIds();
  const existingLs = getDeletedAccountIdsSync();
  const merged = Array.from(new Set([...existingIdb, ...existingLs, ...clean])).slice(-2000);
  if (clean.length > 0) {
    await idbSet(IDB_DELETED_ACCOUNT_IDS_KEY, merged);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(DELETED_ACCOUNT_IDS_LS_KEY, JSON.stringify(merged));
      } catch {
        // IndexedDB preserves the account deletion tombstone ledger reliably
      }
    }
    await recordExplicitDeletionLocally(clean);
  }
  return merged;
}

export function getExplicitDeletedIdsSync(): string[] {
  if (typeof window === 'undefined') return [];
  const accountDeleted = getDeletedAccountIdsSync();
  try {
    const raw = window.localStorage.getItem(DELETED_IDS_LS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const generalDeleted = Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
    return Array.from(new Set([...generalDeleted, ...accountDeleted])).slice(-2000);
  } catch {
    return accountDeleted;
  }
}

export async function getIndexedDbExplicitDeletedIds(): Promise<string[]> {
  const [val, accountVal] = await Promise.all([
    idbGet<string[]>(IDB_DELETED_IDS_KEY),
    getIndexedDbDeletedAccountIds(),
  ]);
  const general = Array.isArray(val) ? val.filter((x): x is string => typeof x === 'string') : [];
  return Array.from(new Set([...general, ...accountVal])).slice(-2000);
}

export async function recordExplicitDeletionLocally(entityIds: string | string[]): Promise<void> {
  const list = Array.isArray(entityIds) ? entityIds : [entityIds];
  const clean = list.map((id) => String(id || '').trim()).filter(Boolean);
  if (clean.length === 0) return;
  const existingIdb = await getIndexedDbExplicitDeletedIds();
  const existingLs = getExplicitDeletedIdsSync();
  const merged = Array.from(new Set([...existingIdb, ...existingLs, ...clean])).slice(-2000);
  await idbSet(IDB_DELETED_IDS_KEY, merged);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DELETED_IDS_LS_KEY, JSON.stringify(merged));
    } catch {
      // IndexedDB preserves the deletion ledger reliably
    }
  }
}

export async function removeExplicitDeletionIdsLocally(entityIds: string | string[]): Promise<void> {
  const list = Array.isArray(entityIds) ? entityIds : [entityIds];
  const removeSet = new Set(list.map((id) => String(id || '').trim()).filter(Boolean));
  if (removeSet.size === 0) return;
  const existingIdb = await getIndexedDbExplicitDeletedIds();
  const existingLs = getExplicitDeletedIdsSync();
  const remaining = Array.from(new Set([...existingIdb, ...existingLs])).filter(
    (id) => !removeSet.has(id)
  );
  await idbSet(IDB_DELETED_IDS_KEY, remaining);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DELETED_IDS_LS_KEY, JSON.stringify(remaining));
    } catch {
      // IndexedDB preserves the cleaned deletion ledger reliably
    }
  }
  const existingAccIdb = await getIndexedDbDeletedAccountIds();
  const existingAccLs = getDeletedAccountIdsSync();
  const remainingAcc = Array.from(new Set([...existingAccIdb, ...existingAccLs])).filter(
    (id) => !removeSet.has(id)
  );
  await idbSet(IDB_DELETED_ACCOUNT_IDS_KEY, remainingAcc);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DELETED_ACCOUNT_IDS_LS_KEY, JSON.stringify(remainingAcc));
    } catch {
      // Ignore storage error
    }
  }
}

/**
 * Non-destructive preservation guard: historical exam marks are NEVER wiped on
 * app updates, reloads, or new device installs.
 */
export function ensureInitialMarksWipedSync(): boolean {
  return false;
}

/**
 * Non-destructive preservation guard: IndexedDB exam marks are NEVER wiped on
 * app updates, reloads, or new device installs.
 */
export async function ensureInitialMarksWipedAsync(): Promise<boolean> {
  return false;
}



