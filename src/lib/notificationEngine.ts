import type {
  NotificationActionTab,
  NotificationCategory,
  NotificationRecord,
  SchoolSettings,
  StaffMember,
  UserProfile,
  UserRole,
} from '../types';
import { generateSafeId, isUserAssignedClassTeacherForClass, SCHOOL_ID } from './utils';

export const CCS_NOTIFICATIONS_STORAGE_KEY = 'ccs_notifications';
export const CCS_SEEN_NOTIFICATION_IDS_KEY = 'ccs_seen_notification_ids_v1';
export const NOTIFICATIONS_UPDATED_EVENT = 'ccs:notifications-updated';
const MAX_STORED_NOTIFICATIONS = 400;
const MAX_SEEN_IDS_PER_USER = 600;

export const ALL_SCHOOL_ROLES: UserRole[] = [
  'headteacher',
  'assistant_headteacher',
  'admin',
  'teacher',
  'staff',
  'accountant',
  'student',
];

export interface TriggerNotificationInput {
  id?: string;
  title: string;
  message: string;
  type: NotificationCategory;
  targetRoles?: UserRole[];
  targetUserIds?: string[];
  targetPhones?: string[];
  actionTab?: NotificationActionTab;
  referenceId?: string;
  relatedEntityType?: NotificationRecord['relatedEntityType'];
  relatedEntityId?: string;
  targetUid?: string;
  createdBy?: string;
}

export interface NotificationVisibilityContext {
  userId?: string | null;
  role: UserRole;
  normalizedPhone?: string | null;
  canSeeFees: boolean;
  isLeadership: boolean;
  currentProfile?: UserProfile | null;
  settings: SchoolSettings;
  staff: StaffMember[];
}

type NotificationCloudSink = (record: NotificationRecord) => void | Promise<void>;

let activeCloudSink: NotificationCloudSink | null = null;

export function registerNotificationCloudSink(sink: NotificationCloudSink | null): void {
  activeCloudSink = sink;
}

export function getNotificationTimeMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object') {
    const maybeTs = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof maybeTs.toMillis === 'function') {
      try {
        return maybeTs.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof maybeTs.seconds === 'number') return maybeTs.seconds * 1000;
    if (typeof maybeTs._seconds === 'number') return maybeTs._seconds * 1000;
  }
  return 0;
}

function cleanStringArray(arr: unknown, maxItems: number, maxLen = 128): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const val = String(item || '').trim().slice(0, maxLen);
    if (!val || seen.has(val)) continue;
    seen.add(val);
    out.push(val);
    if (out.length >= maxItems) break;
  }
  return out;
}

function inferDefaultActionTab(
  category: NotificationCategory,
  relatedEntityType?: NotificationRecord['relatedEntityType']
): NotificationActionTab {
  const key = relatedEntityType || category;
  switch (key) {
    case 'admission':
      return 'admission';
    case 'fee':
      return 'economic_account';
    case 'attendance':
      return 'attendance';
    case 'leave':
      return 'leaves';
    case 'exam_routine':
    case 'exam_schedule':
      return 'exam_routine';
    case 'result':
      return 'results';
    case 'notice':
      return 'notices';
    case 'profile':
    case 'account':
    case 'user':
      return 'profile';
    default:
      return 'home';
  }
}

function inferLegacyTargetUid(
  explicitTargetUid: string | undefined,
  targetRoles: UserRole[],
  targetUserIds: string[]
): string {
  if (explicitTargetUid && explicitTargetUid.trim()) {
    return explicitTargetUid.trim().slice(0, 128);
  }
  if (targetUserIds.length === 1 && targetRoles.length === 0) {
    return targetUserIds[0].slice(0, 128);
  }
  if (targetRoles.length === 1 && targetRoles[0] === 'headteacher') {
    return 'headteacher';
  }
  if (targetRoles.length === 1 && targetRoles[0] === 'admin') {
    return 'admin_only';
  }
  if (
    targetRoles.length > 0 &&
    targetRoles.every((r) => r === 'headteacher' || r === 'admin' || r === 'assistant_headteacher')
  ) {
    return 'admins';
  }
  return 'all';
}

export function resolveNotificationActionTab(n: NotificationRecord): NotificationActionTab {
  if (n.actionTab) return n.actionTab;
  return inferDefaultActionTab(n.type || n.category, n.relatedEntityType);
}

