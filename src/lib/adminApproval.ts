import {
  CLASS_LIST,
  type FeeReceiptRecord,
  type SchoolSettings,
  type StaffMember,
  type StudentRecord,
  type UserProfile,
  type UserRole,
} from '../types';
import type { AppLang } from './i18n';
import { formatStructuredAddress } from './bdLocations';
import { isSamePhoneNumber } from './utils';

export const ADMIN_APPROVAL_STORAGE_KEY = 'admin_approval_requests';
export const ADMIN_APPROVAL_EVENT_NAME = 'ccs:admin-approval-updated';

export type AdminApprovalActionType =
  | 'FEE_COLLECTION'
  | 'EDIT_FEE_RECEIPT'
  | 'DELETE_FEE_RECEIPT'
  | 'DELETE_STUDENT_DUE'
  | 'DELETE_STUDENT'
  | 'DELETE_TEACHER'
  | 'DELETE_SCHOOL_EXPENSE'
  | 'EDIT_STUDENT_PROFILE'
  | 'EDIT_EXAM_MARK';

export function isDeleteApprovalAction(actionType: AdminApprovalActionType): boolean {
  return (
    actionType === 'DELETE_FEE_RECEIPT' ||
    actionType === 'DELETE_STUDENT_DUE' ||
    actionType === 'DELETE_STUDENT' ||
    actionType === 'DELETE_TEACHER' ||
    actionType === 'DELETE_SCHOOL_EXPENSE'
  );
}

export function isHeadteacherOnlyApprovalAction(actionType: AdminApprovalActionType): boolean {
  return actionType === 'EDIT_STUDENT_PROFILE' || actionType === 'EDIT_EXAM_MARK';
}

export function getAllowedMarkEntryClasses(
  role: UserRole,
  currentProfile: UserProfile | null,
  staffList: StaffMember[],
  settings: SchoolSettings
): string[] {
  if (role === 'headteacher' || role === 'assistant_headteacher' || role === 'admin') {
    return [...CLASS_LIST];
  }
  if (role !== 'teacher' || !currentProfile) return [];

  const uid = String(currentProfile.uid || currentProfile.id || '');
  const phone = String(currentProfile.normalizedPhone || '');
  const safeUserSuffix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const linkedStaff = staffList.find(
    (st) =>
      st.id !== 'stf_headteacher_sohel' &&
      ((uid &&
        (st.id === uid ||
          st.id === `stf_usr_${uid}` ||
          st.id === `stf_usr_${safeUserSuffix}` ||
          uid === `usr_stf_${String(st.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`)) ||
        (phone && st.normalizedPhone && isSamePhoneNumber(st.normalizedPhone, phone)))
  );

  const allowed = new Set<string>();

  // 1. Classes where this teacher is explicitly assigned as Class Teacher
  if (settings.classTeachers) {
    for (const [cls, ct] of Object.entries(settings.classTeachers)) {
      if (!ct) continue;
      const matchesUid = Boolean(uid && ct.userId && ct.userId === uid);
      const matchesStaff = Boolean(linkedStaff && ct.staffId && ct.staffId === linkedStaff.id);
      const matchesDirectStaffUid = Boolean(
        uid && ct.staffId && (ct.staffId === uid || ct.staffId === `stf_usr_${uid}`)
      );
      const matchesPhone = Boolean(phone && ct.phone && isSamePhoneNumber(ct.phone, phone));
      if (matchesUid || matchesStaff || matchesDirectStaffUid || matchesPhone) {
        const canonical = CLASS_LIST.find((c) => c.toLowerCase() === cls.trim().toLowerCase());
        if (canonical) allowed.add(canonical);
      }
    }
  }

  // 2. Classes assigned on user profile or staff directory record
  const rawClasses = [
    ...(currentProfile.assignedClasses || []),
    ...(currentProfile.assignedClassSubjects || []).map((a) => a.className),
    ...(linkedStaff?.assignedClasses || []),
    ...(linkedStaff?.assignedClassSubjects || []).map((a) => a.className),
  ];
  for (const cls of rawClasses) {
    const canonical = CLASS_LIST.find(
      (c) => c.toLowerCase() === String(cls || '').trim().toLowerCase()
    );
    if (canonical) allowed.add(canonical);
  }

  return CLASS_LIST.filter((c) => allowed.has(c));
}

