import type { AppLang } from './i18n';
import { fmtDigits } from './i18n';
import { appendCacheBustParams } from './appVersion';

const STORAGE_KEY_GDRIVE_URL = 'ccs_gdrive_backup_url_v1';
const STORAGE_KEY_GDRIVE_FILE_ID = 'ccs_gdrive_master_file_id_v1';
const STORAGE_KEY_GDRIVE_LAST_SYNC = 'ccs_gdrive_last_sync_at_v1';
const STORAGE_KEY_GDRIVE_PENDING = 'ccs_gdrive_pending_sync_v1';
const STORAGE_KEY_LOCAL_DB_SNAPSHOT = 'ccs_local_db_snapshot_v1';
const SESSION_KEY_AUTO_RESTORE_ATTEMPTED = 'ccs_gdrive_auto_restore_attempted_v1';

export const MASTER_DRIVE_SYNC_FOLDER_NAME = 'CCS_School_Sync';
export const MASTER_DRIVE_BACKUP_FILE_NAME = 'ccsc_school_master_data.json';

const ALLOWED_GDRIVE_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

export interface ParsedSchoolBackup {
  version?: number;
  exportedAt?: string;
  schoolId?: string;
  marksWipeVersion?: string;
  fileId?: string;
  fileName?: string;
  settings?: Record<string, unknown>;
  users?: Array<Record<string, unknown>>;
  students?: Array<Record<string, unknown>>;
  staff?: Array<Record<string, unknown>>;
  attendance?: Array<Record<string, unknown>>;
  notices?: Array<Record<string, unknown>>;
  admissions?: Array<Record<string, unknown>>;
  examRoutines?: Array<Record<string, unknown>>;
  examRoutineSheets?: Array<Record<string, unknown>>;
  examSchedules?: Array<Record<string, unknown>>;
  results?: Array<Record<string, unknown>>;
  fees?: Array<Record<string, unknown>>;
  teacherSalaries?: Array<Record<string, unknown>>;
  schoolExpenses?: Array<Record<string, unknown>>;
  leaves?: Array<Record<string, unknown>>;
  certificates?: Array<Record<string, unknown>>;
  notifications?: Array<Record<string, unknown>>;
  phoneRegistry?: Array<Record<string, unknown>>;
  adminApprovalRequests?: Array<Record<string, unknown>>;
  deletedIds?: string[];
  deletedAccountIds?: string[];
}

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `// Paste into script.google.com -> Deploy -> New deployment -> Web app (Execute as: Me, Access: Anyone)
// Maintains ONE single persistent JSON file (ccsc_school_master_data.json) and updates it in place (NO duplicate or ZIP files).
const SYNC_FOLDER_NAME = 'CCS_School_Sync';
const MASTER_FILE_NAME = 'ccsc_school_master_data.json';
const LEGACY_FILE_NAME = 'CCS_School_Management_Backup.json';

function getOrCreateSyncFolder() {
  const folders = DriveApp.getFoldersByName(SYNC_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(SYNC_FOLDER_NAME);
}

function getOrCreateMasterFile(preferredFileId) {
  if (preferredFileId) {
    try {
      const byId = DriveApp.getFileById(preferredFileId);
      if (byId && !byId.isTrashed()) {
        if (byId.getName() !== MASTER_FILE_NAME) byId.setName(MASTER_FILE_NAME);
        return byId;
      }
    } catch (err) {}
  }

  const folder = getOrCreateSyncFolder();
  const folderFiles = folder.getFilesByName(MASTER_FILE_NAME);
  if (folderFiles.hasNext()) {
    const primary = folderFiles.next();
    while (folderFiles.hasNext()) {
      try { folderFiles.next().setTrashed(true); } catch (err) {}
    }
    return primary;
  }

  const rootFiles = DriveApp.getFilesByName(MASTER_FILE_NAME);
  if (rootFiles.hasNext()) {
    const existing = rootFiles.next();
    try { existing.moveTo(folder); } catch (err) {}
    return existing;
  }

  const legacyFiles = DriveApp.getFilesByName(LEGACY_FILE_NAME);
  if (legacyFiles.hasNext()) {
    const migrated = legacyFiles.next();
    migrated.setName(MASTER_FILE_NAME);
    try { migrated.moveTo(folder); } catch (err) {}
    return migrated;
  }

  return folder.createFile(MASTER_FILE_NAME, '{}', MimeType.PLAIN_TEXT);
}

function doPost(e) {
  const content = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
  const fileIdParam = (e && e.parameter && e.parameter.fileId) ? String(e.parameter.fileId) : '';
  const file = getOrCreateMasterFile(fileIdParam);
  file.setContent(content); // Patch existing single file in place
  return ContentService
    .createTextOutput(JSON.stringify({
      ok: true,
      mode: 'patch_in_place',
      fileId: file.getId(),
      fileName: MASTER_FILE_NAME,
      updatedAt: new Date().toISOString()
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const fileIdParam = (e && e.parameter && e.parameter.fileId) ? String(e.parameter.fileId) : '';
  const file = getOrCreateMasterFile(fileIdParam);
  return ContentService
    .createTextOutput(file.getBlob().getDataAsString() || '{}')
    .setMimeType(ContentService.MimeType.JSON);
}`;

export function isValidGoogleDriveWebhookUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_GDRIVE_HOSTS.has(host)) return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

export const PERMANENT_GOOGLE_DRIVE_BACKUP_URL =
  'https://script.google.com/macros/s/AKfycbw2GqxQjOaCE-aLOAybB2xk9ExNSELFVYJsizAIusf7tZ6NUP2NbfzLZCKzF8iQCA1-/exec';

const RAW_ENV_DEFAULT_GDRIVE_URL = String(
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_GOOGLE_DRIVE_BACKUP_URL || ''
).trim();

/**
 * Pre-configured permanent default Google Drive Backup Web App URL.
 * Admins and Headteachers can view or override it anytime in Settings > Cloud Backup & Restore.
 */
export const DEFAULT_GOOGLE_DRIVE_BACKUP_URL = isValidGoogleDriveWebhookUrl(
  RAW_ENV_DEFAULT_GDRIVE_URL
)
  ? RAW_ENV_DEFAULT_GDRIVE_URL
  : PERMANENT_GOOGLE_DRIVE_BACKUP_URL;

export function resolveEffectiveGdriveUrl(settingsUrl?: string): string {
  const fromSettings = String(settingsUrl || '').trim();
  if (isValidGoogleDriveWebhookUrl(fromSettings)) return fromSettings;
  const fromStorage = getStoredGdriveUrl();
  if (fromStorage) return fromStorage;
  return DEFAULT_GOOGLE_DRIVE_BACKUP_URL;
}

export function hasAutoRestoreAttempted(): boolean {
  try {
    return window.sessionStorage.getItem(SESSION_KEY_AUTO_RESTORE_ATTEMPTED) === '1';
  } catch {
    return false;
  }
}

export function markAutoRestoreAttempted(): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY_AUTO_RESTORE_ATTEMPTED, '1');
  } catch {
    // Ignore storage errors
  }
}

export function backupHasMeaningfulRecords(parsed: ParsedSchoolBackup): boolean {
  const arrayCollections = [
    parsed.students,
    parsed.staff,
    parsed.users,
    parsed.attendance,
    parsed.notices,
    parsed.admissions,
    parsed.examRoutines,
    parsed.examRoutineSheets,
    parsed.examSchedules,
    parsed.results,
    parsed.fees,
    parsed.teacherSalaries,
    parsed.schoolExpenses,
    parsed.leaves,
    parsed.certificates,
  ];
  if (arrayCollections.some((arr) => Array.isArray(arr) && arr.length > 0)) {
    return true;
  }
  return Boolean(parsed.settings && Object.keys(parsed.settings).length > 2);
}

export function getStoredGdriveUrl(): string {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_GDRIVE_URL) || '';
    if (isValidGoogleDriveWebhookUrl(raw)) {
      return raw.trim();
    }
    if (DEFAULT_GOOGLE_DRIVE_BACKUP_URL) {
      window.localStorage.setItem(STORAGE_KEY_GDRIVE_URL, DEFAULT_GOOGLE_DRIVE_BACKUP_URL);
      return DEFAULT_GOOGLE_DRIVE_BACKUP_URL;
    }
    return '';
  } catch {
    return DEFAULT_GOOGLE_DRIVE_BACKUP_URL;
  }
}

