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

/**
 * Appends build version + timestamp query parameters to a URL so browsers,
 * proxies, and Android WebViews never return stale cached responses.
 */
export function appendCacheBustParams(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return trimmed;
  const ts = Date.now();
  const bust = `v=${ts}&_v=${encodeURIComponent(APP_BUILD_VERSION)}`;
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

export interface InPlaceAppUpdateResult {
  clearedCaches: boolean;
  manifestFetched: boolean;
  remoteVersion: string;
  previousVersion: string;
  hasNewerVersion: boolean;
  checkedAt: string;
}

/**
 * Performs a safe, non-destructive in-place app update triggered by the Update button:
 * 1. Unregisters outdated Service Workers and deletes all HTTP Cache Storage buckets
 *    WITHOUT ever touching localStorage or IndexedDB school records / login credentials.
 * 2. Re-fetches the latest manifest (`./manifest.json?v=<ts>`) and version metadata
 *    (`./version.json?v=<ts>` / `/api/version?v=<ts>`) with `cache: 'no-store'`.
 * 3. Updates the recorded version marker without forcing a disruptive full-page reload.
 */
export async function performInPlaceAppUpdate(): Promise<InPlaceAppUpdateResult> {
  const previousVersion = getSafeLocalStorageItem(STORAGE_KEY_APP_BUILD_VERSION) || APP_BUILD_VERSION;
  const clearedCaches = await clearServiceWorkersAndCaches();

  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return {
      clearedCaches,
      manifestFetched: false,
      remoteVersion: previousVersion,
      previousVersion,
      hasNewerVersion: false,
      checkedAt: new Date().toISOString(),
    };
  }

  const ts = Date.now();
  const noCacheInit: RequestInit = {
    method: 'GET',
    cache: 'no-store',
    headers: {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
    },
  };

  let manifestFetched = false;
  let remoteVersion = APP_BUILD_VERSION;

  const [manifestRes, versionRes] = await Promise.allSettled([
    fetch(`./manifest.json?v=${ts}`, noCacheInit),
    fetch(`./version.json?v=${ts}`, noCacheInit).then(async (res) => {
      if (res.ok && (res.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
        return res;
      }
      return fetch(`/api/version?v=${ts}`, noCacheInit);
    }),
  ]);

  if (manifestRes.status === 'fulfilled' && manifestRes.value.ok) {
    try {
      await manifestRes.value.json();
      manifestFetched = true;
    } catch {
      manifestFetched = true;
    }
  }

  if (versionRes.status === 'fulfilled' && versionRes.value.ok) {
    try {
      const contentType = (versionRes.value.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        const payload = (await versionRes.value.json()) as { app_build_version?: unknown };
        const parsedVersion =
          typeof payload?.app_build_version === 'string' ? payload.app_build_version.trim() : '';
        if (parsedVersion) {
          remoteVersion = parsedVersion;
        }
      }
    } catch {
      // Keep current version label if JSON parse fails
    }
  }

  const hasNewerVersion = Boolean(remoteVersion && remoteVersion !== previousVersion);
  if (remoteVersion) {
    setSafeLocalStorageItem(STORAGE_KEY_APP_BUILD_VERSION, remoteVersion);
  }

  return {
    clearedCaches,
    manifestFetched,
    remoteVersion,
    previousVersion,
    hasNewerVersion,
    checkedAt: new Date().toISOString(),
  };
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

/**
 * Runs on every app boot:
 * 1. Unregisters any existing Service Workers and clears outdated Cache Storage
 *    without touching localStorage.
 * 2. Compares APP_CONFIG.app_build_version against localStorage's `app_build_version`.
 *    When a new build version is detected, updates the stored version key and triggers
 *    a single guarded soft reload while preserving all login sessions & school data.
 * 3. Never reloads mid-session on focus/visibilitychange/online so open forms are never wiped.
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

  return false;
}