export function canClassTeacherEditClass(
  className: string,
  currentProfile: UserProfile | null,
  staffList: StaffMember[],
  settings: SchoolSettings
): boolean {
  if (!currentProfile || currentProfile.role !== 'teacher') return false;
  const targetClass = String(className || '').trim();
  if (!targetClass) return false;
  const targetLower = targetClass.toLowerCase();
  const uid = String(currentProfile.uid || currentProfile.id || '');
  const phone = String(currentProfile.normalizedPhone || '');
  const safeUserSuffix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const linkedStaff = staffList.find(
    (st) =>
      st.id !== 'stf_headteacher_sohel' &&
      ((uid &&
        (st.id === uid ||
          st.id === `stf_usr_${uid}` ||
          st.id === `stf_usr_${safeUserSuffix}` ||
          uid === `usr_stf_${String(st.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`)) ||
        (phone && st.normalizedPhone && isSamePhoneNumber(st.normalizedPhone, phone)))
  );
  const ct =
    settings.classTeachers?.[targetClass] ||
    (settings.classTeachers
      ? Object.entries(settings.classTeachers).find(
          ([cls]) => cls.trim().toLowerCase() === targetLower
        )?.[1]
      : undefined);
  if (ct && (ct.userId || ct.staffId || ct.phone)) {
    if (uid && ct.userId && ct.userId === uid) return true;
    if (linkedStaff && ct.staffId && ct.staffId === linkedStaff.id) return true;
    if (uid && ct.staffId && (ct.staffId === uid || ct.staffId === `stf_usr_${uid}`)) return true;
    if (phone && ct.phone && isSamePhoneNumber(ct.phone, phone)) return true;
    return false;
  }
  const assigned = new Set<string>([
    ...(currentProfile.assignedClasses || []).map((c) => String(c || '').trim().toLowerCase()),
    ...(currentProfile.assignedClassSubjects || []).map((a) => String(a.className || '').trim().toLowerCase()),
    ...(linkedStaff?.assignedClasses || []).map((c) => String(c || '').trim().toLowerCase()),
    ...(linkedStaff?.assignedClassSubjects || []).map((a) => String(a.className || '').trim().toLowerCase()),
  ]);
  return assigned.has(targetLower);
}

export type AdminApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface StudentEditFieldChange {
  field: string;
  label: string;
  labelBn: string;
  before: string;
  after: string;
}

export interface AdminApprovalEditStudentProfilePayload {
  kind: 'EDIT_STUDENT_PROFILE';
  studentId: string;
  studentName: string;
  studentNameBn?: string;
  className: string;
  rollNumber?: string;
  previousSnapshot: Partial<StudentRecord>;
  proposedPatch: Partial<StudentRecord>;
  changedFields: StudentEditFieldChange[];
}

export interface AdminApprovalFeePayload {
  kind: 'FEE_COLLECTION';
  studentId: string;
  studentName: string;
  className: string;
  rollNumber?: string;
  feeType: string;
  month?: string;
  session?: string;
  amount: number;
  discountApplied?: number;
  discountNote?: string;
  paymentMethod: FeeReceiptRecord['paymentMethod'];
  notes?: string;
}

export interface AdminApprovalDeleteStudentPayload {
  kind: 'DELETE_STUDENT';
  studentId: string;
  fullName: string;
  className: string;
  rollNumber?: string;
  studentCode?: string;
}

export interface AdminApprovalDeleteTeacherPayload {
  kind: 'DELETE_TEACHER';
  staffId: string;
  fullName: string;
  designation?: string;
  staffCode?: string;
}

export interface AdminApprovalEditFeeReceiptPayload {
  kind: 'EDIT_FEE_RECEIPT';
  feeId: string;
  receiptNo: string;
  studentId: string;
  studentName: string;
  className: string;
  previousAmount: number;
  previousFeeType: string;
  patch: {
    feeType?: string;
    month?: string;
    amount?: number;
    paymentMethod?: FeeReceiptRecord['paymentMethod'];
    notes?: string;
  };
}

