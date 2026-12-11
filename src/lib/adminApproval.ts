import type { FeeReceiptRecord, UserRole } from '../types';
import type { AppLang } from './i18n';

export const ADMIN_APPROVAL_STORAGE_KEY = 'admin_approval_requests';
export const ADMIN_APPROVAL_EVENT_NAME = 'ccs:admin-approval-updated';

export type AdminApprovalActionType =
  | 'FEE_COLLECTION'
  | 'EDIT_FEE_RECEIPT'
  | 'DELETE_FEE_RECEIPT'
  | 'DELETE_STUDENT'
  | 'DELETE_TEACHER'
  | 'DELETE_SCHOOL_EXPENSE';

export function isDeleteApprovalAction(actionType: AdminApprovalActionType): boolean {
  return (
    actionType === 'DELETE_FEE_RECEIPT' ||
    actionType === 'DELETE_STUDENT' ||
    actionType === 'DELETE_TEACHER' ||
    actionType === 'DELETE_SCHOOL_EXPENSE'
  );
}

export type AdminApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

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

export type AdminApprovalPayload =
  | AdminApprovalFeePayload
  | AdminApprovalEditFeeReceiptPayload
  | AdminApprovalDeleteFeeReceiptPayload
  | AdminApprovalDeleteStudentPayload
  | AdminApprovalDeleteTeacherPayload
  | AdminApprovalDeleteSchoolExpensePayload;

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
  if (actionType === 'FEE_COLLECTION') {
    return lang === 'bn' ? 'ফি কালেকশন অনুমোদন' : 'Fee Collection Approval';
  }
  if (actionType === 'EDIT_FEE_RECEIPT') {
    return lang === 'bn' ? 'মানি রসিদ এডিট অনুরোধ' : 'Edit Money Receipt Request';
  }
  if (actionType === 'DELETE_FEE_RECEIPT') {
    return lang === 'bn' ? 'মানি রসিদ ডিলিট অনুরোধ' : 'Delete Money Receipt Request';
  }
  if (actionType === 'DELETE_STUDENT') {
    return lang === 'bn' ? 'স্টুডেন্ট ডিলিট অনুরোধ' : 'Delete Student Request';
  }
  if (actionType === 'DELETE_SCHOOL_EXPENSE') {
    return lang === 'bn' ? 'স্কুল খরচ ডিলিট অনুরোধ' : 'Delete School Expense Request';
  }
  return lang === 'bn' ? 'টিচার ডিলিট অনুরোধ' : 'Delete Teacher Request';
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