export function setStoredGdriveUrl(url: string): void {
  try {
    const clean = url.trim();
    if (!clean) {
      window.localStorage.removeItem(STORAGE_KEY_GDRIVE_URL);
      return;
    }
    if (isValidGoogleDriveWebhookUrl(clean)) {
      window.localStorage.setItem(STORAGE_KEY_GDRIVE_URL, clean);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getStoredGdriveFileId(): string {
  try {
    return (window.localStorage.getItem(STORAGE_KEY_GDRIVE_FILE_ID) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredGdriveFileId(fileId: string): void {
  try {
    const clean = String(fileId || '').trim();
    if (!clean) return;
    window.localStorage.setItem(STORAGE_KEY_GDRIVE_FILE_ID, clean);
  } catch {
    // Ignore storage quota errors
  }
}

function buildMasterFileRequestUrl(cleanUrl: string, mode: 'patch_in_place' | 'read_single'): string {
  const storedId = getStoredGdriveFileId();
  const params = new URLSearchParams();
  params.set('fileName', MASTER_DRIVE_BACKUP_FILE_NAME);
  params.set('folderName', MASTER_DRIVE_SYNC_FOLDER_NAME);
  params.set('mode', mode);
  params.set('noZip', '1');
  if (storedId) params.set('fileId', storedId);
  const sep = cleanUrl.includes('?') ? '&' : '?';
  return `${cleanUrl}${sep}${params.toString()}`;
}

export function getStoredGdriveLastSyncAt(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY_GDRIVE_LAST_SYNC) || '';
  } catch {
    return '';
  }
}

export function setStoredGdriveLastSyncAt(iso: string): void {
  try {
    if (!iso) {
      window.localStorage.removeItem(STORAGE_KEY_GDRIVE_LAST_SYNC);
      return;
    }
    window.localStorage.setItem(STORAGE_KEY_GDRIVE_LAST_SYNC, iso);
  } catch {
    // Ignore storage quota errors
  }
}

export function getGdrivePendingSync(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY_GDRIVE_PENDING) === '1';
  } catch {
    return false;
  }
}

export function setGdrivePendingSync(pending: boolean): void {
  try {
    if (pending) {
      window.localStorage.setItem(STORAGE_KEY_GDRIVE_PENDING, '1');
    } else {
      window.localStorage.removeItem(STORAGE_KEY_GDRIVE_PENDING);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function saveLocalDbSnapshot(jsonSnapshot: string): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY_LOCAL_DB_SNAPSHOT, jsonSnapshot);
    return true;
  } catch {
    // If localStorage quota is exceeded by large media, keep primary IDB snapshot intact
    return false;
  }
}

export function loadLocalDbSnapshot(): string | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_LOCAL_DB_SNAPSHOT);
    return raw && raw.trim().startsWith('{') ? raw : null;
  } catch {
    return null;
  }
}

export function hasLocalDbSnapshot(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_LOCAL_DB_SNAPSHOT);
    if (raw && raw.trim().length > 20) return true;
    const legacy = window.localStorage.getItem('ccs_school_snapshot_v1');
    return Boolean(legacy && legacy.trim().length > 20);
  } catch {
    return false;
  }
}

/**
 * Formats an ISO timestamp strictly as DD/MM/YYYY HH:mm (with optional Bengali digits).
 */
export function formatSyncTimestampDMYHM(iso?: string, lang: AppLang = 'en'): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getFullYear());
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const formatted = `${dd}/${mm}/${yyyy} ${hh}:${min}`;
  return lang === 'bn' ? fmtDigits(formatted, 'bn') : formatted;
}

/**
 * Validates and unwraps a backup JSON string returned from Google Drive Apps Script
 * (handles both raw database snapshots and `{ data: ... }` / `{ backup: ... }` wrappers).
 */
export function parseBackupSnapshot(rawText: string): ParsedSchoolBackup {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new Error('The Google Drive backup file is empty.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(
      'Invalid JSON returned from Google Drive URL. Please verify your Apps Script Web App deployment allows public GET/POST access.'
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Google Drive backup payload must be a JSON object.');
  }

  let candidate = parsed as Record<string, unknown>;
  // Unwrap common Apps Script wrappers like { ok: true, data: {...} } or { backup: "..." }
  if (candidate.data && typeof candidate.data === 'string') {
    candidate = JSON.parse(candidate.data) as Record<string, unknown>;
  } else if (candidate.data && typeof candidate.data === 'object' && !Array.isArray(candidate.data)) {
    candidate = candidate.data as Record<string, unknown>;
  } else if (candidate.backup && typeof candidate.backup === 'string') {
    candidate = JSON.parse(candidate.backup) as Record<string, unknown>;
  } else if (candidate.backup && typeof candidate.backup === 'object' && !Array.isArray(candidate.backup)) {
    candidate = candidate.backup as Record<string, unknown>;
  }

  const recognizedKeys = [
    'settings',
    'users',
    'students',
    'staff',
    'attendance',
    'notices',
    'admissions',
    'examRoutines',
    'examRoutineSheets',
    'examSchedules',
    'results',
    'fees',
    'teacherSalaries',
    'schoolExpenses',
    'leaves',
    'certificates',
    'notifications',
    'phoneRegistry',
  ];
  const hasAnyValidKey = recognizedKeys.some((k) => k in candidate);
  if (!hasAnyValidKey) {
    throw new Error(
      'No CCS School Management database records were found in the Google Drive backup file.'
    );
  }

  return candidate as ParsedSchoolBackup;
}