export interface AdminApprovalDeleteFeeReceiptPayload {
  kind: 'DELETE_FEE_RECEIPT';
  feeId: string;
  receiptNo: string;
  studentId: string;
  studentName: string;
  className: string;
  feeType: string;
  amount: number;
}

export interface AdminApprovalDeleteSchoolExpensePayload {
  kind: 'DELETE_SCHOOL_EXPENSE';
  expenseId: string;
  title: string;
  category: string;
  amount: number;
  expenseDate?: string;
}

export interface AdminApprovalDeleteStudentDuePayload {
  kind: 'DELETE_STUDENT_DUE';
  studentId: string;
  studentName: string;
  className: string;
  dueId: string;
  amount: number;
  note: string;
  educationYear: string;
}

export interface AdminApprovalEditExamMarkPayload {
  kind: 'EDIT_EXAM_MARK';
  examKey: string;
  examName: string;
  session: string;
  tutorialDate?: string;
  className: string;
  studentId: string;
  studentName: string;
  studentNameBn?: string;
  rollNumber: string;
  subjectCode: string;
  subject: string;
  fullMarks: number;
  passMarks: number;
  writtenFull: number;
  oralFull: number;
  practicalFull: number;
  previousWrittenMarks: number;
  previousOralMarks: number;
  previousPracticalMarks: number;
  previousObtainedMarks: number;
  previousGrade: string;
  previousGpa: number;
  proposedWrittenMarks: number;
  proposedOralMarks: number;
  proposedPracticalMarks: number;
  proposedObtainedMarks: number;
  proposedGrade: string;
  proposedGpa: number;
  reason: string;
}

export type AdminApprovalPayload =
  | AdminApprovalFeePayload
  | AdminApprovalEditFeeReceiptPayload
  | AdminApprovalDeleteFeeReceiptPayload
  | AdminApprovalDeleteStudentDuePayload
  | AdminApprovalDeleteStudentPayload
  | AdminApprovalDeleteTeacherPayload
  | AdminApprovalDeleteSchoolExpensePayload
  | AdminApprovalEditStudentProfilePayload
  | AdminApprovalEditExamMarkPayload;

export interface AdminApprovalRequest {
  id: string;
  type: AdminApprovalActionType;
  targetId: string;
  details: string;
  requestedBy: string;
  requestedByUid?: string;
  requestedByRole?: UserRole;
  status: AdminApprovalStatus;
  createdAt: string;
  isRead: boolean;
  reviewedBy?: string;
  reviewedAt?: string;
  payload?: AdminApprovalPayload;
}

export const ADMIN_APPROVAL_ALERT_MESSAGES: Record<
  AdminApprovalActionType,
  { bn: string; en: string; titleBn: string; titleEn: string; confirmBn: string; confirmEn: string }
