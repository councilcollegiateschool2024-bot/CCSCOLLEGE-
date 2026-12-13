import type { SiblingAccountSummary, StudentRecord } from '../types';
import { isSamePhoneNumber, normalizePhone } from './utils';

export interface LinkedSiblingInfo {
  id: string;
  uid?: string;
  fullName: string;
  fullNameBn?: string;
  className: string;
  section?: string;
  rollNumber: string;
  gender?: string;
  avatarUrl?: string;
  fatherName?: string;
  motherName?: string;
  relationEn: 'Brother' | 'Sister' | 'Sibling';
  relationBn: 'ভাই' | 'বোন' | 'ভাই-বোন';
  confirmedByParents: boolean;
}

function normText(v?: string): string {
  return String(v || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function getStudentNormalizedPhone(s: {
  normalizedPhone?: string;
  phoneCode?: string;
  phoneNumber?: string;
}): string {
  if (s.normalizedPhone && s.normalizedPhone.trim().length >= 8) {
    return s.normalizedPhone.trim();
  }
  if (s.phoneNumber && s.phoneNumber.trim().length >= 6) {
    return normalizePhone(s.phoneCode || '+880', s.phoneNumber);
  }
  return '';
}

export function getSiblingRelationFromGender(gender?: string): {
  relationEn: 'Brother' | 'Sister' | 'Sibling';
  relationBn: 'ভাই' | 'বোন' | 'ভাই-বোন';
} {
  const g = normText(gender);
  if (g === 'male' || g === 'boy' || g === 'm' || g === 'ছেলে' || g === 'পুরুষ') {
    return { relationEn: 'Brother', relationBn: 'ভাই' };
  }
  if (g === 'female' || g === 'girl' || g === 'f' || g === 'মেয়ে' || g === 'মেয়ে' || g === 'মহিলা') {
    return { relationEn: 'Sister', relationBn: 'বোন' };
  }
  return { relationEn: 'Sibling', relationBn: 'ভাই-বোন' };
}

/**
 * Automatically detects active siblings sharing the same guardian mobile number
 * (and flags when Father's or Mother's name also matches).
 */
export function findSiblingsForStudent(
  target: {
    id: string;
    normalizedPhone?: string;
    phoneCode?: string;
    phoneNumber?: string;
    fatherName?: string;
    motherName?: string;
  },
  allStudents: StudentRecord[],
  familySiblingsFallback?: SiblingAccountSummary[]
): LinkedSiblingInfo[] {
  const targetPhone = getStudentNormalizedPhone(target);
  if (!targetPhone) return [];

  const targetFather = normText(target.fatherName);
  const targetMother = normText(target.motherName);

  const byId = new Map<string, LinkedSiblingInfo>();

  for (const other of allStudents) {
    if (!other || other.id === target.id) continue;
    if (other.status === 'left' || other.status === 'alumni') continue;
    const otherPhone = getStudentNormalizedPhone(other);
    if (!otherPhone || !isSamePhoneNumber(targetPhone, otherPhone)) continue;

    const otherFather = normText(other.fatherName);
    const otherMother = normText(other.motherName);
    const fatherMatches = Boolean(targetFather && otherFather && targetFather === otherFather);
    const motherMatches = Boolean(targetMother && otherMother && targetMother === otherMother);
    const { relationEn, relationBn } = getSiblingRelationFromGender(other.gender);

    byId.set(other.id, {
      id: other.id,
      fullName: other.fullName,
      fullNameBn: other.fullNameBn,
      className: other.className || '',
      section: other.section || '',
      rollNumber: other.rollNumber || '',
      gender: other.gender || '',
      avatarUrl: other.avatarUrl || '',
      fatherName: other.fatherName,
      motherName: other.motherName,
      relationEn,
      relationBn,
      confirmedByParents: fatherMatches || motherMatches,
    });
  }

  // Merge server-provided read-only familySiblings (used inside isolated Student self-service view)
  if (Array.isArray(familySiblingsFallback)) {
    for (const fam of familySiblingsFallback) {
      const famId = String(fam.studentId || fam.uid || '').trim();
      if (!famId || famId === target.id || byId.has(famId)) continue;
      if (fam.status === 'left' || fam.status === 'alumni') continue;
      const otherFather = normText(fam.fatherName);
      const otherMother = normText(fam.motherName);
      const fatherMatches = Boolean(targetFather && otherFather && targetFather === otherFather);
      const motherMatches = Boolean(targetMother && otherMother && targetMother === otherMother);
      const { relationEn, relationBn } = getSiblingRelationFromGender(fam.gender);
      byId.set(famId, {
        id: famId,
        uid: fam.uid,
        fullName: fam.fullName,
        fullNameBn: fam.fullNameBn,
        className: fam.className || '',
        section: fam.section || '',
        rollNumber: fam.rollNumber || '',
        gender: fam.gender || '',
        avatarUrl: fam.avatarUrl || '',
        fatherName: fam.fatherName,
        motherName: fam.motherName,
        relationEn,
        relationBn,
        confirmedByParents: fatherMatches || motherMatches,
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
}

/**
 * Finds active students in school who share a guardian mobile number with an Admission applicant.
 */
export function findExistingSiblingsByPhone(
  input: {
    normalizedPhone?: string;
    phoneCode?: string;
    phoneNumber?: string;
    fatherName?: string;
    motherName?: string;
    excludeStudentId?: string;
  },
  allStudents: StudentRecord[]
): LinkedSiblingInfo[] {
  return findSiblingsForStudent(
    {
      id: input.excludeStudentId || '__admission_preview__',
      normalizedPhone: input.normalizedPhone,
      phoneCode: input.phoneCode,
      phoneNumber: input.phoneNumber,
      fatherName: input.fatherName,
      motherName: input.motherName,
    },
    allStudents
  );
}

/**
 * Generates a strictly unique internal studentId (e.g. STU-2026-001, STU-2026-002).
 * Guarantees zero collisions across all existing student IDs.
 */
export function generateUniqueStudentId(
  existingStudents: Array<{ id?: string }>,
  sessionYear?: string
): string {
  const yrMatch = String(sessionYear || new Date().getFullYear()).match(/\b(20\d{2})\b/);
  const year = yrMatch ? yrMatch[1] : String(new Date().getFullYear());
  const prefix = `STU-${year}-`;
  const existingSet = new Set(existingStudents.map((s) => String(s.id || '').trim().toUpperCase()));

  let maxSeq = 0;
  for (const s of existingStudents) {
    const idStr = String(s.id || '').trim().toUpperCase();
    if (idStr.startsWith(prefix)) {
      const numPart = Number.parseInt(idStr.slice(prefix.length), 10);
      if (Number.isFinite(numPart) && numPart > maxSeq) {
        maxSeq = numPart;
      }
    }
  }

  let next = maxSeq + 1;
  let candidate = `${prefix}${String(next).padStart(3, '0')}`;
  while (existingSet.has(candidate.toUpperCase())) {
    next += 1;
    candidate = `${prefix}${String(next).padStart(3, '0')}`;
  }
  return candidate;
}