/**
 * Sends a real background POST (`Content-Type: text/plain`) containing the complete JSON database snapshot
 * to the configured Google Apps Script Web App URL.
 *
 * Google Apps Script executes `doPost(e)` and responds with a 302 redirect to `script.googleusercontent.com`.
 * Handles:
 *  1) Direct browser `POST` (`response.ok` / HTTP 200 / `opaque` -> immediate success)
 *  2) Hardened same-origin server proxy `/api/gdrive/sync` (only when returning valid JSON)
 *  3) Direct `no-cors` `POST` fallback to `script.google.com` (`opaque` response -> immediate success)
 */
export async function pushBackupToGoogleDrive(
  url: string,
  jsonSnapshot: string,
  options?: { isTest?: boolean }
): Promise<{ syncedAt: string; viaProxy: boolean; fileId?: string }> {
  const cleanUrl = url.trim();
  if (!isValidGoogleDriveWebhookUrl(cleanUrl)) {
    throw new Error(
      'Invalid Google Drive Auto-Backup URL. Must start with https://script.google.com/ or https://script.googleusercontent.com/'
    );
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Offline');
  }

  const storedFileId = getStoredGdriveFileId();
  const targetPostUrl = buildMasterFileRequestUrl(cleanUrl, 'patch_in_place');

  // Attach single-file in-place patch metadata without altering any school records
  let normalizedPayload = jsonSnapshot;
  try {
    const parsedObj = JSON.parse(jsonSnapshot) as Record<string, unknown>;
    if (parsedObj && typeof parsedObj === 'object' && !Array.isArray(parsedObj)) {
      parsedObj.fileName = MASTER_DRIVE_BACKUP_FILE_NAME;
      parsedObj.folderName = MASTER_DRIVE_SYNC_FOLDER_NAME;
      if (storedFileId) parsedObj.fileId = storedFileId;
      parsedObj.syncMode = 'patch_in_place';
      normalizedPayload = JSON.stringify(parsedObj);
    }
  } catch {
    // Keep original JSON string if already pre-serialized
  }

  // 1. Direct browser POST (patches single ccsc_school_master_data.json file in place)
  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18000);
    const response = await fetch(targetPostUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: normalizedPayload,
      redirect: 'follow',
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    if (
      response.ok ||
      response.type === 'opaque' ||
      response.status === 0 ||
      (response.status >= 200 && response.status < 400)
    ) {
      let returnedFileId = storedFileId;
      if (response.type !== 'opaque') {
        try {
          const respJson = (await response.json()) as { fileId?: unknown };
          if (typeof respJson?.fileId === 'string' && respJson.fileId.trim()) {
            returnedFileId = respJson.fileId.trim();
            setStoredGdriveFileId(returnedFileId);
          }
        } catch {
          // Opaque or text response from Apps Script
        }
      }
      return { syncedAt: new Date().toISOString(), viaProxy: false, fileId: returnedFileId || undefined };
    }
    if (response.status >= 400 && response.status < 500) {
      throw new Error(
        `Google Drive Web App rejected the request (HTTP ${response.status}). Ensure deployment access is set to "Anyone".`
      );
    }
  } catch (directErr) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Offline');
    }
    if (directErr instanceof Error && directErr.message.includes('rejected the request')) {
      throw directErr;
    }
  }

  // 2. Hardened server-side proxy fallback (patches ccsc_school_master_data.json in place)
  try {
    const proxyController = new AbortController();
    const proxyTimeoutId = window.setTimeout(() => proxyController.abort(), 18000);
    const proxyRes = await fetch('/api/gdrive/sync', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        url: options?.isTest ? cleanUrl : undefined,
        fileName: MASTER_DRIVE_BACKUP_FILE_NAME,
        folderName: MASTER_DRIVE_SYNC_FOLDER_NAME,
        fileId: storedFileId || undefined,
        mode: 'patch_in_place',
        snapshot: normalizedPayload,
        isTest: Boolean(options?.isTest),
      }),
      signal: proxyController.signal,
    });
    window.clearTimeout(proxyTimeoutId);

    const contentType = (proxyRes.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const proxyData = (await proxyRes.json().catch(() => ({}))) as {
        ok?: boolean;
        syncedAt?: string;
        fileId?: string;
        error?: string;
      };
      if (proxyRes.ok && proxyData.ok) {
        if (typeof proxyData.fileId === 'string' && proxyData.fileId.trim()) {
          setStoredGdriveFileId(proxyData.fileId.trim());
        }
        return {
          syncedAt: proxyData.syncedAt || new Date().toISOString(),
          viaProxy: true,
          fileId: proxyData.fileId || storedFileId || undefined,
        };
      }
      if (proxyRes.status === 400 && proxyData.error) {
        throw new Error(proxyData.error);
      }
    }
  } catch (proxyErr) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Offline');
    }
    if (proxyErr instanceof Error && proxyErr.message.includes('Invalid Google Drive')) {
      throw proxyErr;
    }
  }

  // 3. Direct `no-cors` fallback to script.google.com (works in all browsers & Android APK WebViews)
  try {
    const fallbackController = new AbortController();
    const fallbackTimeoutId = window.setTimeout(() => fallbackController.abort(), 18000);
    const opaqueResponse = await fetch(targetPostUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: normalizedPayload,
      redirect: 'follow',
      signal: fallbackController.signal,
    });
    window.clearTimeout(fallbackTimeoutId);

    if (
      opaqueResponse.ok ||
      opaqueResponse.type === 'opaque' ||
      opaqueResponse.status === 0 ||
      (opaqueResponse.status >= 200 && opaqueResponse.status < 400)
    ) {
      return { syncedAt: new Date().toISOString(), viaProxy: false, fileId: storedFileId || undefined };
    }
    throw new Error(
      `Google Drive sync failed (HTTP ${opaqueResponse.status}). Ensure your Web App deployment allows public access.`
    );
  } catch (fallbackErr) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Offline');
    }
    throw new Error(
      fallbackErr instanceof Error && fallbackErr.message
        ? fallbackErr.message
        : 'Unable to reach Google Drive Web App URL. Please check your internet connection.'
    );
  }
}