> = {
  FEE_COLLECTION: {
    bn: 'আপনি কি এই ফি রিসিভ করতে নিশ্চিত? এটি অ্যাডমিনের অনুমোদনের (Approval) জন্য পাঠানো হবে।',
    en: 'Are you sure you want to receive this fee? It will be sent to the Admin for approval.',
    titleBn: 'ফি রিসিভ অনুমোদন নিশ্চিতকরণ',
    titleEn: 'Confirm Fee Collection',
    confirmBn: 'অনুমোদনের জন্য পাঠান',
    confirmEn: 'Send for Approval',
  },
  EDIT_FEE_RECEIPT: {
    bn: 'আপনি কি এই মানি রসিদ এডিট করার অনুরোধ পাঠাতে চান? অ্যাডমিন অনুমোদন করার পরই পরিবর্তন কার্যকর হবে।',
    en: 'Are you sure you want to request editing this Money Receipt? Changes will only apply once Admin approves.',
    titleBn: 'মানি রসিদ এডিট অনুমোদন',
    titleEn: 'Request Money Receipt Edit',
    confirmBn: 'অ্যাডমিন অনুমোদনের জন্য পাঠান',
    confirmEn: 'Send to Admin for Approval',
  },
  DELETE_FEE_RECEIPT: {
    bn: 'সতর্কতা! আপনি কি এই মানি রসিদ ডিলিট করার অনুরোধ পাঠাতে চান? অ্যাডমিন অনুমোদন করার পরই রসিদটি ডিলিট হবে।',
    en: 'Warning: Are you sure you want to request deleting this Money Receipt? It will only be deleted once Admin approves.',
    titleBn: 'মানি রসিদ ডিলিট অনুমোদন',
    titleEn: 'Request Money Receipt Deletion',
    confirmBn: 'ডিলিট অনুরোধ পাঠান',
    confirmEn: 'Send Delete Request to Admin',
  },
  DELETE_STUDENT_DUE: {
    bn: 'সতর্কতা! আপনি কি এই যোগকৃত বকেয়া ফি এন্ট্রিটি ডিলিট করার অনুরোধ পাঠাতে চান? অ্যাডমিন অনুমোদন করার পরই এটি স্থায়ীভাবে ডিলিট হবে।',
    en: 'Warning: Are you sure you want to request deleting this added due fee entry? It will remain active until Admin approves.',
    titleBn: 'বকেয়া ফি ডিলিট অনুমোদন',
    titleEn: 'Request Due Fee Deletion',
    confirmBn: 'অ্যাডমিন অনুমোদনের জন্য পাঠান',
    confirmEn: 'Send Delete Request to Admin',
  },
  DELETE_STUDENT: {
    bn: 'সতর্কতা! আপনি কি এই স্টুডেন্ট অ্যাকাউন্টটি ডিলিট করতে চান? ডিলিট করার জন্য অ্যাডমিনের অনুমতি প্রয়োজন।',
    en: 'Warning: Are you sure you want to delete this student account? A deletion request will be sent to the Admin for approval.',
    titleBn: 'স্টুডেন্ট অ্যাকাউন্ট ডিলিট অনুমোদন',
    titleEn: 'Request Student Deletion',
    confirmBn: 'ডিলিট অনুরোধ পাঠান',
    confirmEn: 'Send Delete Request to Admin',
  },
  DELETE_TEACHER: {
    bn: 'সতর্কতা! আপনি কি এই টিচার অ্যাকাউন্টটি ডিলিট করতে চান? ডিলিট করার জন্য অ্যাডমিনের অনুমতি প্রয়োজন।',
    en: 'Warning: Are you sure you want to delete this teacher account? A deletion request will be sent to the Admin for approval.',
    titleBn: 'টিচার অ্যাকাউন্ট ডিলিট অনুমোদন',
    titleEn: 'Request Teacher Deletion',
    confirmBn: 'ডিলিট অনুরোধ পাঠান',
    confirmEn: 'Send Delete Request to Admin',
  },
  DELETE_SCHOOL_EXPENSE: {
    bn: 'সতর্কতা! আপনি কি এই স্কুল খরচের রেকর্ডটি ডিলিট করার অনুরোধ পাঠাতে চান? অ্যাডমিন অনুমোদন করার পরই এটি স্থায়ীভাবে ডিলিট হবে।',
    en: 'Warning: Are you sure you want to request deleting this School Expense? It will remain intact until Admin approves.',
    titleBn: 'স্কুল খরচ ডিলিট অনুমোদন',
    titleEn: 'Request Expense Deletion',
    confirmBn: 'ডিলিট অনুরোধ পাঠান',
    confirmEn: 'Send Delete Request to Admin',
  },
  EDIT_STUDENT_PROFILE: {
    bn: 'শিক্ষার্থীর তথ্যের এই পরিবর্তনটি সরাসরি কার্যকর হবে না। প্রধান শিক্ষকের অনুমোদনের পরই প্রোফাইল আপডেট হবে।',
    en: 'This student profile edit will not apply immediately. It will be sent to the Headteacher for approval first.',
    titleBn: 'শিক্ষার্থীর তথ্য পরিবর্তন অনুমোদন',
    titleEn: 'Student Profile Edit Approval',
    confirmBn: 'প্রধান শিক্ষকের অনুমোদনে পাঠান',
    confirmEn: 'Send to Headteacher for Approval',
  },
  EDIT_EXAM_MARK: {
    bn: 'নম্বর পরিবর্তনের এই অনুরোধটি সরাসরি কার্যকর হবে না। প্রধান শিক্ষক (Md Sohel Rana)-এর অনুমোদনের পরই নতুন নম্বর সংরক্ষিত হবে।',
    en: 'This mark edit will not overwrite the saved mark immediately. It will be sent to Headteacher Md Sohel Rana for approval.',
    titleBn: 'নম্বর পরিবর্তন অনুমোদন',
    titleEn: 'Mark Edit Approval Request',
    confirmBn: 'প্রধান শিক্ষকের অনুমোদনে পাঠান',
    confirmEn: 'Send to Headteacher for Approval',
  },
};