export function normalizeNotificationRecord(raw: Partial<NotificationRecord>): NotificationRecord {
  const category = (raw.category || raw.type || 'notice') as NotificationCategory;
  const targetRoles = Array.isArray(raw.targetRoles)
    ? (cleanStringArray(raw.targetRoles, 10, 32) as UserRole[])
    : undefined;
  const targetUserIds = Array.isArray(raw.targetUserIds)
    ? cleanStringArray(raw.targetUserIds, 50, 128)
    : undefined;
  const targetPhones = Array.isArray(raw.targetPhones)
    ? cleanStringArray(raw.targetPhones, 50, 32)
    : undefined;
  const seenByUserIds = Array.isArray(raw.seenByUserIds)
    ? cleanStringArray(raw.seenByUserIds, 500, 128)
    : undefined;
  const referenceId = (raw.referenceId || raw.relatedEntityId || '').trim().slice(0, 128) || undefined;
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim()
      ? raw.createdAt
      : raw.createdAt && typeof raw.createdAt === 'object'
        ? (() => {
            const ms = getNotificationTimeMs(raw.createdAt);
            return ms > 0 ? new Date(ms).toISOString() : new Date().toISOString();
          })()
        : new Date().toISOString();

  return {
    ...(raw as NotificationRecord),
    id: String(raw.id || generateSafeId('notif')).slice(0, 128),
    title: String(raw.title || 'School Notification').slice(0, 180),
    message: String(raw.message || '').slice(0, 700),
    category,
    type: (raw.type || category) as NotificationCategory,
    targetUid: inferLegacyTargetUid(raw.targetUid, targetRoles || [], targetUserIds || []),
    ...(targetRoles && targetRoles.length > 0 ? { targetRoles } : {}),
    ...(targetUserIds && targetUserIds.length > 0 ? { targetUserIds } : {}),
    ...(targetPhones && targetPhones.length > 0 ? { targetPhones } : {}),
    ...(seenByUserIds !== undefined ? { seenByUserIds } : {}),
    actionTab: raw.actionTab || inferDefaultActionTab(category, raw.relatedEntityType),
    ...(referenceId ? { referenceId, relatedEntityId: raw.relatedEntityId || referenceId } : {}),
    isRead: Boolean(raw.isRead),
    createdBy: String(raw.createdBy || 'system').slice(0, 128),
    schoolId: String(raw.schoolId || SCHOOL_ID),
    createdAt,
  };
}

function emitNotificationsUpdated(list: NotificationRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT, { detail: list }));
  } catch {
    // Ignore in restricted runtimes
  }
}

type SeenNotificationMap = Record<string, string[]>;

function readSeenNotificationMap(): SeenNotificationMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CCS_SEEN_NOTIFICATION_IDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as SeenNotificationMap;
  } catch {
    return {};
  }
}

function writeSeenNotificationMap(map: SeenNotificationMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CCS_SEEN_NOTIFICATION_IDS_KEY, JSON.stringify(map));
  } catch {
    // Ignore restricted webview storage errors
  }
}

export function getSeenNotificationIdsForUser(userId?: string | null): Set<string> {
  const uid = String(userId || '').trim();
  if (!uid) return new Set();
  const map = readSeenNotificationMap();
  const list = Array.isArray(map[uid]) ? map[uid] : [];
  return new Set(list.filter((id) => typeof id === 'string' && id.trim().length > 0));
}

export function recordSeenNotificationIdsForUser(userId: string, notificationIds: string[]): void {
  const uid = String(userId || '').trim();
  if (!uid || notificationIds.length === 0) return;
  const map = readSeenNotificationMap();
  const prev = Array.isArray(map[uid]) ? map[uid] : [];
  const merged = cleanStringArray([...prev, ...notificationIds], MAX_SEEN_IDS_PER_USER, 128);
  map[uid] = merged;
  writeSeenNotificationMap(map);
}

export function readStoredNotifications(): NotificationRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CCS_NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object')
      .map((item) => normalizeNotificationRecord(item as Partial<NotificationRecord>));
  } catch {
    return [];
  }
}

export function writeStoredNotifications(
  list: NotificationRecord[],
  options?: { silent?: boolean }
): NotificationRecord[] {
  const deduped = mergeNotificationLists(list, []);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(CCS_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(deduped));
    } catch {
      // Ignore storage quota errors in restricted webviews; seen IDs remain safe in CCS_SEEN_NOTIFICATION_IDS_KEY
    }
  }
  if (!options?.silent) {
    emitNotificationsUpdated(deduped);
  }
  return deduped;
}

/**
 * Merges two notification lists by ID, preserving union of `seenByUserIds`
 * so a user's seen status is NEVER lost across server syncs or Google Drive restores.
 */
