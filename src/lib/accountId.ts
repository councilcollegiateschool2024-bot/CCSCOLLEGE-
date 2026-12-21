export type AccountIdPrefix = 'STU' | 'TCH' | 'GRD' | 'STF' | 'USR';

function normText(v?: unknown): string {
  return String(v || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function resolveIdYear(sessionYear?: string): string {
  const m = String(sessionYear || '').match(/\b(20\d{2})\b/);
  if (m) return m[1];
  return String(new Date().getFullYear());
}

function randomUniqueSegment(length = 8): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '').slice(0, length).toUpperCase();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(Math.ceil(length / 2));
      crypto.getRandomValues(bytes);
      return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, length)
        .toUpperCase();
    }
  } catch {
    // fallback below
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
    .replace(/[^a-z0-9]/gi, '')
    .slice(-length)
    .toUpperCase()
    .padEnd(length, 'X');
}

/**
 * Generates a globally unique, immutable account ID in the canonical format
 * `CCSC-<PREFIX>-<YEAR>-<UUID_HEX>` (e.g., `CCSC-STU-2026-A4F91C2B`).
 * NEVER derives an ID from a phone number, roll number, or name.
 */
export function generateUniqueAccountId(
  prefix: AccountIdPrefix,
  existingIds: Iterable<string> = [],
  sessionYear?: string
): string {
  const year = resolveIdYear(sessionYear);
  const existingSet = new Set<string>();
  for (const raw of existingIds) {
    const clean = String(raw || '').trim().toUpperCase();
    if (clean) existingSet.add(clean);
  }
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const seg = randomUniqueSegment(8);
    const candidate = `CCSC-${prefix}-${year}-${seg}`;
    if (!existingSet.has(candidate.toUpperCase())) {
      return candidate;
    }
  }
  return `CCSC-${prefix}-${year}-${randomUniqueSegment(12)}`;
}

/**
 * Generates a strictly unique, immutable studentId (`CCSC-STU-<YEAR>-<UUID_HEX>`).
 */
export function generateUniqueStudentId(
  existingStudents: Array<{ id?: string }>,
  sessionYear?: string
): string {
  return generateUniqueAccountId(
    'STU',
    existingStudents.map((s) => String(s?.id || '')),
    sessionYear
  );
}

/**
 * Determines whether two records sharing the same ID actually represent two DIFFERENT
 * people (e.g., siblings who accidentally collided onto the same ID in legacy storage).
 */
export function areDistinctPeopleWithSameId(
  a: { fullName?: unknown; fullNameBn?: unknown; className?: unknown; rollNumber?: unknown; role?: unknown },
  b: { fullName?: unknown; fullNameBn?: unknown; className?: unknown; rollNumber?: unknown; role?: unknown }
): boolean {
  const nameA = normText(a?.fullName || a?.fullNameBn);
  const nameB = normText(b?.fullName || b?.fullNameBn);
  if (nameA && nameB && nameA !== nameB) {
    return true;
  }
  const roleA = normText(a?.role);
  const roleB = normText(b?.role);
  if (roleA && roleB && roleA !== roleB) {
    return true;
  }
  const clsA = normText(a?.className);
  const clsB = normText(b?.className);
  const rollA = normText(a?.rollNumber);
  const rollB = normText(b?.rollNumber);
  if (clsA && clsB && clsA !== clsB && rollA && rollB && rollA !== rollB) {
    return true;
  }
  return false;
}

/**
 * Startup & sync non-destructive ID integrity repair:
 * - If any record lacks an `id`, assigns a fresh unique immutable ID immediately.
 * - If any two records accidentally share the same `id`, assigns the duplicate record
 *   a fresh unique ID immediately WITHOUT deleting or merging either record.
 */
export function ensureUniqueRecordIds<
  T extends {
    id?: string;
    uid?: string;
    fullName?: string;
    fullNameBn?: string;
    session?: string;
    className?: string;
    rollNumber?: string;
    role?: string;
    roleType?: string;
  }
>(
  records: T[],
  prefix: AccountIdPrefix,
  options?: { isUserCollection?: boolean; defaultSessionYear?: string }
): { records: T[]; changed: boolean; assignedNewIds: Array<{ oldId: string; newId: string; fullName?: string }> } {
  if (!Array.isArray(records) || records.length === 0) {
    return { records: Array.isArray(records) ? records : [], changed: false, assignedNewIds: [] };
  }
  const isUserCollection = Boolean(options?.isUserCollection);
  const seenIds = new Set<string>();
  const allExisting = new Set<string>();
  for (const r of records) {
    const rawId = String((isUserCollection ? r?.uid || r?.id : r?.id) || '').trim();
    if (rawId) allExisting.add(rawId.toUpperCase());
  }

  let changed = false;
  const assignedNewIds: Array<{ oldId: string; newId: string; fullName?: string }> = [];
  const nextRecords: T[] = records.map((rec) => {
    if (!rec || typeof rec !== 'object') return rec;
    const rawId = String((isUserCollection ? rec.uid || rec.id : rec.id) || '').trim();
    const upperKey = rawId.toUpperCase();

    const effectivePrefix: AccountIdPrefix =
      isUserCollection && rec.role === 'teacher'
        ? 'TCH'
        : isUserCollection && rec.role === 'student'
          ? 'USR'
          : prefix === 'STF' && rec.roleType === 'teacher'
            ? 'TCH'
            : prefix;

    if (!rawId || seenIds.has(upperKey)) {
      const freshId = generateUniqueAccountId(
        effectivePrefix,
        allExisting,
        rec.session || options?.defaultSessionYear
      );
      allExisting.add(freshId.toUpperCase());
      seenIds.add(freshId.toUpperCase());
      changed = true;
      assignedNewIds.push({ oldId: rawId, newId: freshId, fullName: rec.fullName });
      if (isUserCollection) {
        return { ...rec, id: freshId, uid: freshId };
      }
      return { ...rec, id: freshId };
    }

    seenIds.add(upperKey);
    if (isUserCollection && (rec.id !== rawId || rec.uid !== rawId)) {
      changed = true;
      return { ...rec, id: rawId, uid: rawId };
    }
    return rec;
  });

  return { records: nextRecords, changed, assignedNewIds };
}
