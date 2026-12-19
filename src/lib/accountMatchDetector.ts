import type {
  AdmissionRecord,
  StaffMember,
  StudentRecord,
  UserProfile,
} from '../types';
import { isSamePhone, normalizeBdPhone, toAsciiPhoneDigits } from './phone';
import { extractEducationYear, normalizeClassNameKey } from './utils';

export type AccountMatchField = 'identity_doc' | 'phone' | 'name' | 'class_roll' | 'dob';

export type AccountMatchReason = 'unique_id' | 'full_profile' | 'both';

export type AccountEntityKind = 'student' | 'staff' | 'user' | 'admission';

export interface MatchedAccountSnapshot {
  kind: AccountEntityKind;
  id: string;
  entityKey: string;
  fullName: string;
  fullNameBn?: string;
  roleLabel: string;
  roleLabelBn: string;
  status?: string;
  phoneDisplay: string;
  normalizedPhones: string[];
  className?: string;
  section?: string;
  rollNumber?: string;
  session?: string;
  designation?: string;
  fatherName?: string;
  motherName?: string;
  guardianName?: string;
  identityNumber?: string;
  identityDocLabel?: string;
  dateOfBirth?: string;
  gender?: string;
  address?: string;
  avatarUrl?: string;
  createdAt?: string;
  updatedAt?: string;
  linkedUserId?: string;
  linkedStudentId?: string;
}

export interface MatchedFieldDetail {
  field: AccountMatchField;
  value: string;
}

export interface AccountMatchPair {
  pairKey: string;
  matchReason: AccountMatchReason;
  accountA: MatchedAccountSnapshot;
  accountB: MatchedAccountSnapshot;
  matchedFields: MatchedFieldDetail[];
  matchedFieldsSignature: string;
}

export interface DismissedAccountMatchEntry {
  pairKey: string;
  matchedFieldsSignature: string;
  dismissedAt: string;
  dismissedBy?: string;
}

export const ACCOUNT_MATCH_REF_PREFIX = 'acct_match::';
const DISMISSED_MATCHES_STORAGE_KEY = 'ccs_dismissed_account_matches_v1';
const ALERTED_MATCHES_STORAGE_KEY = 'ccs_alerted_account_matches_v1';

const GENERIC_PLACEHOLDER_NAMES = new Set([
  'student',
  'teacher',
  'staff',
  'user',
  'unknown',
  'test',
  'n/a',
  'na',
  'none',
]);

export function extractMatchPairKeyFromRef(ref?: string | null): string | null {
  const raw = String(ref || '').trim();
  if (!raw.startsWith(ACCOUNT_MATCH_REF_PREFIX)) return null;
  const key = raw.slice(ACCOUNT_MATCH_REF_PREFIX.length).trim();
  return key || null;
}

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function buildCanonicalMatchPairKey(entityKeyA: string, entityKeyB: string): string {
  const [first, second] = entityKeyA <= entityKeyB ? [entityKeyA, entityKeyB] : [entityKeyB, entityKeyA];
  const combined = `${first}||${second}`;
  const h1 = fnv1aHex(combined, 0x811c9dc5);
  const h2 = fnv1aHex(`${second}::${first}`, 0x9e3779b9);
  return `mp_${h1}_${h2}`;
}

function normalizeNameForMatch(raw?: string | null): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (cleaned.length < 3) return '';
  if (GENERIC_PLACEHOLDER_NAMES.has(cleaned)) return '';
  return cleaned;
}

function normalizeRollForMatch(raw?: string | null): string {
  const ascii = toAsciiPhoneDigits(raw).trim();
  if (!ascii) return '';
  const digits = ascii.replace(/\D/g, '');
  if (digits) {
    return String(Number.parseInt(digits, 10));
  }
  return ascii.toLowerCase();
}