export function mergeNotificationLists(
  primary: NotificationRecord[],
  secondary: NotificationRecord[]
): NotificationRecord[] {
  const map = new Map<string, NotificationRecord>();

  const upsert = (raw: NotificationRecord) => {
    const norm = normalizeNotificationRecord(raw);
    const existing = map.get(norm.id);
    if (!existing) {
      map.set(norm.id, norm);
      return;
    }
    const mergedSeen = cleanStringArray(
      [...(existing.seenByUserIds || []), ...(norm.seenByUserIds || [])],
      500,
      128
    );
    const mergedTargetRoles = cleanStringArray(
      [...(existing.targetRoles || []), ...(norm.targetRoles || [])],
      10,
      32
    ) as UserRole[];
    const mergedTargetUserIds = cleanStringArray(
      [...(existing.targetUserIds || []), ...(norm.targetUserIds || [])],
      50,
      128
    );
    const mergedTargetPhones = cleanStringArray(
      [...(existing.targetPhones || []), ...(norm.targetPhones || [])],
      50,
      32
    );

    const hasSeenArray =
      Array.isArray(existing.seenByUserIds) || Array.isArray(norm.seenByUserIds);

    map.set(norm.id, {
      ...existing,
      ...norm,
      ...(mergedTargetRoles.length > 0 ? { targetRoles: mergedTargetRoles } : {}),
      ...(mergedTargetUserIds.length > 0 ? { targetUserIds: mergedTargetUserIds } : {}),
      ...(mergedTargetPhones.length > 0 ? { targetPhones: mergedTargetPhones } : {}),
      ...(hasSeenArray ? { seenByUserIds: mergedSeen } : {}),
      // Prefer the richer lateReasonReply if one copy has it
      lateReasonReply: norm.lateReasonReply || existing.lateReasonReply,
      lateReasonRepliedAt: norm.lateReasonRepliedAt || existing.lateReasonRepliedAt,
      lateReasonRepliedBy: norm.lateReasonRepliedBy || existing.lateReasonRepliedBy,
      actionTab: norm.actionTab || existing.actionTab,
      referenceId: norm.referenceId || existing.referenceId,
      relatedEntityId: norm.relatedEntityId || existing.relatedEntityId,
      // Keep legacy isRead if neither copy uses seenByUserIds yet
      isRead: hasSeenArray ? Boolean(norm.isRead || existing.isRead) : Boolean(existing.isRead || norm.isRead),
    });
  };

  const seenMap = readSeenNotificationMap();
  const seenUsersByNotifId = new Map<string, string[]>();
  for (const [uid, ids] of Object.entries(seenMap)) {
    if (!uid || !Array.isArray(ids)) continue;
    for (const notifId of ids) {
      const bucket = seenUsersByNotifId.get(notifId);
      if (bucket) {
        bucket.push(uid);
      } else {
        seenUsersByNotifId.set(notifId, [uid]);
      }
    }
  }

  for (const item of secondary) {
    if (item && typeof item === 'object') upsert(item);
  }
  for (const item of primary) {
    if (item && typeof item === 'object') upsert(item);
  }

  return Array.from(map.values())
    .map((item) => {
      const localSeenUsers = seenUsersByNotifId.get(item.id);
      if (!localSeenUsers || localSeenUsers.length === 0) return item;
      const mergedSeen = cleanStringArray(
        [...(item.seenByUserIds || []), ...localSeenUsers],
        500,
        128
      );
      return {
        ...item,
        seenByUserIds: mergedSeen,
      };
    })
    .sort((a, b) => getNotificationTimeMs(b.createdAt) - getNotificationTimeMs(a.createdAt))
    .slice(0, MAX_STORED_NOTIFICATIONS);
}

/**
 * Checks whether a specific user has seen a notification.
 * Uses per-user `seenByUserIds` AND the quota-proof local seen-ID registry so a read
 * notification NEVER reverts to unread across syncs, reloads, or storage limits.
 */
export function isNotificationSeenByUser(
  n: NotificationRecord,
  userId?: string | null
): boolean {
  const uid = String(userId || '').trim();
  if (uid) {
    if (Array.isArray(n.seenByUserIds) && n.seenByUserIds.includes(uid)) {
      return true;
    }
    if (getSeenNotificationIdsForUser(uid).has(n.id)) {
      return true;
    }
  }
  // Legacy records marked isRead: true before seenByUserIds existed (or direct targetUid matches)
  if (
    n.isRead === true &&
    (!Array.isArray(n.seenByUserIds) ||
      n.seenByUserIds.length === 0 ||
      (Boolean(uid) && n.targetUid === uid))
  ) {
    return true;
  }
  return false;
}

