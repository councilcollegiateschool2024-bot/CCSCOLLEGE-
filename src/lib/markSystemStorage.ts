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
import { normalizeMarkSystemConfig } from './utils';

const MARK_SYSTEM_LS_KEY = 'ccs_mark_system_config_v1';
const EXAM_RESULTS_LS_KEY = 'ccs_exam_results_cache_v1';
const SCHOOL_SETTINGS_LS_KEY = 'ccs_school_settings_permanent_v1';
const FULL_SNAPSHOT_LS_KEY = 'ccs_school_permanent_snapshot_v1';
const PROFILE_MEDIA_LS_KEY = 'ccs_profile_media_permanent_v1';
const DELETED_IDS_LS_KEY = 'ccs_explicit_deleted_ids_v1';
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

export interface PermanentProfileMediaMap {
  [uid: string]: {
    avatarUrl?: string;
    signatureDataUrl?: string;
    identityDoc?: UploadedDocumentFile | null;
    fatherNidDoc?: UploadedDocumentFile | null;
    motherNidDoc?: UploadedDocumentFile | null;
    nidDocuments?: UploadedDocumentFile[];
    academicCertificates?: UploadedDocumentFile[];
    trainingCertificates?: UploadedDocumentFile[];
    updatedAt: string;
  };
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
          staff: (payload.staff || []).map((m) => ({
            ...m,
            avatarUrl: m.avatarUrl && m.avatarUrl.length < 180000 ? m.avatarUrl : '',
            signatureDataUrl: m.signatureDataUrl && m.signatureDataUrl.length < 180000 ? m.signatureDataUrl : '',
            identityDoc: stripDoc(m.identityDoc),
            nidDocuments: (m.nidDocuments || []).map((d) => ({ ...d, dataUrl: '' })),
            academicCertificates: (m.academicCertificates || []).map((d) => ({ ...d, dataUrl: '' })),
            trainingCertificates: (m.trainingCertificates || []).map((d) => ({ ...d, dataUrl: '' })),
          })),
          students: (payload.students || []).map((s) => ({
            ...s,
            avatarUrl: s.avatarUrl && s.avatarUrl.length < 180000 ? s.avatarUrl : '',
            identityDoc: stripDoc(s.identityDoc),
            fatherNidDoc: stripDoc(s.fatherNidDoc),
            motherNidDoc: stripDoc(s.motherNidDoc),
            nidDocuments: (s.nidDocuments || []).map((d) => ({ ...d, dataUrl: '' })),
          })),
          users: (payload.users || []).map((u) => ({
            ...u,
            avatarUrl: u.avatarUrl && u.avatarUrl.length < 180000 ? u.avatarUrl : '',
            signatureDataUrl:
              u.signatureDataUrl && u.signatureDataUrl.length < 180000 ? u.signatureDataUrl : '',
            identityDoc: stripDoc(u.identityDoc),
            fatherNidDoc: stripDoc(u.fatherNidDoc),
            motherNidDoc: stripDoc(u.motherNidDoc),
            nidDocuments: (u.nidDocuments || []).map((d) => ({ ...d, dataUrl: '' })),
            academicCertificates: (u.academicCertificates || []).map((d) => ({ ...d, dataUrl: '' })),
            trainingCertificates: (u.trainingCertificates || []).map((d) => ({ ...d, dataUrl: '' })),
          })),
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

export async function persistProfileMediaLocally(
  uid: string,
  media: {
    avatarUrl?: string;
    signatureDataUrl?: string;
    identityDoc?: UploadedDocumentFile | null;
    fatherNidDoc?: UploadedDocumentFile | null;
    motherNidDoc?: UploadedDocumentFile | null;
    nidDocuments?: UploadedDocumentFile[];
    academicCertificates?: UploadedDocumentFile[];
    trainingCertificates?: UploadedDocumentFile[];
  }
): Promise<void> {
  if (!uid) return;
  const existing = (await getIndexedDbProfileMedia()) || getLocalProfileMediaSync();
  const prev = existing[uid] || { updatedAt: '' };
  const nextMap: PermanentProfileMediaMap = {
    ...existing,
    [uid]: {
      avatarUrl: media.avatarUrl !== undefined ? media.avatarUrl : prev.avatarUrl,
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
    },
  };
  await idbSet(IDB_PROFILE_MEDIA_KEY, nextMap);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PROFILE_MEDIA_LS_KEY, JSON.stringify(nextMap));
    } catch {
      // IndexedDB preserves full-size photos, signatures & uploaded documents reliably
    }
  }
}