export function getAdminApprovalAlertMessage(
  actionType: AdminApprovalActionType,
  lang: AppLang
): string {
  const entry = ADMIN_APPROVAL_ALERT_MESSAGES[actionType];
  return lang === 'bn' ? entry.bn : entry.en;
}

export function getAdminApprovalActionLabel(
  actionType: AdminApprovalActionType,
  lang: AppLang
): string {
  if (actionType === 'EDIT_EXAM_MARK') {
    return lang === 'bn' ? 'পরীক্ষার নম্বর পরিবর্তন অনুরোধ' : 'Mark Edit Approval Request';
  }
  if (actionType === 'EDIT_STUDENT_PROFILE') {
    return lang === 'bn' ? 'শিক্ষার্থীর প্রোফাইল এডিট অনুরোধ' : 'Student Profile Edit Request';
  }
  if (actionType === 'FEE_COLLECTION') {
    return lang === 'bn' ? 'ফি কালেকশন অনুমোদন' : 'Fee Collection Approval';
  }
  if (actionType === 'EDIT_FEE_RECEIPT') {
    return lang === 'bn' ? 'মানি রসিদ এডিট অনুরোধ' : 'Edit Money Receipt Request';
  }
  if (actionType === 'DELETE_FEE_RECEIPT') {
    return lang === 'bn' ? 'মানি রসিদ ডিলিট অনুরোধ' : 'Delete Money Receipt Request';
  }
  if (actionType === 'DELETE_STUDENT_DUE') {
    return lang === 'bn' ? 'বকেয়া ফি ডিলিট অনুরোধ' : 'Delete Student Due Fee Request';
  }
  if (actionType === 'DELETE_STUDENT') {
    return lang === 'bn' ? 'স্টুডেন্ট ডিলিট অনুরোধ' : 'Delete Student Request';
  }
  if (actionType === 'DELETE_SCHOOL_EXPENSE') {
    return lang === 'bn' ? 'স্কুল খরচ ডিলিট অনুরোধ' : 'Delete School Expense Request';
  }
  return lang === 'bn' ? 'টিচার ডিলিট অনুরোধ' : 'Delete Teacher Request';
}

