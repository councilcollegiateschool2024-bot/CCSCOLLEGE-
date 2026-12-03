/**
 * Persistent local security metadata store (localStorage + IndexedDB).
 * Stores ONLY non-reversible sync metadata (never plaintext passwords)
 * alongside the authoritative server-side database.
 */

const LS_KEY = 'ccs_credential_sync_registry_v1';
const IDB_NAME = 'ccs_school_persistent_store';
const IDB_VERSION = 1;
const IDB_STORE = 'credential_meta';

export interface CredentialSyncRecord {
  normalizedPhone: string;
  uid?: string;
  customPasswordSet: boolean;
  passwordUpdatedAt: string;
  fingerprint: string;
}

async function computeNonReversibleFingerprint(
  normalizedPhone: string,
  updatedAt: string
): Promise<string> {
  const payload = `ccs_v1|${normalizedPhone}|${updatedAt}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(payload);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below if WebCrypto subtle is unavailable
  }
  return `${normalizedPhone.replace(/\D/g, '')}_${Date.parse(updatedAt) || Date.now()}`;
}

function openSecurityIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      resolve(null);
      return;
    }
    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'normalizedPhone' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeLocalStorageRegistry(record: CredentialSyncRecord): void {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    const map: Record<string, CredentialSyncRecord> = raw ? JSON.parse(raw) : {};
    map[record.normalizedPhone] = record;
    window.localStorage.setItem(LS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

async function writeIndexedDbRecord(record: CredentialSyncRecord): Promise<void> {
  const db = await openSecurityIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function persistPasswordChangeLocally(
  normalizedPhone: string,
  uid?: string
): Promise<void> {
  const cleanPhone = (normalizedPhone || '').trim();
  if (!cleanPhone) return;
  const passwordUpdatedAt = new Date().toISOString();
  const fingerprint = await computeNonReversibleFingerprint(cleanPhone, passwordUpdatedAt);
  const record: CredentialSyncRecord = {
    normalizedPhone: cleanPhone,
    uid,
    customPasswordSet: true,
    passwordUpdatedAt,
    fingerprint,
  };
  writeLocalStorageRegistry(record);
  await writeIndexedDbRecord(record);
}