export function getExplicitDeletedIdsSync(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_IDS_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function getIndexedDbExplicitDeletedIds(): Promise<string[]> {
  const val = await idbGet<string[]>(IDB_DELETED_IDS_KEY);
  return Array.isArray(val) ? val.filter((x): x is string => typeof x === 'string') : [];
}

export async function recordExplicitDeletionLocally(entityIds: string | string[]): Promise<void> {
  const list = Array.isArray(entityIds) ? entityIds : [entityIds];
  const clean = list.map((id) => String(id || '').trim()).filter(Boolean);
  if (clean.length === 0) return;
  const existingIdb = await getIndexedDbExplicitDeletedIds();
  const existingLs = getExplicitDeletedIdsSync();
  const merged = Array.from(new Set([...existingIdb, ...existingLs, ...clean])).slice(-1000);
  await idbSet(IDB_DELETED_IDS_KEY, merged);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DELETED_IDS_LS_KEY, JSON.stringify(merged));
    } catch {
      // IndexedDB preserves the deletion ledger reliably
    }
  }
}

/**
 * One-time synchronous cleanup of all pre-existing student exam marks across
 * browser localStorage caches. Keeps students, classes, subjects, staff, fees,
 * and settings completely intact, and never wipes newly entered marks afterward.
 */
export function ensureInitialMarksWipedSync(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(MARKS_WIPE_LS_KEY) === MARKS_WIPE_VERSION) {
      return false;
    }

    const wipedResultIds = new Set<string>(getExplicitDeletedIdsSync());

    // 1. Clear dedicated exam results cache
    try {
      const rawResults = window.localStorage.getItem(EXAM_RESULTS_LS_KEY);
      if (rawResults) {
        const parsed = JSON.parse(rawResults);
        if (Array.isArray(parsed)) {
          for (const r of parsed) {
            if (r && typeof r === 'object' && typeof (r as { id?: unknown }).id === 'string') {
              wipedResultIds.add((r as { id: string }).id);
            }
          }
        }
      }
      window.localStorage.setItem(EXAM_RESULTS_LS_KEY, '[]');
    } catch {
      // Ignore parse/storage error
    }

    // 2. Strip results from snapshot & mobile local DB caches while keeping students/staff/classes/subjects intact
    const snapshotKeys = [
      FULL_SNAPSHOT_LS_KEY,
      'ccs_local_school_db_v1',
      'ccs_local_db_snapshot_v1',
      'ccs_db_snapshot_v1',
    ];
    for (const key of snapshotKeys) {
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
        if (Array.isArray(parsed.results)) {
          for (const r of parsed.results) {
            if (r && typeof r === 'object' && typeof (r as { id?: unknown }).id === 'string') {
              wipedResultIds.add((r as { id: string }).id);
            }
          }
        }
        parsed.results = [];
        parsed.marksWipeVersion = MARKS_WIPE_VERSION;
        if (Array.isArray(parsed.deletedIds)) {
          const mergedDeleted = Array.from(
            new Set([
              ...parsed.deletedIds.filter((x): x is string => typeof x === 'string'),
              ...Array.from(wipedResultIds),
            ])
          ).slice(-1000);
          parsed.deletedIds = mergedDeleted;
        }
        window.localStorage.setItem(key, JSON.stringify(parsed));
      } catch {
        // Ignore parse/storage error
      }
    }

    if (wipedResultIds.size > 0) {
      try {
        window.localStorage.setItem(
          DELETED_IDS_LS_KEY,
          JSON.stringify(Array.from(wipedResultIds).slice(-1000))
        );
      } catch {
        // Ignore storage quota error
      }
    }

    window.localStorage.setItem(MARKS_WIPE_LS_KEY, MARKS_WIPE_VERSION);
    return true;
  } catch {
    return false;
  }
}

/**
 * One-time asynchronous cleanup of pre-existing exam marks inside IndexedDB.
 */
export async function ensureInitialMarksWipedAsync(): Promise<boolean> {
  ensureInitialMarksWipedSync();
  try {
    const doneVersion = await idbGet<string>(IDB_MARKS_WIPE_KEY);
    if (doneVersion === MARKS_WIPE_VERSION) {
      return false;
    }

    const wipedIds: string[] = [];
    const existingResults = await getIndexedDbResults();
    for (const r of existingResults) {
      if (r?.id) wipedIds.push(r.id);
    }
    await idbSet(IDB_RESULTS_KEY, []);

    const existingSnap = await getIndexedDbSchoolSnapshot();
    if (existingSnap && typeof existingSnap === 'object') {
      if (Array.isArray(existingSnap.results)) {
        for (const r of existingSnap.results) {
          if (r?.id) wipedIds.push(r.id);
        }
      }
      await idbSet(IDB_SNAPSHOT_KEY, {
        ...existingSnap,
        results: [],
      });
    }

    if (wipedIds.length > 0) {
      await recordExplicitDeletionLocally(wipedIds);
    }
    await idbSet(IDB_MARKS_WIPE_KEY, MARKS_WIPE_VERSION);
    return true;
  } catch {
    return false;
  }
}