const STUDENT_EDIT_FIELD_META: Array<{
  field: keyof StudentRecord;
  label: string;
  labelBn: string;
}> = [
  { field: 'fullName', label: 'Student Name (English)', labelBn: 'শিক্ষার্থীর নাম (ইংরেজি)' },
  { field: 'fullNameBn', label: 'Student Name (Bangla)', labelBn: 'শিক্ষার্থীর নাম (বাংলা)' },
  { field: 'fatherName', label: "Father's Name (English)", labelBn: 'পিতার নাম (ইংরেজি)' },
  { field: 'fatherNameBn', label: "Father's Name (Bangla)", labelBn: 'পিতার নাম (বাংলা)' },
  { field: 'motherName', label: "Mother's Name (English)", labelBn: 'মাতার নাম (ইংরেজি)' },
  { field: 'motherNameBn', label: "Mother's Name (Bangla)", labelBn: 'মাতার নাম (বাংলা)' },
  { field: 'guardianName', label: 'Guardian Name', labelBn: 'অভিভাবকের নাম' },
  { field: 'guardianNameBn', label: 'Guardian Name (Bangla)', labelBn: 'অভিভাবকের নাম (বাংলা)' },
  { field: 'guardianRelation', label: 'Guardian Relation', labelBn: 'অভিভাবকের সম্পর্ক' },
  { field: 'className', label: 'Class', labelBn: 'শ্রেণি' },
  { field: 'section', label: 'Section', labelBn: 'শাখা' },
  { field: 'rollNumber', label: 'Roll Number', labelBn: 'রোল নম্বর' },
  { field: 'session', label: 'Academic Session', labelBn: 'শিক্ষাবর্ষ' },
  { field: 'phoneNumber', label: 'Mobile Number', labelBn: 'মোবাইল নম্বর' },
  { field: 'bloodGroup', label: 'Blood Group', labelBn: 'রক্তের গ্রুপ' },
  { field: 'dateOfBirth', label: 'Date of Birth', labelBn: 'জন্ম তারিখ' },
  { field: 'gender', label: 'Gender', labelBn: 'লিঙ্গ' },
  { field: 'presentAddress', label: 'Present Address', labelBn: 'বর্তমান ঠিকানা' },
  { field: 'permanentAddress', label: 'Permanent Address', labelBn: 'স্থায়ী ঠিকানা' },
  { field: 'avatarUrl', label: 'Profile Photo', labelBn: 'প্রোফাইল ছবি' },
  { field: 'identityDoc', label: 'Identity Document', labelBn: 'পরিচয়পত্র ডকুমেন্ট' },
  { field: 'fatherNidDoc', label: "Father's NID Document", labelBn: 'পিতার এনআইডি ডকুমেন্ট' },
  { field: 'motherNidDoc', label: "Mother's NID Document", labelBn: 'মাতার এনআইডি ডকুমেন্ট' },
  { field: 'nidDocuments', label: 'Documents', labelBn: 'ডকুমেন্টসমূহ' },
  { field: 'admissionType', label: 'Enrollment Type', labelBn: 'ভর্তির ধরন' },
  { field: 'admissionYear', label: 'Admission Year', labelBn: 'ভর্তির বছর' },
];

function stringifyStudentFieldForDiff(field: keyof StudentRecord, val: unknown): string {
  if (val === undefined || val === null || val === '') return '(Empty)';
  if (field === 'presentAddress' || field === 'permanentAddress') {
    const formatted = formatStructuredAddress(val as StudentRecord['presentAddress']);
    return formatted || '(Empty)';
  }
  if (field === 'avatarUrl') {
    return typeof val === 'string' && val.trim() ? 'Uploaded photo' : '(Removed / Empty)';
  }
  if (field === 'identityDoc' || field === 'fatherNidDoc' || field === 'motherNidDoc') {
    if (val && typeof val === 'object' && 'name' in (val as Record<string, unknown>)) {
      return String((val as Record<string, unknown>).name || 'Uploaded file');
    }
    return '(Removed / Empty)';
  }
  if (field === 'nidDocuments') {
    return Array.isArray(val) && val.length > 0 ? `${val.length} file(s)` : '(Empty)';
  }
  return String(val).trim() || '(Empty)';
}

export function buildStudentProfileEditDiff(
  existing: StudentRecord,
  proposed: Partial<StudentRecord>
): {
  changedFields: StudentEditFieldChange[];
  previousSnapshot: Partial<StudentRecord>;
  proposedPatch: Partial<StudentRecord>;
} {
  const changedFields: StudentEditFieldChange[] = [];
  const previousSnapshot: Record<string, unknown> = {};
  const proposedPatch: Record<string, unknown> = { ...proposed };

  for (const meta of STUDENT_EDIT_FIELD_META) {
    if (!(meta.field in proposed)) continue;
    const oldVal = existing[meta.field];
    const newVal = proposed[meta.field];
    const beforeStr = stringifyStudentFieldForDiff(meta.field, oldVal);
    const afterStr = stringifyStudentFieldForDiff(meta.field, newVal);
    const sameRaw =
      meta.field === 'avatarUrl'
        ? String(oldVal || '') === String(newVal || '')
        : meta.field === 'nidDocuments'
          ? JSON.stringify(oldVal || []) === JSON.stringify(newVal || [])
          : meta.field === 'identityDoc' ||
              meta.field === 'fatherNidDoc' ||
              meta.field === 'motherNidDoc'
            ? JSON.stringify(oldVal || null) === JSON.stringify(newVal || null)
            : beforeStr === afterStr;
    if (!sameRaw) {
      changedFields.push({
        field: String(meta.field),
        label: meta.label,
        labelBn: meta.labelBn,
        before: beforeStr,
        after: afterStr,
      });
      previousSnapshot[meta.field] = oldVal;
    }
  }

  return {
    changedFields,
    previousSnapshot: previousSnapshot as Partial<StudentRecord>,
    proposedPatch: proposedPatch as Partial<StudentRecord>,
  };
}

