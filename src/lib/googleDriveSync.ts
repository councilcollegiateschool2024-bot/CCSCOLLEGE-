import type { AppLang } from './i18n';
import { fmtDigits } from './i18n';
import { appendCacheBustParams } from './appVersion';

const STORAGE_KEY_GDRIVE_URL = 'ccs_gdrive_backup_url_v1';
const STORAGE_KEY_GDRIVE_LAST_SYNC = 'ccs_gdrive_last_sync_at_v1';
const STORAGE_KEY_GDRIVE_PENDING = 'ccs_gdrive_pending_sync_v1';
const STORAGE_KEY_LOCAL_DB_SNAPSHOT = 'ccs_local_db_snapshot_v1';
const SESSION_KEY_AUTO_RESTORE_ATTEMPTED = 'ccs_gdrive_auto_restore_attempted_v1';

const ALLOWED_GDRIVE_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

export interface ParsedSchoolBackup {
  version?: number;
  exportedAt?: string;
  schoolId?: string;
  marksWipeVersion?: string;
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
}

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `// Paste into script.google.com -> Deploy -> New deployment -> Web app (Execute as: Me, Access: Anyone)
const BACKUP_FILE_NAME = 'CCS_School_Management_Backup.json';

function getOrCreateBackupFile() {
  const files = DriveApp.getFilesByName(BACKUP_FILE_NAME);
  if (files.hasNext()) return files.next();
  return DriveApp.createFile(BACKUP_FILE_NAME, '{}', MimeType.PLAIN_TEXT);
}

function doPost(e) {
  const content = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
  const file = getOrCreateBackupFile();
  file.setContent(content);
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, updatedAt: new Date().toISOString() }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  const file = getOrCreateBackupFile();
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
): Promise<{ syncedAt: string; viaProxy: boolean }> {
  const cleanUrl = url.trim();
  if (!isValidGoogleDriveWebhookUrl(cleanUrl)) {
    throw new Error(
      'Invalid Google Drive Auto-Backup URL. Must start with https://script.google.com/ or https://script.googleusercontent.com/'
    );
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Offline');
  }

  // 1. Direct browser POST with Content-Type: text/plain (simple request avoids CORS preflight)
  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18000);
    const response = await fetch(cleanUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: jsonSnapshot,
      redirect: 'follow',
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    // Treat any HTTP 2xx (including HTTP 200), 3xx redirect from Apps Script, or opaque response as success
    if (
      response.ok ||
      response.type === 'opaque' ||
      response.status === 0 ||
      (response.status >= 200 && response.status < 400)
    ) {
      return { syncedAt: new Date().toISOString(), viaProxy: false };
    }
    // Explicit 4xx rejection from Google Apps Script deployment permissions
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
    // Google Apps Script 302 redirect to script.googleusercontent.com can trigger a browser CORS error;
    // proceed to server proxy or no-cors fallback below.
  }

  // 2. Hardened server-side proxy fallback (when Express backend & session are available)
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
        snapshot: jsonSnapshot,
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
        error?: string;
      };
      if (proxyRes.ok && proxyData.ok) {
        return {
          syncedAt: proxyData.syncedAt || new Date().toISOString(),
          viaProxy: true,
        };
      }
      // Only stop immediately on explicit validation errors (HTTP 400)
      if (proxyRes.status === 400 && proxyData.error) {
        throw new Error(proxyData.error);
      }
    }
    // If proxy returned non-JSON (e.g. SPA HTML HTTP 200 in static/APK mode) or 401/502,
    // fall through cleanly to direct no-cors POST below instead of throwing a false "HTTP 200" error.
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
    const opaqueResponse = await fetch(cleanUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: jsonSnapshot,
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
      return { syncedAt: new Date().toISOString(), viaProxy: false };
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
 * Fetches (`GET`) the latest saved JSON backup snapshot from the Google Drive Apps Script Web App URL.
 * Uses direct browser GET first, with hardened server-side proxy fallback (`/api/gdrive/restore`) for CORS redirects.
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

  // 1. Direct browser GET with cache-busting timestamp/version query params
  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);
    const res = await fetch(appendCacheBustParams(cleanUrl), {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);
    if (res.ok) {
      const text = await res.text();
      const parsed = parseBackupSnapshot(text);
      return { rawJson: JSON.stringify(parsed), parsed };
    }
  } catch {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('You are currently offline. Please connect to the internet to restore from Google Drive.');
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
    body: JSON.stringify({ url: cleanUrl }),
  });
  const contentType = (proxyRes.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Unable to download backup from Google Drive. Ensure your Apps Script Web App deployment access is set to "Anyone".'
    );
  }
  const proxyData = (await proxyRes.json().catch(() => ({}))) as {
    ok?: boolean;
    rawJson?: string;
    error?: string;
  };
  if (!proxyRes.ok || !proxyData.ok || !proxyData.rawJson) {
    throw new Error(
      proxyData.error || `Failed to download backup from Google Drive (HTTP ${proxyRes.status}).`
    );
  }
  const parsed = parseBackupSnapshot(proxyData.rawJson);
  return { rawJson: JSON.stringify(parsed), parsed };
}