function normalizeIdentityDocDigits(raw?: string | null): string {
  const trimmed = toAsciiPhoneDigits(raw).trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) return '';
  // Reject placeholder all-zero numbers
  if (/^0+$/.test(digits)) return '';
  return digits;
}

function normalizeDobForMatch(raw?: string | null): string {
  const cleaned = toAsciiPhoneDigits(raw).trim();
  if (!cleaned) return '';
  // YYYY-MM-DD or YYYY/MM/DD
  const ymd = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return cleaned.toLowerCase();
}

function extractNormalizedPhones(...rawValues: Array<string | undefined | null>): string[] {
  const set = new Set<string>();
  for (const raw of rawValues) {
    const norm = normalizeBdPhone(raw);
    if (norm && norm.length >= 10) {
      set.add(norm);
    }
  }
  return Array.from(set);
}

function toIsoDateLabel(raw: unknown): string | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return new Date(raw).toISOString();
  }
  if (typeof raw === 'object' && raw !== null) {
    const ts = raw as { toDate?: () => Date; seconds?: number };
    if (typeof ts.toDate === 'function') {
      try {
        return ts.toDate().toISOString();
      } catch {
        return undefined;
      }
    }
    if (typeof ts.seconds === 'number') {
      return new Date(ts.seconds * 1000).toISOString();
    }
  }
  return undefined;
}

function formatRoleLabels(role?: string): { en: string; bn: string } {
  switch (role) {
    case 'headteacher':
      return { en: 'Headteacher', bn: 'প্রধান শিক্ষক' };
    case 'assistant_headteacher':
      return { en: 'Assistant Headteacher', bn: 'সহকারী প্রধান শিক্ষক' };
    case 'admin':
      return { en: 'Admin', bn: 'অ্যাডমিন' };
    case 'teacher':
      return { en: 'Teacher', bn: 'শিক্ষক' };
    case 'accountant':
      return { en: 'Accountant', bn: 'হিসাবরক্ষক' };
    case 'staff':
      return { en: 'Staff', bn: 'কর্মচারী' };
    case 'student':
      return { en: 'Student', bn: 'শিক্ষার্থী' };
    default:
      return { en: 'Account', bn: 'অ্যাকাউন্ট' };
  }
}

export function getMatchedFieldLabel(field: AccountMatchField, lang: 'en' | 'bn'): string {
  switch (field) {
    case 'identity_doc':
      return lang === 'bn' ? 'জন্ম নিবন্ধন / এনআইডি নম্বর' : 'Birth Certificate / NID Number';
    case 'phone':
      return lang === 'bn' ? 'মোবাইল নম্বর' : 'Phone Number';
    case 'name':
      return lang === 'bn' ? 'নাম' : 'Student / Full Name';
    case 'class_roll':
      return lang === 'bn' ? 'শ্রেণি, সেশন ও রোল নং' : 'Class + Session + Roll No.';
    case 'dob':
      return lang === 'bn' ? 'জন্ম তারিখ' : 'Date of Birth';
  }
}