/**
 * Fetches (`GET`) the single persistent `ccsc_school_master_data.json` file from Google Drive.
 * Uses direct browser GET first (with cache-busting params), with hardened server-side proxy fallback.
 */
export async function fetchBackupFromGoogleDrive(url: string): Promise<{
  rawJson: string;
  parsed: ParsedSchoolBackup;
}> {
  const cleanUrl = url.trim();
  if (!isValidGoogleDriveWebhookUrl(cleanUrl)) {
    throw new Error(
      'Invalid Google Drive Auto-Backup URL. Must start with https://script.google.com/ or https://script.googleusercontent.com/'
    );
  }

  const storedFileId = getStoredGdriveFileId();
  const targetGetUrl = appendCacheBustParams(buildMasterFileRequestUrl(cleanUrl, 'read_single'));

  // 1. Direct browser GET with cache-busting timestamp/version query params
  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 16000);
    const res = await fetch(targetGetUrl, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);
    if (res.ok) {
      const text = await res.text();
      const parsed = parseBackupSnapshot(text);
      if (typeof parsed.fileId === 'string' && parsed.fileId.trim()) {
        setStoredGdriveFileId(parsed.fileId.trim());
      }
      return { rawJson: JSON.stringify(parsed), parsed };
    }
  } catch {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('You are currently offline. Please connect to the internet to sync with Google Drive.');
    }
    // Fall back to hardened proxy if CORS redirect blocked direct browser GET
  }

  // 2. Hardened server-side proxy GET
  const proxyRes = await fetch(appendCacheBustParams('/api/gdrive/restore'), {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      url: cleanUrl,
      fileName: MASTER_DRIVE_BACKUP_FILE_NAME,
      folderName: MASTER_DRIVE_SYNC_FOLDER_NAME,
      fileId: storedFileId || undefined,
    }),
  });
  const contentType = (proxyRes.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Unable to download master sync file from Google Drive. Ensure your Apps Script Web App deployment access is set to "Anyone".'
    );
  }
  const proxyData = (await proxyRes.json().catch(() => ({}))) as {
    ok?: boolean;
    rawJson?: string;
    error?: string;
  };
  if (!proxyRes.ok || !proxyData.ok || !proxyData.rawJson) {
    throw new Error(
      proxyData.error || `Failed to download master sync file from Google Drive (HTTP ${proxyRes.status}).`
    );
  }
  const parsed = parseBackupSnapshot(proxyData.rawJson);
  if (typeof parsed.fileId === 'string' && parsed.fileId.trim()) {
    setStoredGdriveFileId(parsed.fileId.trim());
  }
  return { rawJson: JSON.stringify(parsed), parsed };
}
