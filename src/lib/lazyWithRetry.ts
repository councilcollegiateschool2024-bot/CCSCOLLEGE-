import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const CHUNK_RELOAD_GUARD_KEY = 'ccs_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export function isDynamicImportError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : String((error as { message?: unknown })?.message || error || '');
  return (
    /failed to fetch dynamically imported module/i.test(msg) ||
    /importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /loading chunk [\d\w-]+ failed/i.test(msg) ||
    /chunkloaderror/i.test(msg) ||
    /unable to preload css/i.test(msg)
  );
}

export function attemptGuardedChunkReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
    const lastReloadAt = raw ? Number(raw) : 0;
    const now = Date.now();
    if (Number.isFinite(lastReloadAt) && lastReloadAt > 0 && now - lastReloadAt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
  } catch {
    // sessionStorage unavailable; still avoid blind loops
    return false;
  }
  window.location.reload();
  return true;
}

const RETRY_DELAYS_MS = [300, 800, 1500];

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err)) {
          throw err;
        }
        if (attempt < RETRY_DELAYS_MS.length) {
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        }
      }
    }

    if (attemptGuardedChunkReload()) {
      // Keep Suspense fallback active while the browser reloads fresh assets
      return new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  });
}