export function isAbsenceAlertNotification(n: NotificationRecord): boolean {
  const cat = String(n.category || n.type || '').toLowerCase();
  if (cat !== 'attendance') return false;
  if (n.alarmType === 'consecutive_late_person' || n.alarmType === 'consecutive_late_management') {
    return false;
  }
  const combined = `${String(n.title || '')} ${String(n.message || '')}`;
  if (/bypass present/i.test(combined)) return false;
  return /\babsent\b|অনুপস্থিত/i.test(combined);
}

export function isNotificationVisibleToUser(
  n: NotificationRecord,
  ctx: NotificationVisibilityContext
): boolean {
  // Absence alerts are disabled from bell/in-app notifications (tracked only in Attendance Reports & Absence Call List)
  if (isAbsenceAlertNotification(n)) {
    return false;
  }

  // Strict Economic Account & Financial Privacy: ONLY Admin & Headteacher can view fee/expense/salary notifications
  const isFinancialNotification =
    n.category === 'fee' ||
    n.type === 'fee' ||
    n.actionTab === 'economic_account' ||
    n.actionTab === 'fees' ||
    n.actionTab === 'teacher_salary' ||
    n.relatedEntityType === 'fee';
  if (isFinancialNotification) {
    return ctx.canSeeFees && (ctx.role === 'admin' || ctx.role === 'headteacher');
  }

  const uid = String(ctx.userId || '').trim();
  const phone = String(ctx.normalizedPhone || '').trim();

  const matchesDirectUid =
    Boolean(uid) &&
    ((Array.isArray(n.targetUserIds) && n.targetUserIds.includes(uid)) ||
      (Boolean(n.targetUid) && n.targetUid === uid));

  const matchesDirectPhone =
    Boolean(phone) &&
    ((Array.isArray(n.targetPhones) && n.targetPhones.includes(phone)) ||
      (n.alarmType === 'consecutive_late_person' && n.lateTargetPhone === phone));

  // Direct targeted recipient (non-financial updates)
  if (matchesDirectUid || matchesDirectPhone) {
    return true;
  }

  // Real-time read visibility for Admin, Headteacher & Teacher across all general school updates
  // (Notices, Attendance Reports, Marks/Results, Admissions, Leaves, Routines, Holidays, Academic Updates)
  const isGeneralAcademicOrAdminCategory = [
    'notice',
    'attendance',
    'result',
    'admission',
    'leave',
    'routine',
    'exam',
    'holiday',
    'general',
  ].includes(String(n.category || n.type || '').toLowerCase());
  if (
    isGeneralAcademicOrAdminCategory &&
    (ctx.role === 'admin' ||
      ctx.role === 'headteacher' ||
      ctx.role === 'assistant_headteacher' ||
      ctx.role === 'teacher')
  ) {
    // Exclude private single-user security, admin-only, or headteacher-only approval requests unless targeted
    if (
      n.targetUid !== 'admin_only' &&
      n.targetUid !== 'headteacher' &&
      String(n.relatedEntityType || '') !== 'admin_approval'
    ) {
      return true;
    }
  }

  // Modern role-based targeting (`targetRoles`)
  const hasExplicitModernTargets =
    (Array.isArray(n.targetRoles) && n.targetRoles.length > 0) ||
    (Array.isArray(n.targetUserIds) && n.targetUserIds.length > 0) ||
    (Array.isArray(n.targetPhones) && n.targetPhones.length > 0);

  if (hasExplicitModernTargets) {
    if (Array.isArray(n.targetRoles) && n.targetRoles.includes(ctx.role)) {
      return true;
    }
    return false;
  }

  // Legacy `targetUid` fallback for older records
  if (n.targetUid === 'all') {
    if (
      ctx.role === 'student' &&
      ['fee', 'leave', 'admission', 'account'].includes(String(n.category))
    ) {
      return false;
    }
    return true;
  }
  if (n.targetUid === 'headteacher') return ctx.role === 'headteacher';
  if (n.targetUid === 'admin_only') return ctx.role === 'admin';
  if (n.targetUid === 'admins') return ctx.isLeadership;
  if (n.targetUid === 'late_managers') {
    return (
      ctx.isLeadership ||
      n.assignedClassTeacherUid === uid ||
      isUserAssignedClassTeacherForClass(
        ctx.settings,
        n.lateTargetClass,
        uid || undefined,
        ctx.currentProfile ?? null,
        ctx.staff
      )
    );
  }
  return false;
}

/**
 * Strictly orders notifications so ALL unseen items appear at the top (newest first),
 * followed by ALL seen items below (newest first).
 */