export function detectAccountMatches(params: {
  students: StudentRecord[];
  staff: StaffMember[];
  users: UserProfile[];
  admissions: AdmissionRecord[];
  dismissedMap?: Record<string, DismissedAccountMatchEntry>;
}): AccountMatchPair[] {
  const { students, staff, users, admissions, dismissedMap = {} } = params;

  // Map mirror links so 1:1 login mirror UserProfiles are never flagged against their own Student/Staff record
  const studentById = new Map<string, StudentRecord>();
  const studentOwnerUids = new Set<string>();
  const studentMirrorUids = new Set<string>();
  for (const stu of students || []) {
    if (!stu?.id) continue;
    studentById.set(stu.id, stu);
    studentMirrorUids.add(`usr_stu_${stu.id}`);
    if (stu.ownerId) studentOwnerUids.add(stu.ownerId);
  }

  const staffById = new Map<string, StaffMember>();
  const staffOwnerUids = new Set<string>();
  const staffMirrorUids = new Set<string>();
  for (const st of staff || []) {
    if (!st?.id) continue;
    staffById.set(st.id, st);
    staffMirrorUids.add(`usr_stf_${st.id}`);
    staffMirrorUids.add(st.id);
    if (st.ownerId) staffOwnerUids.add(st.ownerId);
  }

  const snapshots: MatchedAccountSnapshot[] = [];

  // 1. Students (keep all students — never hide or drop any)
  for (const stu of students || []) {
    if (!stu?.id) continue;
    const phones = extractNormalizedPhones(
      stu.normalizedPhone,
      stu.phoneNumber,
      stu.guardianNormalizedPhone,
      stu.guardianPhoneNumber
    );
    const idDoc = normalizeIdentityDocDigits(stu.birthCertificateNo);
    const mirrorUser = (users || []).find(
      (u) =>
        u.linkedStudentId === stu.id ||
        u.uid === `usr_stu_${stu.id}` ||
        u.id === `usr_stu_${stu.id}` ||
        (stu.ownerId && u.uid === stu.ownerId && u.role === 'student')
    );

    snapshots.push({
      kind: 'student',
      id: stu.id,
      entityKey: `student:${stu.id}`,
      fullName: String(stu.fullName || '').trim(),
      fullNameBn: stu.fullNameBn,
      roleLabel: 'Student',
      roleLabelBn: 'শিক্ষার্থী',
      status: stu.status || 'active',
      phoneDisplay: phones[0] || String(stu.phoneNumber || stu.normalizedPhone || '').trim(),
      normalizedPhones: phones,
      className: stu.className,
      section: stu.section || 'A',
      rollNumber: stu.rollNumber,
      session: extractEducationYear(stu.session || '') || stu.session || '2026',
      fatherName: stu.fatherName,
      motherName: stu.motherName,
      guardianName: stu.guardianName,
      identityNumber: idDoc || String(stu.birthCertificateNo || '').trim() || undefined,
      identityDocLabel: idDoc ? 'Birth Certificate' : undefined,
      dateOfBirth: stu.dateOfBirth,
      gender: stu.gender,
      address: stu.address,
      avatarUrl: stu.avatarUrl,
      createdAt: toIsoDateLabel(stu.createdAt),
      updatedAt: toIsoDateLabel(stu.updatedAt),
      linkedUserId: mirrorUser?.uid || mirrorUser?.id,
      linkedStudentId: stu.id,
    });
  }

  // 2. Staff / Teachers / Headteacher
  for (const st of staff || []) {
    if (!st?.id) continue;
    const phones = extractNormalizedPhones(st.normalizedPhone, st.phoneNumber);
    const idDoc = normalizeIdentityDocDigits(st.nidNumber);
    const roleLabels = formatRoleLabels(st.roleType);
    const mirrorUser = (users || []).find(
      (u) =>
        u.uid === `usr_stf_${st.id}` ||
        u.id === `usr_stf_${st.id}` ||
        u.uid === st.id ||
        u.id === st.id ||
        (st.ownerId && u.uid === st.ownerId && u.role !== 'student')
    );

    snapshots.push({
      kind: 'staff',
      id: st.id,
      entityKey: `staff:${st.id}`,
      fullName: String(st.fullName || '').trim(),
      fullNameBn: st.fullNameBn,
      roleLabel: st.designation || roleLabels.en,
      roleLabelBn: roleLabels.bn,
      status: st.status || 'active',
      phoneDisplay: phones[0] || String(st.phoneNumber || st.normalizedPhone || '').trim(),
      normalizedPhones: phones,
      designation: st.designation,
      fatherName: st.fatherName,
      motherName: st.motherName,
      guardianName: st.guardianName,
      identityNumber: idDoc || String(st.nidNumber || '').trim() || undefined,
      identityDocLabel: idDoc ? 'NID' : undefined,
      address: st.address,
      avatarUrl: st.avatarUrl,
      createdAt: toIsoDateLabel(st.createdAt),
      updatedAt: toIsoDateLabel(st.updatedAt),
      linkedUserId: mirrorUser?.uid || mirrorUser?.id,
    });
  }

  // 3. Pending Admissions (approved ones already converted to StudentRecord)
  for (const adm of admissions || []) {
    if (!adm?.id || adm.status !== 'pending') continue;
    const phones = extractNormalizedPhones(
      adm.normalizedPhone,
      adm.phoneNumber,
      adm.guardianNormalizedPhone,
      adm.guardianPhoneNumber
    );
    const idDoc = normalizeIdentityDocDigits(adm.birthCertificateNo);

    snapshots.push({
      kind: 'admission',
      id: adm.id,
      entityKey: `admission:${adm.id}`,
      fullName: String(adm.applicantName || '').trim(),
      fullNameBn: adm.applicantNameBn,
      roleLabel: 'Pending Admission',
      roleLabelBn: 'অপেক্ষমাণ ভর্তি আবেদন',
      status: adm.status,
      phoneDisplay: phones[0] || String(adm.phoneNumber || adm.normalizedPhone || '').trim(),
      normalizedPhones: phones,
      className: adm.appliedClass,
      session: extractEducationYear(adm.admissionYear || '') || adm.admissionYear || '2026',
      fatherName: adm.fatherName,
      motherName: adm.motherName,
      guardianName: adm.guardianName,
      identityNumber: idDoc || String(adm.birthCertificateNo || '').trim() || undefined,
      identityDocLabel: idDoc ? 'Birth Certificate' : undefined,
      dateOfBirth: adm.dateOfBirth,
      gender: adm.gender,
      address: adm.address,
      avatarUrl: adm.studentPhotoUrl,
      createdAt: toIsoDateLabel(adm.createdAt),
      updatedAt: toIsoDateLabel(adm.updatedAt),
    });
  }

  // 4. Standalone User Accounts (skipping 1:1 mirrors of existing StudentRecord or StaffMember)
  for (const u of users || []) {
    const uid = String(u?.uid || u?.id || '').trim();
    if (!uid) continue;

    const isStudentMirror =
      (u.linkedStudentId && studentById.has(u.linkedStudentId)) ||
      studentMirrorUids.has(uid) ||
      (u.role === 'student' && studentOwnerUids.has(uid));

    const isStaffMirror =
      staffMirrorUids.has(uid) ||
      (u.role !== 'student' && staffOwnerUids.has(uid));

    if (isStudentMirror || isStaffMirror) {
      continue;
    }

    const phones = extractNormalizedPhones(u.normalizedPhone, u.phoneNumber);
    const idDoc = normalizeIdentityDocDigits(u.nidNumber);
    const roleLabels = formatRoleLabels(u.role);

    snapshots.push({
      kind: 'user',
      id: uid,
      entityKey: `user:${uid}`,
      fullName: String(u.fullName || '').trim(),
      fullNameBn: u.fullNameBn,
      roleLabel: `${roleLabels.en} Account`,
      roleLabelBn: `${roleLabels.bn} অ্যাকাউন্ট`,
      status: u.status || 'approved',
      phoneDisplay: phones[0] || String(u.phoneNumber || u.normalizedPhone || '').trim(),
      normalizedPhones: phones,
      className: u.studentClass,
      rollNumber: u.studentRoll,
      designation: u.designation,
      fatherName: u.fatherName,
      motherName: u.motherName,
      guardianName: u.guardianName,
      identityNumber: idDoc || String(u.nidNumber || '').trim() || undefined,
      identityDocLabel: idDoc ? (u.identityDocType === 'birth_certificate' ? 'Birth Certificate' : 'NID') : undefined,
      dateOfBirth: u.dateOfBirth,
      gender: u.gender,
      address: u.address,
      avatarUrl: u.avatarUrl,
      createdAt: toIsoDateLabel(u.createdAt),
      updatedAt: toIsoDateLabel(u.updatedAt),
      linkedUserId: uid,
      linkedStudentId: u.linkedStudentId,
    });
  }

  const pairs: AccountMatchPair[] = [];

  for (let i = 0; i < snapshots.length; i += 1) {
    const a = snapshots[i];
    const nameA = normalizeNameForMatch(a.fullName);
    const classA = normalizeClassNameKey(a.className || '');
    const rollA = normalizeRollForMatch(a.rollNumber);
    const sessionA = extractEducationYear(a.session || '') || '';
    const docA = normalizeIdentityDocDigits(a.identityNumber);
    const dobA = normalizeDobForMatch(a.dateOfBirth);
    const desigA = String(a.designation || '').trim().toLowerCase();

    for (let j = i + 1; j < snapshots.length; j += 1) {
      const b = snapshots[j];
      const nameB = normalizeNameForMatch(b.fullName);
      const classB = normalizeClassNameKey(b.className || '');
      const rollB = normalizeRollForMatch(b.rollNumber);
      const sessionB = extractEducationYear(b.session || '') || '';
      const docB = normalizeIdentityDocDigits(b.identityNumber);
      const dobB = normalizeDobForMatch(b.dateOfBirth);
      const desigB = String(b.designation || '').trim().toLowerCase();

      // Normalized BD phone check
      let matchedPhone = '';
      outerPhone: for (const pa of a.normalizedPhones) {
        for (const pb of b.normalizedPhones) {
          if (isSamePhone(pa, pb)) {
            matchedPhone = pa;
            break outerPhone;
          }
        }
      }

      const hasPhoneMatch = Boolean(matchedPhone);
      const hasNameMatch = Boolean(nameA && nameB && nameA === nameB);
      const hasClassMatch = Boolean(classA && classB && classA === classB);
      const hasSessionMatch = Boolean(sessionA && sessionB && sessionA === sessionB);
      const hasRollMatch = Boolean(rollA && rollB && rollA === rollB);
      const hasDobMatch = Boolean(dobA && dobB && dobA === dobB);
      const hasDobConflict = Boolean(dobA && dobB && dobA !== dobB);

      // RULE 1: Exact Unique ID / Number Match (Birth Certificate Number or NID Number)
      const isUniqueIdMatch = Boolean(docA && docB && docA === docB);

      // RULE 2: Full-Profile Match ONLY (NEVER alert on Name, Father's Name, Mother's Name, or Phone alone)
      const isStudentLikeA = a.kind === 'student' || a.kind === 'admission' || Boolean(classA);
      const isStudentLikeB = b.kind === 'student' || b.kind === 'admission' || Boolean(classB);

      let isFullProfileMatch = false;
      if (isStudentLikeA && isStudentLikeB) {
        // Student / Admission full match:
        // Normalized Phone + Class + Session + Student Name + (Roll Number OR Date of Birth), with no DOB conflict
        const fullWithRoll =
          hasPhoneMatch &&
          hasNameMatch &&
          hasClassMatch &&
          hasSessionMatch &&
          hasRollMatch &&
          !hasDobConflict;
        const fullWithDob =
          hasPhoneMatch &&
          hasNameMatch &&
          hasClassMatch &&
          hasSessionMatch &&
          hasDobMatch;
        isFullProfileMatch = fullWithRoll || fullWithDob;
      } else if (!isStudentLikeA && !isStudentLikeB) {
        // Staff / Teacher full match:
        // Normalized Phone + Full Name + (Date of Birth OR identical Designation), with no DOB conflict
        const fullStaffWithDob = hasPhoneMatch && hasNameMatch && hasDobMatch;
        const fullStaffWithDesig =
          hasPhoneMatch &&
          hasNameMatch &&
          Boolean(desigA && desigB && desigA === desigB) &&
          !hasDobConflict;
        isFullProfileMatch = fullStaffWithDob || fullStaffWithDesig;
      }

      // Skip all partial matches (e.g. shared Name, Father's Name, Mother's Name, or sibling guardian Phone)
      if (!isUniqueIdMatch && !isFullProfileMatch) {
        continue;
      }

      const matchedFields: MatchedFieldDetail[] = [];
      if (isUniqueIdMatch) {
        matchedFields.push({ field: 'identity_doc', value: docA });
      }
      if (isFullProfileMatch) {
        if (matchedPhone) {
          matchedFields.push({ field: 'phone', value: matchedPhone });
        }
        if (hasNameMatch) {
          matchedFields.push({ field: 'name', value: a.fullName || b.fullName });
        }
        if (hasClassMatch && hasSessionMatch) {
          const rollText = hasRollMatch ? ` · Roll ${a.rollNumber || b.rollNumber}` : '';
          matchedFields.push({
            field: 'class_roll',
            value: `${a.className || b.className}${rollText} (${sessionA})`,
          });
        }
        if (hasDobMatch) {
          matchedFields.push({ field: 'dob', value: dobA });
        }
      }

      const matchReason: AccountMatchReason =
        isUniqueIdMatch && isFullProfileMatch
          ? 'both'
          : isUniqueIdMatch
            ? 'unique_id'
            : 'full_profile';

      const pairKey = buildCanonicalMatchPairKey(a.entityKey, b.entityKey);
      const matchedFieldsSignature = [
        `reason:${matchReason}`,
        ...matchedFields.map((m) => `${m.field}:${m.value.toLowerCase()}`).sort(),
      ].join('|');

      const dismissed = dismissedMap[pairKey];
      if (dismissed && dismissed.matchedFieldsSignature === matchedFieldsSignature) {
        continue;
      }

      const [accountA, accountB] = a.entityKey <= b.entityKey ? [a, b] : [b, a];
      pairs.push({
        pairKey,
        matchReason,
        accountA,
        accountB,
        matchedFields,
        matchedFieldsSignature,
      });
    }
  }

  // Sort exact unique ID + full-profile matches first
  pairs.sort((p1, p2) => {
    const rank = (r: AccountMatchReason) => (r === 'both' ? 3 : r === 'unique_id' ? 2 : 1);
    return rank(p2.matchReason) - rank(p1.matchReason);
  });

  return pairs;
}

