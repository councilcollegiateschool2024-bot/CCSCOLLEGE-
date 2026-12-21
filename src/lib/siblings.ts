import type { SiblingAccountSummary, StudentRecord } from '../types';
import { getAvatarUrl, isSamePhoneNumber, normalizePhone, resolvePreferredPhotoUrl } from './utils';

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
  photoDataUrl?: string;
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
    siblingIds?: string[];
    normalizedPhone?: string;
    phoneCode?: string;
    phoneNumber?: string;
    fatherName?: string;
    motherName?: string;
  },
  allStudents: StudentRecord[],
  familySiblingsFallback?: SiblingAccountSummary[]
): LinkedSiblingInfo[] {
  const targetFather = normText(target.fatherName);
  const targetMother = normText(target.motherName);

  const byId = new Map<string, LinkedSiblingInfo>();

  // 1. Primary: resolve strictly by immutable `siblingIds: string[]` (zero shared mutable objects)
  if (Array.isArray(target.siblingIds) && target.siblingIds.length > 0 && allStudents.length > 0) {
    const resolvedByIds = resolveSiblingsByIds(target.id, target.siblingIds, allStudents);
    for (const item of resolvedByIds) {
      const otherFather = normText(item.fatherName);
      const otherMother = normText(item.motherName);
      const fatherMatches = Boolean(targetFather && otherFather && targetFather === otherFather);
      const motherMatches = Boolean(targetMother && otherMother && targetMother === otherMother);
      byId.set(item.id, {
        ...item,
        confirmedByParents: fatherMatches || motherMatches,
      });
    }
  } else {
    // Fallback for admission preview or legacy unsynced records without `siblingIds` yet
    const targetPhone = getStudentNormalizedPhone(target);
    if (targetPhone) {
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

        const resolvedPhoto = getAvatarUrl(other);
        byId.set(other.id, {
          id: other.id,
          fullName: other.fullName,
          fullNameBn: other.fullNameBn,
          className: other.className || '',
          section: other.section || '',
          rollNumber: other.rollNumber || '',
          gender: other.gender || '',
          avatarUrl: resolvedPhoto,
          photoDataUrl: resolvedPhoto,
          fatherName: other.fatherName,
          motherName: other.motherName,
          relationEn,
          relationBn,
          confirmedByParents: fatherMatches || motherMatches,
        });
      }
    }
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
      const famPhoto = resolvePreferredPhotoUrl(fam.photoDataUrl, fam.avatarUrl);
      byId.set(famId, {
        id: famId,
        uid: fam.uid,
        fullName: fam.fullName,
        fullNameBn: fam.fullNameBn,
        className: fam.className || '',
        section: fam.section || '',
        rollNumber: fam.rollNumber || '',
        gender: fam.gender || '',
        avatarUrl: famPhoto,
        photoDataUrl: famPhoto,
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
 * Returns ONLY lightweight sibling student ID strings (never mutable object references).
 */
export function getSiblingIdsForStudent(
  target: {
    id: string;
    normalizedPhone?: string;
    phoneCode?: string;
    phoneNumber?: string;
    fatherName?: string;
    motherName?: string;
  },
  allStudents: StudentRecord[]
): string[] {
  return findSiblingsForStudent(target, allStudents).map((s) => s.id);
}

/**
 * Resolves fresh, read-only sibling display info strictly by ID from the main `students` array.
 */
export function resolveSiblingsByIds(
  targetId: string,
  siblingIds: string[] | undefined,
  allStudents: StudentRecord[]
): LinkedSiblingInfo[] {
  if (!Array.isArray(siblingIds) || siblingIds.length === 0) return [];
  const byId = new Map<string, StudentRecord>();
  for (const s of allStudents) {
    if (s && s.id) byId.set(s.id, s);
  }
  const result: LinkedSiblingInfo[] = [];
  const seen = new Set<string>();
  for (const rawId of siblingIds) {
    const sid = String(rawId || '').trim();
    if (!sid || sid === targetId || seen.has(sid)) continue;
    seen.add(sid);
    const stu = byId.get(sid);
    if (!stu || stu.status === 'left' || stu.status === 'alumni') continue;
    const { relationEn, relationBn } = getSiblingRelationFromGender(stu.gender);
    const resolvedPhoto = getAvatarUrl(stu);
    result.push({
      id: stu.id,
      fullName: stu.fullName,
      fullNameBn: stu.fullNameBn,
      className: stu.className || '',
      section: stu.section || '',
      rollNumber: stu.rollNumber || '',
      gender: stu.gender || '',
      avatarUrl: resolvedPhoto,
      photoDataUrl: resolvedPhoto,
      fatherName: stu.fatherName,
      motherName: stu.motherName,
      relationEn,
      relationBn,
      confirmedByParents: true,
    });
  }
  return result.sort((a, b) => a.fullName.localeCompare(b.fullName));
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

export {
  areDistinctPeopleWithSameId,
  ensureUniqueRecordIds,
  generateUniqueAccountId,
  generateUniqueStudentId,
  type AccountIdPrefix,
} from './accountId';

/**
 * Computes and stores lightweight, immutable `siblingIds: string[]` on every active
 * StudentRecord purely by ID (never copying sibling objects, photos, marks, or attendance).
 */
export function syncStudentSiblingIds(students: StudentRecord[]): {
  students: StudentRecord[];
  changed: boolean;
} {
  if (!Array.isArray(students) || students.length === 0) {
    return { students: Array.isArray(students) ? students : [], changed: false };
  }

  // Group active student IDs by normalized guardian phone (read-only grouping for ID links only)
  const phoneGroups = new Map<string, string[]>();
  const studentPhoneById = new Map<string, string>();

  for (const stu of students) {
    if (!stu?.id || stu.status === 'left' || stu.status === 'alumni') continue;
    const norm = getStudentNormalizedPhone(stu);
    if (!norm) continue;
    // Canonical 10-digit BD subscriber tail or full normalized phone for read-only grouping
    const digits = norm.replace(/\D/g, '');
    const groupKey = digits.length >= 10 ? digits.slice(-10) : norm;
    studentPhoneById.set(stu.id, groupKey);
    const list = phoneGroups.get(groupKey);
    if (list) {
      if (!list.includes(stu.id)) list.push(stu.id);
    } else {
      phoneGroups.set(groupKey, [stu.id]);
    }
  }

  let changed = false;
  const nextStudents = students.map((stu) => {
    if (!stu?.id) return stu;
    const groupKey = studentPhoneById.get(stu.id);
    const group = groupKey ? phoneGroups.get(groupKey) || [] : [];
    const desiredIds = group.filter((id) => id !== stu.id).sort();
    const prevIds = Array.isArray(stu.siblingIds)
      ? stu.siblingIds.map((x) => String(x || '').trim()).filter(Boolean).sort()
      : [];
    const same =
      desiredIds.length === prevIds.length &&
      desiredIds.every((id, idx) => id === prevIds[idx]);
    if (same) return stu;
    changed = true;
    return {
      ...stu,
      siblingIds: desiredIds,
    };
  });

  return { students: nextStudents, changed };
}