export function sortNotificationsForUser(
  list: NotificationRecord[],
  userId?: string | null
): NotificationRecord[] {
  return [...list].sort((a, b) => {
    const aSeen = isNotificationSeenByUser(a, userId) ? 1 : 0;
    const bSeen = isNotificationSeenByUser(b, userId) ? 1 : 0;
    if (aSeen !== bSeen) return aSeen - bSeen;
    return getNotificationTimeMs(b.createdAt) - getNotificationTimeMs(a.createdAt);
  });
}

export function markNotificationSeenInStore(
  notificationId: string,
  userId: string
): NotificationRecord[] {
  const cleanId = String(notificationId || '').trim();
  const cleanUid = String(userId || '').trim();
  if (!cleanId || !cleanUid) return readStoredNotifications();

  // Always record in the tiny quota-proof seen-ID registry first
  recordSeenNotificationIdsForUser(cleanUid, [cleanId]);

  const current = readStoredNotifications();
  const updated = current.map((n) => {
    if (n.id !== cleanId) return n;
    const prevSeen = Array.isArray(n.seenByUserIds) ? n.seenByUserIds : [];
    const nextSeen = prevSeen.includes(cleanUid)
      ? prevSeen
      : [...prevSeen, cleanUid].slice(-500);
    return {
      ...n,
      seenByUserIds: nextSeen,
      ...(n.targetUid === cleanUid ? { isRead: true } : {}),
    };
  });
  return writeStoredNotifications(updated, { silent: true });
}

export function markAllNotificationsSeenInStore(
  notificationIds: string[],
  userId: string
): NotificationRecord[] {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid || notificationIds.length === 0) return readStoredNotifications();
  const cleanIds = notificationIds.map((id) => String(id || '').trim()).filter(Boolean);
  if (cleanIds.length === 0) return readStoredNotifications();

  // Always record in the tiny quota-proof seen-ID registry first
  recordSeenNotificationIdsForUser(cleanUid, cleanIds);

  const idSet = new Set(cleanIds);
  const current = readStoredNotifications();
  const updated = current.map((n) => {
    if (!idSet.has(n.id)) return n;
    const prevSeen = Array.isArray(n.seenByUserIds) ? n.seenByUserIds : [];
    const nextSeen = prevSeen.includes(cleanUid)
      ? prevSeen
      : [...prevSeen, cleanUid].slice(-500);
    return {
      ...n,
      seenByUserIds: nextSeen,
      ...(n.targetUid === cleanUid ? { isRead: true } : {}),
    };
  });
  return writeStoredNotifications(updated, { silent: true });
}

/**
 * Central global helper to trigger a school notification from ANY module.
 * Saves immediately to `ccs_notifications` (`localStorage`), updates live React
 * state & red unread badge immediately, and forwards to the registered cloud/server sink.
 */
export function triggerNotification(input: TriggerNotificationInput): NotificationRecord {
  const cleanTitle = String(input.title || 'School Notification').trim().slice(0, 180);
  const cleanMessage = String(input.message || '').trim().slice(0, 700);
  const targetRoles = cleanStringArray(input.targetRoles || [], 10, 32) as UserRole[];
  const targetUserIds = cleanStringArray(input.targetUserIds || [], 50, 128);
  const targetPhones = cleanStringArray(input.targetPhones || [], 50, 32);
  const refId = (input.referenceId || input.relatedEntityId || '').trim().slice(0, 128) || undefined;
  const actionTab = input.actionTab || inferDefaultActionTab(input.type, input.relatedEntityType);

  const record: NotificationRecord = normalizeNotificationRecord({
    id: input.id || generateSafeId('notif'),
    title: cleanTitle,
    message: cleanMessage,
    category: input.type,
    type: input.type,
    targetUid: inferLegacyTargetUid(input.targetUid, targetRoles, targetUserIds),
    ...(targetRoles.length > 0 ? { targetRoles } : {}),
    ...(targetUserIds.length > 0 ? { targetUserIds } : {}),
    ...(targetPhones.length > 0 ? { targetPhones } : {}),
    seenByUserIds: [],
    actionTab,
    ...(refId ? { referenceId: refId, relatedEntityId: refId } : {}),
    ...(input.relatedEntityType ? { relatedEntityType: input.relatedEntityType } : {}),
    isRead: false,
    createdBy: String(input.createdBy || 'system').slice(0, 128),
    schoolId: SCHOOL_ID,
    createdAt: new Date().toISOString(),
  });

  const existing = readStoredNotifications();
  writeStoredNotifications([record, ...existing]);

  if (activeCloudSink) {
    try {
      void activeCloudSink(record);
    } catch {
      // Local store already persisted safely
    }
  }

  return record;
}