export function getMatchesForEntity(
  pairs: AccountMatchPair[],
  kind: AccountEntityKind,
  id: string
): AccountMatchPair[] {
  const cleanId = String(id || '').trim();
  if (!cleanId || !Array.isArray(pairs) || pairs.length === 0) return [];
  return pairs.filter(
    (p) =>
      (p.accountA.kind === kind && p.accountA.id === cleanId) ||
      (p.accountB.kind === kind && p.accountB.id === cleanId)
  );
}

export function readDismissedAccountMatches(): Record<string, DismissedAccountMatchEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DISMISSED_MATCHES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, DismissedAccountMatchEntry>;
    }
  } catch {
    // ignore corrupted storage
  }
  return {};
}

export function saveDismissedAccountMatch(
  pairKey: string,
  matchedFieldsSignature: string,
  dismissedBy?: string
): Record<string, DismissedAccountMatchEntry> {
  const current = readDismissedAccountMatches();
  const next: Record<string, DismissedAccountMatchEntry> = {
    ...current,
    [pairKey]: {
      pairKey,
      matchedFieldsSignature,
      dismissedAt: new Date().toISOString(),
      dismissedBy,
    },
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DISMISSED_MATCHES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
  }
  return next;
}

export function readAlertedAccountMatches(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ALERTED_MATCHES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // ignore corrupted storage
  }
  return {};
}

export function markAccountMatchAlerted(pairKey: string, matchedFieldsSignature: string): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readAlertedAccountMatches();
    current[pairKey] = matchedFieldsSignature;
    window.localStorage.setItem(ALERTED_MATCHES_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore quota error
  }
}
