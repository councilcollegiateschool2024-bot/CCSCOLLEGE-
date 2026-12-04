declare const __APP_BUILD_VERSION__: string | undefined;

export const APP_BUILD_VERSION: string =
  typeof __APP_BUILD_VERSION__ === 'string' && __APP_BUILD_VERSION__.trim()
    ? __APP_BUILD_VERSION__.trim()
    : 'ccs-2026.12.04-v1';

export const APP_CONFIG = {
  app_build_version: APP_BUILD_VERSION,
} as const;

const STORAGE_KEY_APP_BUILD_VERSION = 'app_build_version';
const SESSION_KEY_RELOADED_VERSION = 'ccs_reloaded_for_build_version';
const REMOTE_CHECK_THROTTLE_MS = 60_000;

let lastRemoteVersionCheckAt = 0;
let listenersBound = false;

/**
 * Appends build version + timestamp query parameters to a URL so browsers,
 * proxies, and Android WebViews never return stale cached responses.
 */
export function appendCacheBustParams(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return trimmed;
  const bust = `_v=${encodeURIComponent(APP_BUILD_VERSION)}&_t=${Date.now()}`;
  const hashIndex = trimmed.indexOf('#');
  const basePart = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
  const hashPart = hashIndex >= 0 ? trimmed.slice(hashIndex) : '';
  const separator = basePart.includes('?') ? '&' : '?';
  return `${basePart}${separator}${bust}${hashPart}`;
}

/**
 * Unregisters all Service Workers and clears browser Cache Storage entries
 * WITHOUT ever modifying localStorage, sessionStorage, or IndexedDB records.
 */
export async function clearServiceWorkersAndCaches(): Promise<boolean> {
  let clearedAnything = false;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      if (registrations.length > 0) {
        await Promise.all(
          registrations.map(async (registration) => {
            try {
              const unregistered = await registration.unregister();
              if (unregistered) clearedAnything = true;
            } catch {
              // Ignore individual unregistration errors
            }
          })
        );
      }
    } catch {
      // Ignore environments where ServiceWorker API is restricted
    }
  }

  if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
    try {
      const cacheKeys = await window.caches.keys();
      if (cacheKeys.length > 0) {
        await Promise.all(
          cacheKeys.map(async (key) => {
            try {
              const deleted = await window.caches.delete(key);
              if (deleted) clearedAnything = true;
            } catch {
              // Ignore individual cache deletion errors
            }
          })
        );
      }
    } catch {
      // Ignore environments where Cache Storage is unavailable
    }
  }

  return clearedAnything;
}

function getSafeLocalStorageItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setSafeLocalStorageItem(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore quota or storage restriction errors
  }
}

function getSafeSessionStorageItem(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function setSafeSessionStorageItem(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage restriction errors
  }
}

/**
 * Checks the deployed `./version.json` manifest (with no-store + cache-busting query)
 * so if an aggressive browser or Android WebView served an older cached HTML/JS bundle,
 * the app automatically clears caches and triggers a single seamless reload while
 * keeping all localStorage sessions and school records intact.
 */
export async function checkRemoteVersionAndReload(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (APP_BUILD_VERSION === 'ccs-dev') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const now = Date.now();
  if (!force && now - lastRemoteVersionCheckAt < REMOTE_CHECK_THROTTLE_MS) {
    return false;
  }
  lastRemoteVersionCheckAt = now;

  try {
    const versionUrl = appendCacheBustParams('./version.json');
    const res = await fetch(versionUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) return false;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) return false;

    const payload = (await res.json()) as { app_build_version?: unknown };
    const remoteVersion =
      typeof payload?.app_build_version === 'string' ? payload.app_build_version.trim() : '';

    if (
      !remoteVersion ||
      remoteVersion === 'ccs-dev' ||
      remoteVersion === APP_BUILD_VERSION
    ) {
      return false;
    }

    if (getSafeSessionStorageItem(SESSION_KEY_RELOADED_VERSION) === remoteVersion) {
      return false;
    }

    setSafeLocalStorageItem(STORAGE_KEY_APP_BUILD_VERSION, remoteVersion);
    setSafeSessionStorageItem(SESSION_KEY_RELOADED_VERSION, remoteVersion);
    await clearServiceWorkersAndCaches();
    window.location.reload();
    return true;
  } catch {
    // Offline or local-only mode — stay seamlessly on current bundle
    return false;
  }
}

function bindForegroundVersionListeners(): void {
  if (typeof window === 'undefined' || listenersBound) return;
  listenersBound = true;

  const handleResume = () => {
    if (document.visibilityState === 'visible') {
      void checkRemoteVersionAndReload(false);
    }
  };

  document.addEventListener('visibilitychange', handleResume);
  window.addEventListener('online', () => {
    void checkRemoteVersionAndReload(false);
  });
}

/**
 * Runs on every app boot:
 * 1. Unregisters any existing Service Workers and clears outdated Cache Storage
 *    without touching localStorage.
 * 2. Compares APP_CONFIG.app_build_version against localStorage's `app_build_version`.
 *    When a new build version is detected, updates the stored version key and triggers
 *    a single guarded soft reload while preserving all login sessions & school data.
 * 3. Schedules a live `version.json` check to catch stale WebView-cached HTML shells.
 */
export async function initFreshAssetsAndVersionCheck(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const lastSeenVersion = getSafeLocalStorageItem(STORAGE_KEY_APP_BUILD_VERSION);
  const currentVersion = APP_CONFIG.app_build_version;

  // Always clean up any legacy Service Workers or Cache Storage buckets without touching localStorage
  const clearedStaleCache = await clearServiceWorkersAndCaches();

  if (lastSeenVersion && lastSeenVersion !== currentVersion) {
    setSafeLocalStorageItem(STORAGE_KEY_APP_BUILD_VERSION, currentVersion);
    if (getSafeSessionStorageItem(SESSION_KEY_RELOADED_VERSION) !== currentVersion) {
      setSafeSessionStorageItem(SESSION_KEY_RELOADED_VERSION, currentVersion);
      window.location.reload();
      return true;
    }
  } else if (!lastSeenVersion) {
    setSafeLocalStorageItem(STORAGE_KEY_APP_BUILD_VERSION, currentVersion);
    // If an outdated Service Worker or Cache bucket was just purged on upgrade from an unversioned build,
    // reload once cleanly so the browser fetches fresh uncached assets.
    if (clearedStaleCache && getSafeSessionStorageItem(SESSION_KEY_RELOADED_VERSION) !== currentVersion) {
      setSafeSessionStorageItem(SESSION_KEY_RELOADED_VERSION, currentVersion);
      window.location.reload();
      return true;
    }
  }

  bindForegroundVersionListeners();
  void checkRemoteVersionAndReload(true);
  return false;
}
