export interface StoredStudentMarkDraft {
  written: string;
  oral: string;
  practical: string;
  updatedAt: number;
}

export type DraftMarksStore = Record<string, Record<string, StoredStudentMarkDraft>>;

const STORAGE_KEY_MARK_DRAFTS = 'ccs_mark_entry_draft_marks_v1';

/**
 * Deterministic key isolating Mark Entry drafts per
 * `${year}_${examId}_${className}_${subjectId}` (plus optional Tutorial date).
 */
export function buildMarkDraftKey(
  year: string,
  examId: string,
  className: string,
  subjectId: string,
  tutorialDate?: string
): string {
  const cleanYear = String(year || '').trim();
  const cleanExam = String(examId || '').trim();
  const cleanTut = String(tutorialDate || '').trim();
  const cleanClass = String(className || '').trim();
  const cleanSub = String(subjectId || '').trim();
  if (!cleanYear || !cleanExam || !cleanClass || !cleanSub) return '';
  const examSegment = cleanTut ? `${cleanExam}_${cleanTut}` : cleanExam;
  return `${cleanYear}_${examSegment}_${cleanClass}_${cleanSub}`;
}

export function readAllMarkDrafts(): DraftMarksStore {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_MARK_DRAFTS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as DraftMarksStore;
  } catch {
    return {};
  }
}

function writeAllMarkDrafts(store: DraftMarksStore): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(store);
    if (keys.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY_MARK_DRAFTS);
      return;
    }
    window.localStorage.setItem(STORAGE_KEY_MARK_DRAFTS, JSON.stringify(store));
  } catch {
    // Ignore storage quota / private-mode errors gracefully
  }
}

export function readMarkDraftBucket(
  contextKey: string
): Record<string, StoredStudentMarkDraft> {
  if (!contextKey) return {};
  const all = readAllMarkDrafts();
  return all[contextKey] || {};
}

export function saveStudentMarkDraft(
  contextKey: string,
  studentId: string,
  draft: { written: string; oral: string; practical: string }
): void {
  if (!contextKey || !studentId) return;
  const all = readAllMarkDrafts();
  const bucket = { ...(all[contextKey] || {}) };
  bucket[studentId] = {
    written: draft.written,
    oral: draft.oral,
    practical: draft.practical,
    updatedAt: Date.now(),
  };
  all[contextKey] = bucket;
  writeAllMarkDrafts(all);
}

export function clearStudentMarkDraft(contextKey: string, studentId: string): void {
  if (!contextKey || !studentId) return;
  const all = readAllMarkDrafts();
  const bucket = all[contextKey];
  if (!bucket || !(studentId in bucket)) return;
  const nextBucket = { ...bucket };
  delete nextBucket[studentId];
  if (Object.keys(nextBucket).length === 0) {
    delete all[contextKey];
  } else {
    all[contextKey] = nextBucket;
  }
  writeAllMarkDrafts(all);
}

export function clearMarkDraftContext(contextKey: string): void {
  if (!contextKey) return;
  const all = readAllMarkDrafts();
  if (!(contextKey in all)) return;
  delete all[contextKey];
  writeAllMarkDrafts(all);
}