export function loadAdminApprovalRequests(): AdminApprovalRequest[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ADMIN_APPROVAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AdminApprovalRequest =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.type === 'string' &&
          typeof item.targetId === 'string'
      )
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  } catch {
    return [];
  }
}

export function saveAdminApprovalRequests(requests: AdminApprovalRequest[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = requests.slice(0, 200);
    window.localStorage.setItem(ADMIN_APPROVAL_STORAGE_KEY, JSON.stringify(trimmed));
    window.dispatchEvent(new CustomEvent(ADMIN_APPROVAL_EVENT_NAME, { detail: trimmed }));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function mergeAdminApprovalRequests(
  localList: AdminApprovalRequest[],
  remoteList: AdminApprovalRequest[]
): AdminApprovalRequest[] {
  const map = new Map<string, AdminApprovalRequest>();
  for (const item of remoteList) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of localList) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else if (existing.status === 'PENDING' && item.status !== 'PENDING') {
      map.set(item.id, item);
    } else if (item.status === 'PENDING' && existing.status === 'PENDING') {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 200);
}

export function createAdminApprovalRequestRecord(input: {
  actionType: AdminApprovalActionType;
  targetId: string;
  details: string;
  requestedBy: string;
  requestedByUid?: string;
  requestedByRole?: UserRole;
  payload?: AdminApprovalPayload;
}): AdminApprovalRequest {
  return {
    id: `REQ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    type: input.actionType,
    targetId: input.targetId,
    details: input.details,
    requestedBy: input.requestedBy,
    requestedByUid: input.requestedByUid,
    requestedByRole: input.requestedByRole,
    status: 'PENDING',
    createdAt: new Date().toISOString(),
    isRead: false,
    payload: input.payload,
  };
}

/**
 * Confirmation & Admin Approval Request Generator.
 * Always uses a custom in-app confirmation callback (never window.confirm / window.alert)
 * so it works reliably inside iframes, mobile browsers, and Android WebViews.
 */
export const requestAdminApproval = async (
  actionType: AdminApprovalActionType,
  targetId: string,
  details: string,
  requestedBy: string,
  options?: {
    confirmAction?: (message: string) => Promise<boolean> | boolean;
    lang?: AppLang;
    requestedByUid?: string;
    requestedByRole?: UserRole;
    payload?: AdminApprovalPayload;
    onNotify?: (request: AdminApprovalRequest) => void;
  }
): Promise<{ status: 'CANCELLED' | 'PENDING_APPROVAL'; request?: AdminApprovalRequest }> => {
  const message = getAdminApprovalAlertMessage(actionType, options?.lang || 'bn');
  if (options?.confirmAction) {
    const isConfirmed = await options.confirmAction(message);
    if (!isConfirmed) return { status: 'CANCELLED' };
  }

  const approvalRequest = createAdminApprovalRequestRecord({
    actionType,
    targetId,
    details,
    requestedBy,
    requestedByUid: options?.requestedByUid,
    requestedByRole: options?.requestedByRole,
    payload: options?.payload,
  });

  const existing = loadAdminApprovalRequests();
  const next = [approvalRequest, ...existing.filter((r) => r.id !== approvalRequest.id)];
  saveAdminApprovalRequests(next);
  options?.onNotify?.(approvalRequest);

  return { status: 'PENDING_APPROVAL', request: approvalRequest };
};
