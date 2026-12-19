import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Banknote,
  Bell,
  CalendarCheck,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  Megaphone,
  Pencil,
  Phone,
  Plus,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCircle,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeRole, localizeStatus, tx } from '../../lib/i18n';
import {
  canAccessShortcut,
  extractEducationYear,
  formatDateDMY,
  formatDatesInTextDMY,
  formatTimestamp,
  generateSafeId,
  getEducationYearOptions,
  getTodayISO,
  resolveClassFeeStructure,
  sanitizeTelHref,
} from '../../lib/utils';
import {
  isNotificationSeenByUser,
  isNotificationVisibleToUser,
  resolveNotificationActionTab,
  sortNotificationsForUser,
} from '../../lib/notificationEngine';
import { extractMatchPairKeyFromRef } from '../../lib/accountMatchDetector';
import {
  getAdminApprovalActionLabel,
  isDeleteApprovalAction,
  isHeadteacherOnlyApprovalAction,
  type AdminApprovalEditExamMarkPayload,
  type AdminApprovalEditStudentProfilePayload,
  type AdminApprovalRequest,
} from '../../lib/adminApproval';
import {
  createEmptySubjectsMap,
  formatExamTimeRange,
  getClassSubjectChoices,
  getDayNameFromISO,
  localizeDayName,
  localizeMasterExamTitle,
  sortRoutineRows,
} from '../../lib/examRoutineUtils';
import { formatStructuredAddress } from '../../lib/bdLocations';
import {
  CLASS_LIST,
  EXAM_SCHEDULE_DATE_FIELDS,
  OFFICIAL_EXAMINATIONS,
  type AdmissionFieldMismatch,
  type AdmissionRecord,
  type AttendanceRecord,
  type ExamRoutineDateRow,
  type ExamScheduleDates,
  type ExamScheduleRecord,
  type LeaveRecord,
  type MasterExamRoutineRecord,
  type NoticeRecord,
  type NotificationRecord,
  type SubPageId,
  type TabId,
  type UploadedDocumentFile,
  type UserProfile,
} from '../../types';
import {
  AdmissionApprovalModal,
  type AdmissionApprovalPayload,
} from '../AdmissionApprovalModal';
import { DocumentPreviewModal } from '../DocumentUploadSection';

interface NotificationsTabProps {
  onNavigateTab: (tab: TabId) => void;
  onOpenSubPage: (page: SubPageId) => void;
}

export const NotificationsTab: React.FC<NotificationsTabProps> = ({
  onNavigateTab,
  onOpenSubPage,
}) => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    language,
    settings,
    markSystem,
    students,
    staff,
    notifications,
    adminApprovalRequests,
    admissions,
    leaves,
    users,
    notices,
    attendance,
    examRoutineSheets,
    examSchedules,
    markNotificationRead,
    markAllNotificationsRead,
    submitLateAlarmReason,
    approveAdminApprovalRequest,
    rejectAdminApprovalRequest,
    updateAdmission,
    approveAdmission,
    rejectAndDeleteAdmission,
    approveLeave,
    rejectAndDeleteLeave,
    updateUserAccount,
    rejectAndDeleteUser,
    approveExamScheduleInitial,
    approveExamScheduleChange,
    rejectExamSchedule,
    approveExamRoutineSheet,
    rejectExamRoutineSheet,
    accountMatchPairs,
    openAccountMatchReview,
    pushToast,
  } = useSchool();

  const canSeeFees = canAccessShortcut(effectiveRole, 'economic_account');
  const canReviewActions = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const isStrictAdminRole = effectiveRole === 'admin';
  const isLeadership =
    effectiveRole === 'headteacher' ||
    effectiveRole === 'admin' ||
    effectiveRole === 'assistant_headteacher';

  const [selectedNotif, setSelectedNotif] = useState<NotificationRecord | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [showApprovalHistory, setShowApprovalHistory] = useState(false);
  const [reviewMarkEditReqId, setReviewMarkEditReqId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);
  const [lateReasonDraft, setLateReasonDraft] = useState('');
  const [submittingLateReason, setSubmittingLateReason] = useState(false);

  const isHeadteacherRole = effectiveRole === 'headteacher';

  const activeReviewMarkEditReq: AdminApprovalRequest | null = useMemo(
    () =>
      reviewMarkEditReqId
        ? adminApprovalRequests.find((r) => r.id === reviewMarkEditReqId) || null
        : null,
    [adminApprovalRequests, reviewMarkEditReqId]
  );

  const pendingAdminApprovals = useMemo(
    () =>
      adminApprovalRequests.filter((r) => {
        if (r.status !== 'PENDING') return false;
        if (isHeadteacherOnlyApprovalAction(r.type)) return isHeadteacherRole;
        const requiresStrictAdmin =
          r.type === 'EDIT_FEE_RECEIPT' || isDeleteApprovalAction(r.type);
        return requiresStrictAdmin ? isStrictAdminRole : canReviewActions;
      }),
    [adminApprovalRequests, canReviewActions, isHeadteacherRole, isStrictAdminRole]
  );

  const processedAdminApprovals = useMemo(
    () =>
      adminApprovalRequests
        .filter((r) => {
          if (r.status === 'PENDING') return false;
          if (isHeadteacherOnlyApprovalAction(r.type)) return isHeadteacherRole;
          const requiresStrictAdmin =
            r.type === 'EDIT_FEE_RECEIPT' || isDeleteApprovalAction(r.type);
          return requiresStrictAdmin ? isStrictAdminRole : canReviewActions;
        })
        .slice(0, 10),
    [adminApprovalRequests, canReviewActions, isHeadteacherRole, isStrictAdminRole]
  );

  const handleApproveAdminRequest = async (requestId: string) => {
    setApprovalBusyId(requestId);
    try {
      await approveAdminApprovalRequest(requestId);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to approve request', 'অনুরোধ অনুমোদন করা যায়নি')
      );
    } finally {
      setApprovalBusyId(null);
    }
  };

  const handleRejectAdminRequest = async (requestId: string) => {
    setApprovalBusyId(requestId);
    try {
      await rejectAdminApprovalRequest(requestId);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to reject request', 'অনুরোধ বাতিল করা যায়নি')
      );
    } finally {
      setApprovalBusyId(null);
    }
  };

  // Inline Fix & Resolve editor for red-marked admission mismatches inside notification modal
  const [editingAdmission, setEditingAdmission] = useState(false);
  const [admEditForm, setAdmEditForm] = useState({
    applicantNameBn: '',
    applicantName: '',
    fatherNameBn: '',
    fatherName: '',
    motherNameBn: '',
    motherName: '',
    appliedClass: CLASS_LIST[0] as string,
    admissionYear: extractEducationYear(settings.academicSession) || '2026',
    guardianName: '',
    dateOfBirth: '',
    address: '',
  });

  // Inline date editor for Headteacher reviewing Stage 1 Examination Schedule inside notification modal
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [scheduleDatesDraft, setScheduleDatesDraft] = useState<ExamScheduleDates>({
    examStartDate: '',
    examEndDate: '',
    markEntryDate: '',
    markEntryLastDate: '',
    resultPrepareDate: '',
    resultPublishedDate: '',
  });

  // Inline editor for Headteacher reviewing Exam Routine inside notification modal
  const [editingRoutine, setEditingRoutine] = useState(false);
  const [routineStartTimeDraft, setRoutineStartTimeDraft] = useState('10:00');
  const [routineEndTimeDraft, setRoutineEndTimeDraft] = useState('12:00');
  const [routineRowsDraft, setRoutineRowsDraft] = useState<ExamRoutineDateRow[]>([]);

  const classSubjectsMap = useMemo(() => {
    const map: Record<string, ReturnType<typeof getClassSubjectChoices>> = {};
    CLASS_LIST.forEach((cls) => {
      map[cls] = getClassSubjectChoices(markSystem, cls);
    });
    return map;
  }, [markSystem]);

  // Headteacher/Admin Approval modal to assign Roll Number, Section & Academic Session before enrollment
  const [approveAdmissionTarget, setApproveAdmissionTarget] = useState<AdmissionRecord | null>(null);

  const activeMatchPairKeys = useMemo(
    () => new Set(accountMatchPairs.map((p) => p.pairKey)),
    [accountMatchPairs]
  );

  const relevant = useMemo(() => {
    const visible = notifications.filter((n) => {
      const pk = extractMatchPairKeyFromRef(n.referenceId || n.relatedEntityId);
      if (pk && !activeMatchPairKeys.has(pk)) return false;
      return isNotificationVisibleToUser(n, {
        userId: authUser?.uid,
        role: effectiveRole,
        normalizedPhone: currentProfile?.normalizedPhone,
        canSeeFees,
        isLeadership,
        currentProfile,
        settings,
        staff,
      });
    });
    return sortNotificationsForUser(visible, authUser?.uid);
  }, [
    activeMatchPairKeys,
    authUser?.uid,
    canSeeFees,
    currentProfile,
    effectiveRole,
    isLeadership,
    notifications,
    settings,
    staff,
  ]);

  const unreadNotifications = useMemo(
    () => relevant.filter((n) => !isNotificationSeenByUser(n, authUser?.uid)),
    [authUser?.uid, relevant]
  );
  const seenNotifications = useMemo(
    () => relevant.filter((n) => isNotificationSeenByUser(n, authUser?.uid)),
    [authUser?.uid, relevant]
  );

  // Always read the latest synced version of the open notification (for live reply updates)
  const liveSelectedNotif = useMemo(() => {
    if (!selectedNotif) return null;
    return notifications.find((n) => n.id === selectedNotif.id) || selectedNotif;
  }, [notifications, selectedNotif]);

  const unreadCount = unreadNotifications.length;

  const getUnresolvedMismatches = (adm: AdmissionRecord): AdmissionFieldMismatch[] =>
    (adm.verificationMismatches || []).filter((m) => !m.resolved);

  const hasUnresolvedAdmissionMismatches = (adm: AdmissionRecord): boolean => {
    if (adm.status !== 'pending') return false;
    return adm.verificationStatus === 'mismatch' || getUnresolvedMismatches(adm).length > 0;
  };

  const getIcon = (category: NotificationRecord['category']) => {
    switch (category) {
      case 'notice':
        return { icon: <Megaphone className="w-5 h-5 text-[#1877F2]" />, bg: 'bg-[#E7F3FF]' };
      case 'admission':
        return { icon: <UserPlus className="w-5 h-5 text-rose-600" />, bg: 'bg-rose-50' };
      case 'leave':
        return { icon: <Clock className="w-5 h-5 text-amber-600" />, bg: 'bg-amber-50' };
      case 'fee':
        return { icon: <Banknote className="w-5 h-5 text-emerald-600" />, bg: 'bg-emerald-50' };
      case 'attendance':
        return { icon: <CalendarCheck className="w-5 h-5 text-sky-600" />, bg: 'bg-sky-50' };
      case 'exam_schedule':
        return { icon: <CalendarDays className="w-5 h-5 text-violet-600" />, bg: 'bg-violet-50' };
      case 'exam_routine':
        return { icon: <CalendarDays className="w-5 h-5 text-[#0B3B8C]" />, bg: 'bg-[#E7F3FF]' };
      case 'result':
        return { icon: <Award className="w-5 h-5 text-indigo-600" />, bg: 'bg-indigo-50' };
      case 'profile':
        return { icon: <UserCircle className="w-5 h-5 text-teal-600" />, bg: 'bg-teal-50' };
      default:
        return { icon: <ShieldCheck className="w-5 h-5 text-indigo-600" />, bg: 'bg-indigo-50' };
    }
  };

  // Resolve the live linked record for the currently selected notification
  const linkedDetails = useMemo(() => {
    if (!selectedNotif) return null;
    const entityType =
      selectedNotif.relatedEntityType ||
      (selectedNotif.category === 'admission'
        ? 'admission'
        : selectedNotif.category === 'leave'
          ? 'leave'
          : selectedNotif.category === 'account'
            ? 'user'
            : selectedNotif.category === 'notice'
              ? 'notice'
              : selectedNotif.category === 'attendance'
                ? 'attendance'
                : selectedNotif.category === 'exam_schedule'
                  ? 'exam_schedule'
                  : selectedNotif.category === 'exam_routine'
                    ? 'exam_routine'
                    : undefined);
    const entityId = selectedNotif.relatedEntityId || '';

    if (entityType === 'exam_routine') {
      const matched: MasterExamRoutineRecord | undefined =
        (entityId ? examRoutineSheets.find((s) => s.id === entityId) : undefined) ||
        examRoutineSheets.find((s) =>
          selectedNotif.title.toLowerCase().includes(s.examName.toLowerCase())
        );
      if (matched) return { kind: 'exam_routine' as const, record: matched };
    }

    if (entityType === 'exam_schedule') {
      const matched: ExamScheduleRecord | undefined =
        (entityId ? examSchedules.find((s) => s.id === entityId) : undefined) ||
        examSchedules.find((s) =>
          selectedNotif.title.toLowerCase().includes(s.examName.toLowerCase())
        );
      if (matched) return { kind: 'exam_schedule' as const, record: matched };
    }

    if (entityType === 'admission') {
      const matched: AdmissionRecord | undefined =
        (entityId ? admissions.find((a) => a.id === entityId) : undefined) ||
        admissions.find((a) =>
          selectedNotif.message.toLowerCase().includes(a.applicantName.toLowerCase())
        );
      if (matched) return { kind: 'admission' as const, record: matched };
    }

    if (entityType === 'leave') {
      const matched: LeaveRecord | undefined =
        (entityId ? leaves.find((l) => l.id === entityId) : undefined) ||
        leaves.find(
          (l) =>
            l.applicantId === selectedNotif.createdBy ||
            selectedNotif.message.toLowerCase().includes(l.applicantName.toLowerCase())
        );
      if (matched) return { kind: 'leave' as const, record: matched };
    }

    if (entityType === 'user') {
      const matched: UserProfile | undefined =
        (entityId ? users.find((u) => u.uid === entityId || u.id === entityId) : undefined) ||
        users.find((u) => u.uid === selectedNotif.createdBy);
      if (matched) return { kind: 'user' as const, record: matched };
    }

    if (entityType === 'notice') {
      const matched: NoticeRecord | undefined =
        (entityId ? notices.find((n) => n.id === entityId) : undefined) ||
        notices.find((n) => selectedNotif.title.includes(n.title.slice(0, 30)));
      if (matched) return { kind: 'notice' as const, record: matched };
    }

    if (entityType === 'attendance' && entityId) {
      const matched: AttendanceRecord | undefined = attendance.find((a) => a.id === entityId);
      if (matched) return { kind: 'attendance' as const, record: matched };
    }

    return { kind: 'generic' as const };
  }, [admissions, attendance, examRoutineSheets, examSchedules, leaves, notices, selectedNotif, users]);

  const startEditingAdmission = (adm: AdmissionRecord) => {
    setAdmEditForm({
      applicantNameBn: adm.applicantNameBn || '',
      applicantName: adm.applicantName || '',
      fatherNameBn: adm.fatherNameBn || '',
      fatherName: adm.fatherName || '',
      motherNameBn: adm.motherNameBn || '',
      motherName: adm.motherName || '',
      appliedClass: adm.appliedClass || CLASS_LIST[0],
      admissionYear: extractEducationYear(adm.admissionYear || settings.academicSession),
      guardianName: adm.guardianName || '',
      dateOfBirth: adm.dateOfBirth || '',
      address: formatStructuredAddress(adm.presentAddress) || adm.address || '',
    });
    setEditingAdmission(true);
  };

  const handleSaveAdmissionFixes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkedDetails || linkedDetails.kind !== 'admission') return;
    setActionBusy(true);
    try {
      await updateAdmission(linkedDetails.record.id, {
        applicantNameBn: admEditForm.applicantNameBn.trim(),
        applicantName: admEditForm.applicantName.trim(),
        fatherNameBn: admEditForm.fatherNameBn.trim(),
        fatherName: admEditForm.fatherName.trim(),
        motherNameBn: admEditForm.motherNameBn.trim(),
        motherName: admEditForm.motherName.trim(),
        appliedClass: admEditForm.appliedClass,
        admissionYear: extractEducationYear(admEditForm.admissionYear || settings.academicSession),
        guardianName: admEditForm.guardianName.trim(),
        dateOfBirth: admEditForm.dateOfBirth.trim(),
        address: admEditForm.address.trim(),
        markResolved: true,
      });
      setEditingAdmission(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to save corrections.', 'সংশোধন সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setActionBusy(false);
    }
  };

  const navigateToActionTab = (n: NotificationRecord) => {
    setSelectedNotif(null);
    const target = resolveNotificationActionTab(n);
    if (target === 'home') {
      onNavigateTab('home');
      return;
    }
    if (target === 'attendance') {
      onNavigateTab('attendance');
      return;
    }
    if (target === 'profile') {
      onOpenSubPage('profile');
      return;
    }
    if (target === 'notices') {
      onOpenSubPage('notices');
      return;
    }
    const normalizedTarget =
      target === 'fees' || target === 'teacher_salary' ? 'economic_account' : target;
    if (canAccessShortcut(effectiveRole, normalizedTarget)) {
      onOpenSubPage(normalizedTarget as SubPageId);
      return;
    }
    onNavigateTab('home');
  };

  const openNotificationDetailsModal = (n: NotificationRecord) => {
    setConfirmReject(false);
    setEditingAdmission(false);
    setEditingSchedule(false);
    setEditingRoutine(false);
    if (n.category === 'exam_schedule' && n.relatedEntityId) {
      const sch = examSchedules.find((s) => s.id === n.relatedEntityId);
      const src = sch?.pendingDates || sch?.publishedDates;
      if (src) {
        setScheduleDatesDraft({
          examStartDate: src.examStartDate || '',
          examEndDate: src.examEndDate || '',
          markEntryDate: src.markEntryDate || '',
          markEntryLastDate: src.markEntryLastDate || '',
          resultPrepareDate: src.resultPrepareDate || '',
          resultPublishedDate: src.resultPublishedDate || '',
        });
      }
    }
    if (n.category === 'exam_routine' && n.relatedEntityId) {
      const sheet = examRoutineSheets.find((s) => s.id === n.relatedEntityId);
      if (sheet) {
        setRoutineStartTimeDraft(sheet.startTime || '10:00');
        setRoutineEndTimeDraft(sheet.endTime || '12:00');
        setRoutineRowsDraft(
          sortRoutineRows(sheet.rows || []).map((r) => ({
            ...r,
            dayName: r.dayName || getDayNameFromISO(r.examDate).en,
            subjects: { ...createEmptySubjectsMap(), ...(r.subjects || {}) },
          }))
        );
      }
    }
    setLateReasonDraft(n.lateReasonReply || '');
    const uid = authUser?.uid;
    const prevSeen = Array.isArray(n.seenByUserIds) ? n.seenByUserIds : [];
    const nextSeen = uid && !prevSeen.includes(uid) ? [...prevSeen, uid] : prevSeen;
    setSelectedNotif({ ...n, seenByUserIds: nextSeen });
    if (!isNotificationSeenByUser(n, authUser?.uid)) {
      void markNotificationRead(n.id);
    }
  };

  const findLinkedMarkEditRequest = (n: NotificationRecord): AdminApprovalRequest | null => {
    const refId = String(n.referenceId || n.relatedEntityId || '').trim();
    if (!refId) return null;
    return (
      adminApprovalRequests.find((r) => r.type === 'EDIT_EXAM_MARK' && r.id === refId) || null
    );
  };

  const handleSelectNotification = async (n: NotificationRecord) => {
    // 1. Immediately mark as seen for this user & persist so unseen badge drops and item moves down
    if (!isNotificationSeenByUser(n, authUser?.uid)) {
      void markNotificationRead(n.id);
    }
    // 1b. If Headteacher/Admin taps a Possible Match / Duplicate Account alert, open the side-by-side Match Review Modal
    const matchPairKey = extractMatchPairKeyFromRef(n.referenceId || n.relatedEntityId);
    if (matchPairKey) {
      openAccountMatchReview(matchPairKey);
      return;
    }
    // 2. If Headteacher taps a Mark Edit Approval Request notification, open the dedicated Mark Edit Review Modal
    const linkedMarkEdit = findLinkedMarkEditRequest(n);
    if (linkedMarkEdit && isHeadteacherRole) {
      setReviewMarkEditReqId(linkedMarkEdit.id);
      return;
    }
    // 3. For 3-day consecutive late alarms (which require inline reason reply), open the inline detail modal
    if (
      n.alarmType === 'consecutive_late_person' ||
      n.alarmType === 'consecutive_late_management'
    ) {
      openNotificationDetailsModal(n);
      return;
    }
    // 4. Navigate directly to the relevant screen (actionTab)
    navigateToActionTab(n);
  };

  const handleSubmitLateReason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveSelectedNotif) return;
    const clean = lateReasonDraft.trim();
    if (clean.length < 3) {
      pushToast(
        'error',
        tx(
          language,
          'Please write a clear reason for arriving late (at least 3 characters).',
          'অনুগ্রহ করে দেরি হওয়ার সুস্পষ্ট কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
        )
      );
      return;
    }
    setSubmittingLateReason(true);
    try {
      await submitLateAlarmReason(liveSelectedNotif.id, clean);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to submit reason.', 'কারণ জমা দেওয়া যায়নি।')
      );
    } finally {
      setSubmittingLateReason(false);
    }
  };

  const handleNavigateRelatedSection = (n: NotificationRecord) => {
    navigateToActionTab(n);
  };

  const handleApproveLinked = async () => {
    if (!linkedDetails || !canReviewActions) return;
    if (linkedDetails.kind === 'admission') {
      // Always open Headteacher approval modal to assign Roll Number, Section & Academic Session
      setApproveAdmissionTarget(linkedDetails.record);
      return;
    }

    setActionBusy(true);
    try {
      if (linkedDetails.kind === 'leave') {
        await approveLeave(linkedDetails.record);
      } else if (linkedDetails.kind === 'user') {
        await updateUserAccount(linkedDetails.record.id, { status: 'approved' });
      } else if (linkedDetails.kind === 'exam_schedule') {
        if (
          linkedDetails.record.status === 'pending_headteacher' &&
          effectiveRole === 'headteacher'
        ) {
          await approveExamScheduleInitial(
            linkedDetails.record.id,
            editingSchedule ? scheduleDatesDraft : undefined
          );
          setEditingSchedule(false);
        } else if (
          linkedDetails.record.status === 'pending_admin' &&
          effectiveRole === 'admin'
        ) {
          await approveExamScheduleChange(linkedDetails.record.id);
        }
      } else if (
        linkedDetails.kind === 'exam_routine' &&
        linkedDetails.record.status === 'pending_headteacher' &&
        effectiveRole === 'headteacher'
      ) {
        await approveExamRoutineSheet(
          linkedDetails.record.id,
          editingRoutine
            ? {
                startTime: routineStartTimeDraft,
                endTime: routineEndTimeDraft,
                rows: routineRowsDraft,
              }
            : undefined
        );
        setEditingRoutine(false);
      }
      setConfirmReject(false);
      setEditingAdmission(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to approve request.', 'অনুরোধ অনুমোদন করা যায়নি।')
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmAdmissionApprove = async (payload: AdmissionApprovalPayload) => {
    if (!approveAdmissionTarget) return;
    setActionBusy(true);
    try {
      await approveAdmission(approveAdmissionTarget, payload);
      setApproveAdmissionTarget(null);
      setEditingAdmission(false);
      setConfirmReject(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to approve request.', 'অনুরোধ অনুমোদন করা যায়নি।')
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleRejectLinked = async () => {
    if (!linkedDetails || !canReviewActions) return;
    setActionBusy(true);
    try {
      if (linkedDetails.kind === 'admission') {
        await rejectAndDeleteAdmission(linkedDetails.record);
        setSelectedNotif(null);
      } else if (linkedDetails.kind === 'leave') {
        await rejectAndDeleteLeave(linkedDetails.record);
        setSelectedNotif(null);
      } else if (linkedDetails.kind === 'user') {
        await rejectAndDeleteUser(linkedDetails.record);
        setSelectedNotif(null);
      } else if (linkedDetails.kind === 'exam_schedule') {
        const wasInitial = linkedDetails.record.status === 'pending_headteacher';
        await rejectExamSchedule(linkedDetails.record.id);
        setEditingSchedule(false);
        if (wasInitial) setSelectedNotif(null);
      } else if (linkedDetails.kind === 'exam_routine') {
        await rejectExamRoutineSheet(linkedDetails.record.id);
        setEditingRoutine(false);
      }
      setConfirmReject(false);
      setEditingAdmission(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to reject request.', 'অনুরোধ বাতিল করা যায়নি।')
      );
    } finally {
      setActionBusy(false);
    }
  };

  const isPendingReviewable =
    linkedDetails &&
    ((canReviewActions &&
      ((linkedDetails.kind === 'admission' && linkedDetails.record.status === 'pending') ||
        (linkedDetails.kind === 'leave' && linkedDetails.record.status === 'pending') ||
        (linkedDetails.kind === 'user' && linkedDetails.record.status === 'pending'))) ||
      // Stage 1: ONLY Headteacher approves initial publish
      (linkedDetails.kind === 'exam_schedule' &&
        linkedDetails.record.status === 'pending_headteacher' &&
        effectiveRole === 'headteacher') ||
      // Stage 2: STRICTLY Admin only approves post-publish date edits
      (linkedDetails.kind === 'exam_schedule' &&
        linkedDetails.record.status === 'pending_admin' &&
        effectiveRole === 'admin') ||
      // Exam Routine Approval: STRICTLY Headteacher approves & publishes
      (linkedDetails.kind === 'exam_routine' &&
        linkedDetails.record.status === 'pending_headteacher' &&
        effectiveRole === 'headteacher'));

  return (
    <div className="space-y-4 pb-28">
      {canReviewActions && (pendingAdminApprovals.length > 0 || processedAdminApprovals.length > 0) && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden border border-[#E4E6EB]">
          <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#050505] truncate">
                  {tx(language, 'Pending Admin Approvals', 'অ্যাডমিন অনুমোদনের অপেক্ষায়')}
                </h2>
                <p className="text-xs text-[#65676B]">
                  {pendingAdminApprovals.length > 0
                    ? tx(
                        language,
                        `${pendingAdminApprovals.length} pending request${pendingAdminApprovals.length === 1 ? '' : 's'} requiring action`,
                        `${fmtDigits(pendingAdminApprovals.length, 'bn')}টি অনুরোধ অনুমোদনের অপেক্ষায় রয়েছে`
                      )
                    : tx(
                        language,
                        'All approval requests have been reviewed',
                        'সকল অনুমোদন অনুরোধ পর্যালোচনা করা হয়েছে'
                      )}
                </p>
              </div>
            </div>
            {processedAdminApprovals.length > 0 && (
              <button
                type="button"
                onClick={() => setShowApprovalHistory((prev) => !prev)}
                className="min-h-[38px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {showApprovalHistory
                  ? tx(language, 'Hide History', 'ইতিহাস লুকান')
                  : tx(
                      language,
                      `History (${processedAdminApprovals.length})`,
                      `ইতিহাস (${fmtDigits(processedAdminApprovals.length, 'bn')})`
                    )}
              </button>
            )}
          </div>

          {pendingAdminApprovals.length > 0 && (
            <div className="divide-y divide-[#E4E6EB]">
              {pendingAdminApprovals.map((req) => {
                const isBusy = approvalBusyId === req.id;
                const isFee = req.type === 'FEE_COLLECTION';
                const isEditReceipt = req.type === 'EDIT_FEE_RECEIPT';
                const isEditStudent = req.type === 'EDIT_STUDENT_PROFILE';
                const isEditMark = req.type === 'EDIT_EXAM_MARK';
                const isNonDestructive = isFee || isEditReceipt || isEditStudent || isEditMark;
                const studentEditPayload =
                  isEditStudent && req.payload && req.payload.kind === 'EDIT_STUDENT_PROFILE'
                    ? (req.payload as AdminApprovalEditStudentProfilePayload)
                    : null;
                const markEditPayload =
                  isEditMark && req.payload && req.payload.kind === 'EDIT_EXAM_MARK'
                    ? (req.payload as AdminApprovalEditExamMarkPayload)
                    : null;
                return (
                  <div key={req.id} className="p-4 flex flex-col gap-3">
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          isEditMark
                            ? 'bg-amber-100 text-amber-800'
                            : isNonDestructive
                              ? 'bg-[#E7F3FF] text-[#1877F2]'
                              : 'bg-red-50 text-[#E41E3F]'
                        }`}
                      >
                        {isEditMark ? (
                          <Award className="w-5 h-5" />
                        ) : isEditReceipt || isEditStudent ? (
                          <Pencil className="w-5 h-5" />
                        ) : isFee ? (
                          <Banknote className="w-5 h-5" />
                        ) : (
                          <Trash2 className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#050505]">
                            {getAdminApprovalActionLabel(req.type, language)}
                          </span>
                          <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md whitespace-nowrap">
                            {isEditStudent || isEditMark
                              ? tx(language, 'Pending Headteacher Approval', 'প্রধান শিক্ষকের অনুমোদনের অপেক্ষায়')
                              : isEditReceipt
                                ? tx(language, 'Pending Edit Approval', 'এডিট অনুমোদনের অপেক্ষায়')
                                : isFee
                                  ? tx(language, 'Pending Approval', 'অনুমোদনের অপেক্ষায়')
                                  : tx(language, 'Pending Deletion', 'ডিলিট অপেক্ষমাণ')}
                          </span>
                        </div>
                        {markEditPayload ? (
                          <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                              <span className="font-extrabold text-[#050505]">
                                {language === 'bn' && markEditPayload.studentNameBn
                                  ? markEditPayload.studentNameBn
                                  : markEditPayload.studentName}{' '}
                                <span className="text-[#1877F2] font-mono-num">
                                  ({localizeClassName(markEditPayload.className, language)},{' '}
                                  {tx(language, 'Roll', 'রোল')}{' '}
                                  {fmtDigits(markEditPayload.rollNumber, language)})
                                </span>
                              </span>
                              <span className="font-bold text-[#65676B]">
                                {markEditPayload.subject} · {markEditPayload.examName}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap text-xs">
                              <span className="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-mono-num font-bold line-through">
                                {tx(language, 'Previous:', 'পূর্বের:')}{' '}
                                {fmtDigits(markEditPayload.previousObtainedMarks, language)}/
                                {fmtDigits(markEditPayload.fullMarks, language)} (
                                {markEditPayload.previousGrade})
                              </span>
                              <ArrowRight className="w-3.5 h-3.5 text-[#65676B] shrink-0" />
                              <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono-num font-extrabold">
                                {tx(language, 'Proposed:', 'প্রস্তাবিত:')}{' '}
                                {fmtDigits(markEditPayload.proposedObtainedMarks, language)}/
                                {fmtDigits(markEditPayload.fullMarks, language)} (
                                {markEditPayload.proposedGrade})
                              </span>
                            </div>
                            <p className="text-xs text-[#050505] bg-amber-50/70 border border-amber-200 rounded-lg px-2.5 py-1.5">
                              <span className="font-bold text-amber-950">
                                {tx(language, 'Reason:', 'কারণ:')}{' '}
                              </span>
                              {markEditPayload.reason}
                            </p>
                          </div>
                        ) : (
                          <p className="text-sm text-[#050505] leading-relaxed">{req.details}</p>
                        )}
                        {studentEditPayload && studentEditPayload.changedFields.length > 0 && (
                          <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-2.5 space-y-1">
                            {studentEditPayload.changedFields.map((ch) => (
                              <div key={ch.field} className="text-xs flex flex-wrap items-baseline gap-1.5">
                                <span className="font-bold text-[#050505]">
                                  {language === 'bn' ? ch.labelBn : ch.label}:
                                </span>
                                <span className="line-through text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded">
                                  {ch.before}
                                </span>
                                <span className="text-[#65676B] font-bold">→</span>
                                <span className="font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded">
                                  {ch.after}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        <p className="text-xs text-[#65676B]">
                          {tx(language, 'Requested by', 'অনুরোধকারী')}:{' '}
                          <span className="font-semibold text-[#050505]">{req.requestedBy}</span>
                          {req.requestedByRole ? ` (${localizeRole(req.requestedByRole, language)})` : ''}
                          {' · '}
                          <span className="font-mono-num">{formatTimestamp(req.createdAt)}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      {isEditMark && markEditPayload && (
                        <button
                          type="button"
                          onClick={() => setReviewMarkEditReqId(req.id)}
                          className="min-h-[42px] px-3.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EBFF] text-[#1877F2] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Award className="w-4 h-4" />
                          {tx(language, 'Review Details', 'বিস্তারিত দেখুন')}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRejectAdminRequest(req.id)}
                        className="min-h-[42px] px-4 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4 text-[#65676B]" />
                        {tx(language, 'Reject', 'বাতিল করুন')}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleApproveAdminRequest(req.id)}
                        className={`min-h-[42px] px-4 rounded-lg text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer ${
                          isNonDestructive
                            ? 'bg-[#1877F2] hover:bg-[#166FE5]'
                            : 'bg-[#E41E3F] hover:bg-[#C81936]'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {isBusy
                          ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ...')
                          : isEditMark
                            ? tx(language, 'Approve', 'অনুমোদন করুন')
                            : isEditReceipt || isEditStudent
                              ? tx(language, 'Approve Edit', 'এডিট অনুমোদন')
                              : isFee
                                ? tx(language, 'Approve', 'অনুমোদন করুন')
                                : tx(language, 'Approve Delete', 'ডিলিট অনুমোদন')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {showApprovalHistory && processedAdminApprovals.length > 0 && (
            <div className="border-t border-[#E4E6EB] bg-[#F7F8FA] divide-y divide-[#E4E6EB]">
              {processedAdminApprovals.map((req) => (
                <div key={req.id} className="px-4 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#050505]">
                      {getAdminApprovalActionLabel(req.type, language)}
                    </p>
                    <p className="text-xs text-[#65676B] line-clamp-2 mt-0.5">{req.details}</p>
                    <p className="text-[11px] text-[#65676B] mt-1">
                      {req.requestedBy}
                      {req.reviewedBy
                        ? ` · ${tx(language, 'Reviewed by', 'পর্যালোচনাকারী')} ${req.reviewedBy}`
                        : ''}
                      {req.reviewedAt ? ` · ${formatTimestamp(req.reviewedAt)}` : ''}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 ${
                      req.status === 'APPROVED'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {req.status === 'APPROVED'
                      ? tx(language, 'Approved', 'অনুমোদিত')
                      : tx(language, 'Rejected', 'বাতিল')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[#050505]">
              {tx(language, 'Notifications', 'নোটিফিকেশন')}
            </h2>
            <p className="text-xs text-[#65676B]">
              {unreadCount > 0
                ? tx(
                    language,
                    `${unreadCount} unread updates · Tap any item to open`,
                    `${fmtDigits(unreadCount, 'bn')}টি অপঠিত বার্তা · খুলতে যেকোনোটিতে ট্যাপ করুন`
                  )
                : tx(
                    language,
                    'Tap any notification to open the related section',
                    'সংশ্লিষ্ট পাতায় যেতে যেকোনো নোটিফিকেশনে ট্যাপ করুন'
                  )}
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void markAllNotificationsRead(unreadNotifications.map((n) => n.id))}
              className="min-h-[38px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
            >
              <CheckCheck className="w-4 h-4" />
              {tx(language, 'Mark All as Read', 'সব পঠিত চিহ্নিত করুন')}
            </button>
          )}
        </div>

        {relevant.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-[#F0F2F5] text-[#65676B] flex items-center justify-center mx-auto">
              <Bell className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-[#050505]">
              {tx(language, 'No notifications yet', 'এখনো কোনো নোটিফিকেশন নেই')}
            </p>
            <p className="text-xs text-[#65676B]">
              {tx(
                language,
                'School notices, admission applications, fee payments, exam routines, results, and attendance alerts appear here.',
                'বিদ্যালয়ের নোটিশ, ভর্তি আবেদন, ফি পরিশোধ, পরীক্ষার রুটিন, ফলাফল ও হাজিরা বার্তা এখানে প্রদর্শিত হবে।'
              )}
            </p>
          </div>
        ) : (
          <div>
            {(() => {
              const renderNotificationRow = (n: NotificationRecord) => {
                const isSeen = isNotificationSeenByUser(n, authUser?.uid);
                const { icon, bg } = getIcon(n.type || n.category);
                const linkedAdm =
                  n.category === 'admission' && n.relatedEntityId
                    ? admissions.find((a) => a.id === n.relatedEntityId)
                    : undefined;
                const linkedSch =
                  n.category === 'exam_schedule' && n.relatedEntityId
                    ? examSchedules.find((s) => s.id === n.relatedEntityId)
                    : undefined;
                const linkedRoutine =
                  n.category === 'exam_routine' && n.relatedEntityId
                    ? examRoutineSheets.find((s) => s.id === n.relatedEntityId)
                    : undefined;
                const isScheduleAdminAlert =
                  n.category === 'exam_schedule' &&
                  (n.targetUid === 'admin_only' || linkedSch?.status === 'pending_admin');
                const isScheduleHtAlert =
                  n.category === 'exam_schedule' &&
                  (n.targetUid === 'headteacher' || linkedSch?.status === 'pending_headteacher');
                const isRoutineHtAlert =
                  n.category === 'exam_routine' &&
                  linkedRoutine?.status === 'pending_headteacher' &&
                  effectiveRole === 'headteacher';
                const isMismatchAlert =
                  n.title.toLowerCase().includes('mismatch') ||
                  n.title.includes('অমিল') ||
                  (linkedAdm ? hasUnresolvedAdmissionMismatches(linkedAdm) : false);
                const matchPairKey = extractMatchPairKeyFromRef(n.referenceId || n.relatedEntityId);
                const isAccountMatchAlert = Boolean(matchPairKey);
                const isLatePersonAlarm = n.alarmType === 'consecutive_late_person';
                const isLateMgmtAlarm = n.alarmType === 'consecutive_late_management';
                const isLateAlarm = isLatePersonAlarm || isLateMgmtAlarm;
                const lateCallHref = isLateMgmtAlarm ? sanitizeTelHref(n.lateTargetPhone) : null;
                const isActionableHint =
                  (canReviewActions &&
                    !isAccountMatchAlert &&
                    (n.category === 'admission' || n.category === 'leave' || n.category === 'account')) ||
                  (isScheduleHtAlert && effectiveRole === 'headteacher') ||
                  (isScheduleAdminAlert && effectiveRole === 'admin') ||
                  isRoutineHtAlert;
                return (
                  <div
                    key={n.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleSelectNotification(n)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void handleSelectNotification(n);
                      }
                    }}
                    className={`w-full px-4 py-3.5 flex items-start gap-3 text-left transition-colors cursor-pointer ${
                      isMismatchAlert
                        ? isSeen
                          ? 'bg-rose-50/35 hover:bg-rose-50/75 border-l-4 border-l-rose-400'
                          : 'bg-rose-50 hover:bg-rose-100/80 border-l-4 border-l-rose-600'
                        : isLateAlarm || isAccountMatchAlert
                          ? isSeen
                            ? 'bg-amber-50/40 hover:bg-amber-50/80 border-l-4 border-l-amber-400'
                            : 'bg-amber-50 hover:bg-amber-100/70 border-l-4 border-l-amber-600'
                          : isSeen
                            ? 'bg-white hover:bg-[#F7F8FA]'
                            : 'bg-[#E7F3FF]/70 hover:bg-[#E7F3FF]'
                    }`}
                  >
                    <div
                      className={`w-11 h-11 rounded-full ${
                        isMismatchAlert
                          ? 'bg-rose-100 text-rose-600'
                          : isLateAlarm || isAccountMatchAlert
                            ? 'bg-amber-100 text-amber-700'
                            : bg
                      } flex items-center justify-center shrink-0 ${isSeen ? 'opacity-85' : ''}`}
                    >
                      {isMismatchAlert ? (
                        <AlertTriangle className="w-5 h-5 text-rose-600" />
                      ) : isLateAlarm || isAccountMatchAlert ? (
                        <ShieldAlert className="w-5 h-5 text-amber-700" />
                      ) : (
                        icon
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p
                          className={`text-sm leading-snug ${
                            isSeen ? 'font-semibold' : 'font-extrabold'
                          } ${
                            isMismatchAlert
                              ? 'text-rose-800'
                              : isLateAlarm || isAccountMatchAlert
                                ? 'text-amber-950'
                                : isSeen
                                  ? 'text-slate-700'
                                  : 'text-[#050505]'
                          }`}
                        >
                          {n.title}
                        </p>
                        {isAccountMatchAlert && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-600 text-white">
                            {tx(language, 'Possible Match Detected', 'সম্ভাব্য মিল পাওয়া গেছে')}
                          </span>
                        )}
                        {isMismatchAlert && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white">
                            {tx(language, 'Fix Errors First', 'আগে ত্রুটি সমাধান করুন')}
                          </span>
                        )}
                        {isLateAlarm && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-600 text-white">
                            {tx(language, '3-Day Late Alarm', '৩ দিন বিলম্ব সতর্কতা')}
                          </span>
                        )}
                        {isLatePersonAlarm && !n.lateReasonReply && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                            {tx(language, 'Reply Required', 'কারণ জানানো আবশ্যক')}
                          </span>
                        )}
                        {isLateAlarm && n.lateReasonReply && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            {tx(language, 'Reason Submitted', 'কারণ জমা হয়েছে')}
                          </span>
                        )}
                        {isScheduleAdminAlert && linkedSch?.status === 'pending_admin' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white">
                            {tx(language, 'Admin Approval Required', 'অ্যাডমিন অনুমোদন আবশ্যক')}
                          </span>
                        )}
                        {isScheduleHtAlert && linkedSch?.status === 'pending_headteacher' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-violet-600 text-white">
                            {tx(language, 'Headteacher Publish', 'প্রধান শিক্ষক অনুমোদন')}
                          </span>
                        )}
                      </div>

                      {isLateAlarm && (n.senderName || n.senderNameBn) && (
                        <p className="text-[11px] font-bold text-[#0B3B8C] mt-0.5">
                          {tx(language, 'From:', 'প্রেরক:')}{' '}
                          {language === 'bn' ? n.senderNameBn || n.senderName : n.senderName}
                        </p>
                      )}

                      <p
                        className={`text-xs mt-0.5 leading-relaxed ${
                          isSeen ? 'text-slate-600' : 'text-[#050505]/90 font-medium'
                        }`}
                      >
                        {formatDatesInTextDMY(n.message, language)}
                      </p>

                      <div className="flex items-center justify-between gap-2 flex-wrap mt-1.5">
                        <p
                          className={`text-[11px] font-semibold ${
                            isSeen ? 'text-slate-500' : 'text-[#1877F2]'
                          }`}
                        >
                          {formatTimestamp(n.createdAt, language)}
                        </p>
                        <div className="flex items-center gap-1.5">
                          {isAccountMatchAlert && matchPairKey && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isNotificationSeenByUser(n, authUser?.uid)) {
                                  void markNotificationRead(n.id);
                                }
                                openAccountMatchReview(matchPairKey);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shadow-2xs transition-colors"
                            >
                              <ShieldAlert className="w-3 h-3" />
                              {tx(language, 'Review Match', 'মিল পর্যালোচনা')}
                            </button>
                          )}
                          {isActionableHint && !isLateAlarm && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openNotificationDetailsModal(n);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-[11px] font-bold transition-colors"
                            >
                              {tx(language, 'Quick Review', 'দ্রুত পর্যালোচনা')}
                            </button>
                          )}
                          {lateCallHref && (
                            <a
                              href={lateCallHref}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-2xs transition-colors"
                            >
                              <Phone className="w-3 h-3" />
                              {tx(language, 'Call Now', 'সরাসরি কল করুন')}
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                    {!isSeen ? (
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 mt-2 ${
                          isMismatchAlert
                            ? 'bg-rose-600'
                            : isLateAlarm || isAccountMatchAlert
                              ? 'bg-amber-600'
                              : 'bg-[#1877F2]'
                        }`}
                        aria-label={tx(language, 'Unread notification', 'অপঠিত নোটিফিকেশন')}
                      />
                    ) : (
                      <span
                        className="text-[10px] font-semibold text-slate-400 shrink-0 mt-1"
                        aria-label={tx(language, 'Seen notification', 'দেখা হয়েছে')}
                      >
                        {tx(language, 'Seen', 'পঠিত')}
                      </span>
                    )}
                  </div>
                );
              };

              return (
                <>
                  {unreadNotifications.length > 0 && (
                    <div>
                      <div className="px-4 py-2 bg-[#F0F7FF] border-b border-[#D8E7FF] flex items-center justify-between">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-[#1877F2]">
                          {tx(language, 'New / Unread', 'নতুন / অপঠিত')}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-[#1877F2] text-white">
                          {unreadNotifications.length}
                        </span>
                      </div>
                      <div className="divide-y divide-[#E4E6EB]">
                        {unreadNotifications.map(renderNotificationRow)}
                      </div>
                    </div>
                  )}

                  {seenNotifications.length > 0 && (
                    <div>
                      <div
                        className={`px-4 py-2 bg-[#F7F8FA] border-b border-[#E4E6EB] flex items-center justify-between ${
                          unreadNotifications.length > 0 ? 'border-t-2 border-t-[#E4E6EB]' : ''
                        }`}
                      >
                        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                          {tx(language, 'Earlier / Seen', 'পূর্ববর্তী / পঠিত')}
                        </span>
                        <span className="text-[11px] font-bold text-slate-400">
                          {seenNotifications.length}
                        </span>
                      </div>
                      <div className="divide-y divide-[#E4E6EB]">
                        {seenNotifications.map(renderNotificationRow)}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* Interactive Full Details View Modal */}
      {selectedNotif && linkedDetails && (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/65 p-3 sm:p-4 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl max-h-[100dvh] sm:max-h-[92dvh] flex flex-col rounded-2xl bg-white shadow-2xl border border-[#E4E6EB] my-auto">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-[#E4E6EB] flex items-start justify-between gap-3 bg-[#FAFBFD]">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-full ${getIcon(selectedNotif.category).bg} flex items-center justify-center shrink-0`}
                >
                  {getIcon(selectedNotif.category).icon}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-[#050505] leading-snug">
                    {selectedNotif.title}
                  </h3>
                  <p className="text-xs font-semibold text-[#1877F2] mt-0.5">
                    {formatTimestamp(selectedNotif.createdAt, language)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmReject(false);
                  setEditingAdmission(false);
                  setSelectedNotif(null);
                }}
                className="w-8 h-8 rounded-full hover:bg-[#E4E6EB] text-[#65676B] flex items-center justify-center shrink-0"
                aria-label={tx(language, 'Close', 'বন্ধ করুন')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 min-h-0 p-5 pb-[120px] overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain space-y-4 text-xs text-[#050505]">
              {/* Linked Admission Details with Red-Marked Mismatch Highlighting & Inline Fix */}
              {linkedDetails.kind === 'admission' &&
                (() => {
                  const adm = linkedDetails.record;
                  const unresolvedMismatches = getUnresolvedMismatches(adm);
                  const hasErrors = hasUnresolvedAdmissionMismatches(adm);
                  const findMismatch = (keys: string[]) =>
                    unresolvedMismatches.find((m) => keys.includes(m.field));

                  const nameErr = findMismatch(['applicantName', 'applicantNameBn']);
                  const fatherErr = findMismatch(['fatherName', 'fatherNameBn']);
                  const motherErr = findMismatch(['motherName', 'motherNameBn']);
                  const dobErr = findMismatch(['dateOfBirth']);
                  const phoneErr = findMismatch(['phoneNumber', 'normalizedPhone']);

                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-[#1877F2] uppercase tracking-wide">
                          {tx(language, 'Admission Application Details', 'ভর্তি আবেদনের বিস্তারিত')}
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {hasErrors && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-600 text-white">
                              <AlertTriangle className="w-3 h-3" />
                              {tx(
                                language,
                                `${unresolvedMismatches.length || 1} Mismatch`,
                                `${fmtDigits(unresolvedMismatches.length || 1, 'bn')}টি অমিল`
                              )}
                            </span>
                          )}
                          {!hasErrors && adm.verificationStatus === 'verified' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <ShieldCheck className="w-3 h-3" />
                              {adm.verificationResolvedAt
                                ? tx(language, 'Resolved', 'সমাধানকৃত')
                                : tx(language, 'Verified', 'যাচাইকৃত')}
                            </span>
                          )}
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              adm.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {localizeStatus(adm.status, language)}
                          </span>
                        </div>
                      </div>

                      {/* Prominent Red Banner: Fix / Resolve these errors first */}
                      {hasErrors && (
                        <div className="rounded-xl border-2 border-rose-500 bg-rose-50 p-3.5 space-y-2.5">
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div className="flex items-start gap-2">
                              <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                              <div>
                                <p className="text-xs font-extrabold text-rose-800">
                                  {tx(
                                    language,
                                    'Fix / Resolve these errors first',
                                    'আগে এই লাল চিহ্নিত ত্রুটিগুলো সমাধান করুন'
                                  )}
                                </p>
                                <p className="text-[11px] text-rose-700 mt-0.5">
                                  {tx(
                                    language,
                                    'Mismatched fields are highlighted in red below. Fix & resolve them, or enter a mandatory Override Reason if approving as-is.',
                                    'অমিল থাকা ঘরগুলো নিচে লাল রঙে চিহ্নিত করা হয়েছে। এগুলো সংশোধন ও সমাধান করুন, অথবা সমাধান ছাড়া অনুমোদনের জন্য বাধ্যতামূলক কারণ লিখুন।'
                                  )}
                                </p>
                              </div>
                            </div>
                            {canReviewActions && adm.status === 'pending' && !editingAdmission && (
                              <button
                                type="button"
                                onClick={() => startEditingAdmission(adm)}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                {tx(language, 'Fix & Resolve Errors', 'ত্রুটি সংশোধন ও সমাধান করুন')}
                              </button>
                            )}
                          </div>

                          {unresolvedMismatches.length > 0 && (
                            <ul className="space-y-1.5">
                              {unresolvedMismatches.map((m, idx) => (
                                <li
                                  key={`${m.field}-${idx}`}
                                  className="rounded-lg bg-white border border-rose-300 px-3 py-2 text-[11px] text-rose-950"
                                >
                                  <span className="font-extrabold text-rose-700">
                                    {language === 'bn' ? m.labelBn : m.labelEn}:
                                  </span>{' '}
                                  <span>{language === 'bn' ? m.issueBn : m.issueEn}</span>
                                  {m.documentValue && (
                                    <span className="block text-[10px] text-rose-700 mt-0.5">
                                      {tx(language, 'Typed:', 'টাইপকৃত:')} "{m.typedValue || '—'}" →{' '}
                                      {tx(language, 'Document:', 'নথি অনুযায়ী:')} "{m.documentValue}" (
                                      {m.documentSource})
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {/* Inline Fix & Resolve Editor OR Highlighted Details Grid */}
                      {editingAdmission && canReviewActions && adm.status === 'pending' ? (
                        <form
                          onSubmit={handleSaveAdmissionFixes}
                          className="rounded-xl border-2 border-[#1877F2]/40 bg-[#FAFBFD] p-3.5 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-extrabold text-[#1877F2]">
                              {tx(
                                language,
                                'Edit & Resolve Mismatched Fields',
                                'অমিল থাকা তথ্য সংশোধন ও সমাধান করুন'
                              )}
                            </p>
                            <button
                              type="button"
                              onClick={() => setEditingAdmission(false)}
                              className="text-[11px] font-bold text-[#65676B] hover:text-[#050505]"
                            >
                              {tx(language, 'Cancel', 'ফিরে যান')}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="sm:col-span-2">
                              <label
                                className={`block text-[11px] font-bold mb-1 ${
                                  findMismatch(['applicantNameBn']) ? 'text-rose-700' : 'text-[#65676B]'
                                }`}
                              >
                                {tx(language, 'Applicant Name (Bangla)', 'আবেদনকারীর নাম (বাংলায়)')}
                              </label>
                              <input
                                type="text"
                                value={admEditForm.applicantNameBn}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, applicantNameBn: e.target.value }))
                                }
                                className={`w-full h-9 px-3 rounded-lg text-xs ${
                                  findMismatch(['applicantNameBn'])
                                    ? 'border-2 border-rose-500 bg-rose-50 font-semibold text-rose-950'
                                    : 'bg-white border border-[#E4E6EB]'
                                }`}
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label
                                className={`block text-[11px] font-bold mb-1 ${
                                  findMismatch(['applicantName']) ? 'text-rose-700' : 'text-[#65676B]'
                                }`}
                              >
                                {tx(language, 'Applicant Name (English) *', 'আবেদনকারীর নাম (ইংরেজিতে) *')}
                              </label>
                              <input
                                type="text"
                                required
                                value={admEditForm.applicantName}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, applicantName: e.target.value }))
                                }
                                className={`w-full h-9 px-3 rounded-lg text-xs ${
                                  findMismatch(['applicantName'])
                                    ? 'border-2 border-rose-500 bg-rose-50 font-semibold text-rose-950'
                                    : 'bg-white border border-[#E4E6EB]'
                                }`}
                              />
                            </div>
                            <div>
                              <label
                                className={`block text-[11px] font-bold mb-1 ${
                                  findMismatch(['fatherNameBn']) ? 'text-rose-700' : 'text-[#65676B]'
                                }`}
                              >
                                {tx(language, "Father's Name (Bangla)", 'পিতার নাম (বাংলায়)')}
                              </label>
                              <input
                                type="text"
                                value={admEditForm.fatherNameBn}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, fatherNameBn: e.target.value }))
                                }
                                className={`w-full h-9 px-3 rounded-lg text-xs ${
                                  findMismatch(['fatherNameBn'])
                                    ? 'border-2 border-rose-500 bg-rose-50 font-semibold text-rose-950'
                                    : 'bg-white border border-[#E4E6EB]'
                                }`}
                              />
                            </div>
                            <div>
                              <label
                                className={`block text-[11px] font-bold mb-1 ${
                                  findMismatch(['fatherName']) ? 'text-rose-700' : 'text-[#65676B]'
                                }`}
                              >
                                {tx(language, "Father's Name (English)", 'পিতার নাম (ইংরেজিতে)')}
                              </label>
                              <input
                                type="text"
                                value={admEditForm.fatherName}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, fatherName: e.target.value }))
                                }
                                className={`w-full h-9 px-3 rounded-lg text-xs ${
                                  findMismatch(['fatherName'])
                                    ? 'border-2 border-rose-500 bg-rose-50 font-semibold text-rose-950'
                                    : 'bg-white border border-[#E4E6EB]'
                                }`}
                              />
                            </div>
                            <div>
                              <label
                                className={`block text-[11px] font-bold mb-1 ${
                                  findMismatch(['motherNameBn']) ? 'text-rose-700' : 'text-[#65676B]'
                                }`}
                              >
                                {tx(language, "Mother's Name (Bangla)", 'মাতার নাম (বাংলায়)')}
                              </label>
                              <input
                                type="text"
                                value={admEditForm.motherNameBn}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, motherNameBn: e.target.value }))
                                }
                                className={`w-full h-9 px-3 rounded-lg text-xs ${
                                  findMismatch(['motherNameBn'])
                                    ? 'border-2 border-rose-500 bg-rose-50 font-semibold text-rose-950'
                                    : 'bg-white border border-[#E4E6EB]'
                                }`}
                              />
                            </div>
                            <div>
                              <label
                                className={`block text-[11px] font-bold mb-1 ${
                                  findMismatch(['motherName']) ? 'text-rose-700' : 'text-[#65676B]'
                                }`}
                              >
                                {tx(language, "Mother's Name (English)", 'মাতার নাম (ইংরেজিতে)')}
                              </label>
                              <input
                                type="text"
                                value={admEditForm.motherName}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, motherName: e.target.value }))
                                }
                                className={`w-full h-9 px-3 rounded-lg text-xs ${
                                  findMismatch(['motherName'])
                                    ? 'border-2 border-rose-500 bg-rose-50 font-semibold text-rose-950'
                                    : 'bg-white border border-[#E4E6EB]'
                                }`}
                              />
                            </div>
                            <div>
                              <label
                                className={`block text-[11px] font-bold mb-1 ${
                                  findMismatch(['dateOfBirth']) ? 'text-rose-700' : 'text-[#65676B]'
                                }`}
                              >
                                {tx(language, 'Date of Birth', 'জন্ম তারিখ')}
                              </label>
                              <input
                                type="date"
                                value={admEditForm.dateOfBirth}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, dateOfBirth: e.target.value }))
                                }
                                className={`w-full h-9 px-3 rounded-lg text-xs font-mono-num ${
                                  findMismatch(['dateOfBirth'])
                                    ? 'border-2 border-rose-500 bg-rose-50 font-semibold text-rose-950'
                                    : 'bg-white border border-[#E4E6EB]'
                                }`}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                                {tx(language, 'Applied Class', 'ভর্তির শ্রেণি')}
                              </label>
                              <select
                                value={admEditForm.appliedClass}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, appliedClass: e.target.value }))
                                }
                                className="w-full h-9 px-3 rounded-lg bg-white border border-[#E4E6EB] text-xs font-semibold"
                              >
                                {CLASS_LIST.map((c) => (
                                  <option key={c} value={c}>
                                    {localizeClassName(c, language)}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                                {tx(language, 'Education Year / Session', 'শিক্ষাবর্ষ / সেশন')}
                              </label>
                              <select
                                value={admEditForm.admissionYear}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, admissionYear: e.target.value }))
                                }
                                className="w-full h-9 px-3 rounded-lg bg-white border border-[#E4E6EB] text-xs font-semibold font-mono-num"
                              >
                                {getEducationYearOptions(settings.academicSession, settings.feeStructure, [
                                  admEditForm.admissionYear,
                                ]).map((yr) => (
                                  <option key={yr} value={yr}>
                                    {fmtDigits(yr, language)}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                                {tx(language, 'Guardian Name', 'অভিভাবকের নাম')}
                              </label>
                              <input
                                type="text"
                                value={admEditForm.guardianName}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, guardianName: e.target.value }))
                                }
                                className="w-full h-9 px-3 rounded-lg bg-white border border-[#E4E6EB] text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                                {tx(language, 'Present Address', 'বর্তমান ঠিকানা')}
                              </label>
                              <input
                                type="text"
                                value={admEditForm.address}
                                onChange={(e) =>
                                  setAdmEditForm((p) => ({ ...p, address: e.target.value }))
                                }
                                className="w-full h-9 px-3 rounded-lg bg-white border border-[#E4E6EB] text-xs"
                              />
                            </div>
                          </div>

                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="submit"
                              disabled={actionBusy}
                              className="min-h-[36px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              <Save className="w-3.5 h-3.5" />
                              {actionBusy
                                ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                                : tx(language, 'Save & Mark Resolved', 'সংশোধন ও সমাধান সংরক্ষণ করুন')}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-[#F7F8FA] p-3.5 border border-[#E4E6EB]">
                          <div
                            className={
                              nameErr
                                ? 'rounded-lg border-2 border-rose-500 bg-rose-50 p-2 text-rose-950'
                                : ''
                            }
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`block ${nameErr ? 'text-rose-700 font-bold' : 'text-[#65676B]'}`}
                              >
                                {tx(language, 'Applicant Name', 'আবেদনকারীর নাম')}
                              </span>
                              {nameErr && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold">
                                  {tx(language, 'ERROR', 'অমিল')}
                                </span>
                              )}
                            </div>
                            <span className="font-bold text-sm">
                              {language === 'bn'
                                ? adm.applicantNameBn || adm.applicantName
                                : adm.applicantName}
                            </span>
                            {adm.applicantNameBn && adm.applicantName && (
                              <span className="block text-[11px] text-[#65676B]">
                                {language === 'bn' ? adm.applicantName : adm.applicantNameBn}
                              </span>
                            )}
                            {nameErr && (
                              <span className="block text-[10px] font-bold text-rose-700 mt-1">
                                {language === 'bn' ? nameErr.issueBn : nameErr.issueEn}
                              </span>
                            )}
                          </div>

                          <div>
                            <span className="text-[#65676B] block">
                              {tx(language, 'Applied Class & Education Year', 'ভর্তির শ্রেণি ও শিক্ষাবর্ষ')}
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                              <span className="font-bold text-sm">
                                {localizeClassName(adm.appliedClass, language)}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[11px] font-bold font-mono-num">
                                {tx(language, 'Session', 'শিক্ষাবর্ষ')}:{' '}
                                {fmtDigits(
                                  extractEducationYear(adm.admissionYear || settings.academicSession),
                                  language
                                )}
                              </span>
                            </div>
                          </div>

                          {(adm.fatherName || adm.fatherNameBn || fatherErr) && (
                            <div
                              className={
                                fatherErr
                                  ? 'rounded-lg border-2 border-rose-500 bg-rose-50 p-2 text-rose-950'
                                  : ''
                              }
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span
                                  className={`block ${fatherErr ? 'text-rose-700 font-bold' : 'text-[#65676B]'}`}
                                >
                                  {tx(language, "Father's Name", 'পিতার নাম')}
                                </span>
                                {fatherErr && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold">
                                    {tx(language, 'ERROR', 'অমিল')}
                                  </span>
                                )}
                              </div>
                              <span className="font-semibold">
                                {language === 'bn'
                                  ? adm.fatherNameBn || adm.fatherName || '—'
                                  : adm.fatherName || adm.fatherNameBn || '—'}
                              </span>
                              {fatherErr && (
                                <span className="block text-[10px] font-bold text-rose-700 mt-1">
                                  {language === 'bn' ? fatherErr.issueBn : fatherErr.issueEn}
                                </span>
                              )}
                            </div>
                          )}

                          {(adm.motherName || adm.motherNameBn || motherErr) && (
                            <div
                              className={
                                motherErr
                                  ? 'rounded-lg border-2 border-rose-500 bg-rose-50 p-2 text-rose-950'
                                  : ''
                              }
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span
                                  className={`block ${motherErr ? 'text-rose-700 font-bold' : 'text-[#65676B]'}`}
                                >
                                  {tx(language, "Mother's Name", 'মাতার নাম')}
                                </span>
                                {motherErr && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold">
                                    {tx(language, 'ERROR', 'অমিল')}
                                  </span>
                                )}
                              </div>
                              <span className="font-semibold">
                                {language === 'bn'
                                  ? adm.motherNameBn || adm.motherName || '—'
                                  : adm.motherName || adm.motherNameBn || '—'}
                              </span>
                              {motherErr && (
                                <span className="block text-[10px] font-bold text-rose-700 mt-1">
                                  {language === 'bn' ? motherErr.issueBn : motherErr.issueEn}
                                </span>
                              )}
                            </div>
                          )}

                          <div
                            className={
                              phoneErr
                                ? 'rounded-lg border-2 border-rose-500 bg-rose-50 p-2 text-rose-950'
                                : ''
                            }
                          >
                            <span
                              className={`block ${phoneErr ? 'text-rose-700 font-bold' : 'text-[#65676B]'}`}
                            >
                              {tx(language, 'Guardian & Mobile', 'অভিভাবক ও মোবাইল')}
                            </span>
                            <span className="font-semibold block">{adm.guardianName}</span>
                            <span className="font-mono-num text-[#65676B]">
                              {adm.normalizedPhone}
                            </span>
                            {phoneErr && (
                              <span className="block text-[10px] font-bold text-rose-700 mt-1">
                                {language === 'bn' ? phoneErr.issueBn : phoneErr.issueEn}
                              </span>
                            )}
                          </div>

                          <div
                            className={
                              dobErr
                                ? 'rounded-lg border-2 border-rose-500 bg-rose-50 p-2 text-rose-950'
                                : ''
                            }
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`block ${dobErr ? 'text-rose-700 font-bold' : 'text-[#65676B]'}`}
                              >
                                {tx(language, 'Date of Birth / Gender', 'জন্ম তারিখ / লিঙ্গ')}
                              </span>
                              {dobErr && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold">
                                  {tx(language, 'ERROR', 'অমিল')}
                                </span>
                              )}
                            </div>
                            <span className="font-semibold">
                              {formatDateDMY(adm.dateOfBirth, language)} {adm.gender ? `· ${adm.gender}` : ''}
                            </span>
                            {dobErr && (
                              <span className="block text-[10px] font-bold text-rose-700 mt-1">
                                {language === 'bn' ? dobErr.issueBn : dobErr.issueEn}
                              </span>
                            )}
                          </div>

                          {adm.previousSchool && (
                            <div className="sm:col-span-2">
                              <span className="text-[#65676B] block">
                                {tx(language, 'Previous School', 'পূর্ববর্তী বিদ্যালয়')}
                              </span>
                              <span className="font-semibold">{adm.previousSchool}</span>
                            </div>
                          )}

                          {(adm.presentAddress || adm.address) && (
                            <div className="sm:col-span-2">
                              <span className="text-[#65676B] block">
                                {tx(language, 'Present Address', 'বর্তমান ঠিকানা')}
                              </span>
                              <span className="font-semibold">
                                {adm.presentAddress
                                  ? formatStructuredAddress(adm.presentAddress)
                                  : adm.address}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Recorded Override Reason (if approved with override) */}
                      {adm.status === 'approved' && adm.approvalOverrideReason && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
                          <p className="text-[11px] font-extrabold text-amber-900">
                            {tx(language, 'Recorded Override Reason:', 'অনুমোদনের বিশেষ কারণ:')}
                          </p>
                          <p className="text-xs mt-0.5">{adm.approvalOverrideReason}</p>
                          {adm.approvalOverrideBy && (
                            <p className="text-[10px] text-amber-800/80 mt-1">
                              {tx(language, 'Authorized by:', 'অনুমোদনকারী:')} {adm.approvalOverrideBy}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Uploaded Documents */}
                      {(adm.identityDoc || adm.fatherNidDoc || adm.motherNidDoc) && (
                        <div className="space-y-1.5">
                          <p className="font-bold text-[#65676B]">
                            {tx(language, 'Attached Documents', 'সংযুক্ত কাগজপত্র')}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {adm.identityDoc && (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc(adm.identityDoc!)}
                                className="px-3 py-1.5 rounded-lg bg-[#E7F3FF] text-[#1877F2] font-bold inline-flex items-center gap-1.5 hover:bg-[#D8EAFF]"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                {tx(language, 'Student ID / Birth Cert', 'শিক্ষার্থীর জন্ম সনদ/NID')}
                              </button>
                            )}
                            {adm.fatherNidDoc && (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc(adm.fatherNidDoc!)}
                                className="px-3 py-1.5 rounded-lg bg-[#E7F3FF] text-[#1877F2] font-bold inline-flex items-center gap-1.5 hover:bg-[#D8EAFF]"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                {tx(language, "Father's NID", 'পিতার এনআইডি')}
                              </button>
                            )}
                            {adm.motherNidDoc && (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc(adm.motherNidDoc!)}
                                className="px-3 py-1.5 rounded-lg bg-[#E7F3FF] text-[#1877F2] font-bold inline-flex items-center gap-1.5 hover:bg-[#D8EAFF]"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                {tx(language, "Mother's NID", 'মাতার এনআইডি')}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* Linked Leave Request Details */}
              {linkedDetails.kind === 'leave' &&
                (() => {
                  const lv = linkedDetails.record;
                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-amber-700 uppercase tracking-wide">
                          {tx(language, 'Leave Request Details', 'ছুটির আবেদনের বিস্তারিত')}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            lv.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {localizeStatus(lv.status, language)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-[#F7F8FA] p-3.5 border border-[#E4E6EB]">
                        <div>
                          <span className="text-[#65676B] block">
                            {tx(language, 'Applicant', 'আবেদনকারী')}
                          </span>
                          <span className="font-bold text-sm">{lv.applicantName}</span>
                          <span className="block text-[11px] text-[#65676B]">
                            {localizeRole(lv.applicantRole, language)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#65676B] block">
                            {tx(language, 'Duration', 'সময়কাল')}
                          </span>
                          <span className="font-bold font-mono-num">
                            {fmtDigits(lv.days, language)} {tx(language, 'days', 'দিন')} ·{' '}
                            {fmtDigits(lv.hours, language)} {tx(language, 'hrs', 'ঘণ্টা')}
                          </span>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-[#65676B] block">
                            {tx(language, 'Dates', 'তারিখ')}
                          </span>
                          <span className="font-bold font-mono-num">
                            {formatDateDMY(lv.startDate, language)} — {formatDateDMY(lv.endDate, language)}
                          </span>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-[#65676B] block">
                            {tx(language, 'Reason', 'কারণ')}
                          </span>
                          <p className="font-semibold text-[#050505] leading-relaxed mt-0.5">
                            {lv.reason}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}

              {/* Linked Pending/Registered Account Details */}
              {linkedDetails.kind === 'user' &&
                (() => {
                  const u = linkedDetails.record;
                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-indigo-700 uppercase tracking-wide">
                          {tx(
                            language,
                            'Account Registration Details',
                            'অ্যাকাউন্ট নিবন্ধনের বিস্তারিত'
                          )}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            u.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {localizeStatus(u.status, language)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-[#F7F8FA] p-3.5 border border-[#E4E6EB]">
                        <div>
                          <span className="text-[#65676B] block">
                            {tx(language, 'Full Name', 'পূর্ণ নাম')}
                          </span>
                          <span className="font-bold text-sm">
                            {language === 'bn' ? u.fullNameBn || u.fullName : u.fullName}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#65676B] block">
                            {tx(language, 'Requested Role', 'পদবি')}
                          </span>
                          <span className="font-bold">{localizeRole(u.role, language)}</span>
                        </div>
                        <div>
                          <span className="text-[#65676B] block">
                            {tx(language, 'Mobile Number', 'মোবাইল নম্বর')}
                          </span>
                          <span className="font-bold font-mono-num">
                            {u.normalizedPhone || u.phoneNumber || '—'}
                          </span>
                        </div>
                        {u.role === 'student' && (
                          <div>
                            <span className="text-[#65676B] block">
                              {tx(language, 'Class & Roll', 'শ্রেণি ও রোল')}
                            </span>
                            <span className="font-bold">
                              {u.studentClass ? localizeClassName(u.studentClass, language) : '—'}
                              {u.studentRoll
                                ? ` · ${tx(language, 'Roll', 'রোল')} ${fmtDigits(u.studentRoll, language)}`
                                : ''}
                            </span>
                          </div>
                        )}
                        {u.guardianName && (
                          <div className="sm:col-span-2">
                            <span className="text-[#65676B] block">
                              {tx(language, 'Guardian Name', 'অভিভাবকের নাম')}
                            </span>
                            <span className="font-semibold">{u.guardianName}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

              {/* Linked Notice Details */}
              {linkedDetails.kind === 'notice' &&
                (() => {
                  const nt = linkedDetails.record;
                  return (
                    <div className="space-y-2.5 rounded-xl bg-[#F7F8FA] p-4 border border-[#E4E6EB]">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#E7F3FF] text-[#1877F2]">
                          {nt.category}
                        </span>
                        <span className="text-[11px] text-[#65676B] font-semibold">
                          {tx(language, 'Posted by:', 'প্রকাশক:')} {nt.authorName}
                        </span>
                      </div>
                      <h4 className="text-sm font-extrabold text-[#050505]">{nt.title}</h4>
                      <p className="text-xs text-[#050505]/90 whitespace-pre-line leading-relaxed">
                        {nt.body}
                      </p>
                    </div>
                  );
                })()}

              {/* Linked Attendance Details */}
              {linkedDetails.kind === 'attendance' &&
                (() => {
                  const att = linkedDetails.record;
                  return (
                    <div className="space-y-2.5 rounded-xl bg-[#F7F8FA] p-4 border border-[#E4E6EB]">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-bold text-sm">{att.targetName}</span>
                        <div className="flex items-center gap-1.5">
                          {att.isBypassPresent && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              {tx(language, 'Bypass Present', 'বিশেষ উপস্থিতি')}
                            </span>
                          )}
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {localizeStatus(att.status, language)}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-[#65676B] font-mono-num">
                        {tx(language, 'Date:', 'তারিখ:')} {formatDateDMY(att.date, language)}
                        {att.inTime
                          ? ` · ${tx(language, 'In:', 'আগমন:')} ${fmtDigits(att.inTime, language)}`
                          : ''}
                      </p>
                      {att.isBypassPresent && att.bypassReason && (
                        <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5">
                          <p className="text-[11px] font-bold text-amber-900">
                            {tx(language, 'Recorded Bypass Reason:', 'বিশেষ উপস্থিতির কারণ:')}
                          </p>
                          <p className="text-xs text-[#050505] mt-0.5">{att.bypassReason}</p>
                          {att.bypassMarkedByName && (
                            <p className="text-[10px] text-[#65676B] mt-1">
                              {tx(language, 'Authorized by:', 'অনুমোদনকারী:')}{' '}
                              {att.bypassMarkedByName}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* 3-Day Consecutive Late Alarm: Notice to Late Person (Inline Reason Submission) */}
              {liveSelectedNotif && liveSelectedNotif.alarmType === 'consecutive_late_person' && (
                <div className="space-y-3">
                  <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-600 text-white text-[11px] font-extrabold">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        {tx(language, '3-Day Consecutive Late Notice', 'টানা ৩ দিন বিলম্বে উপস্থিতির নোটিশ')}
                      </span>
                      {(liveSelectedNotif.senderName || liveSelectedNotif.senderNameBn) && (
                        <span className="text-[11px] font-extrabold text-[#0B3B8C] bg-white px-2.5 py-1 rounded-lg border border-[#BFD9FF]">
                          {tx(language, 'From:', 'প্রেরক:')}{' '}
                          {language === 'bn'
                            ? liveSelectedNotif.senderNameBn || liveSelectedNotif.senderName
                            : liveSelectedNotif.senderName}
                        </span>
                      )}
                    </div>

                    <p className="text-xs font-semibold text-amber-950 leading-relaxed whitespace-pre-line">
                      {formatDatesInTextDMY(liveSelectedNotif.message, language)}
                    </p>

                    {liveSelectedNotif.lateDates && liveSelectedNotif.lateDates.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-bold text-amber-900">
                          {tx(language, 'Recorded 3 Consecutive Late Days:', 'টানা ৩ দিনের বিলম্বিত হাজিরার সময়:')}
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {liveSelectedNotif.lateDates.map((stamp, idx) => (
                            <span
                              key={`${stamp}_${idx}`}
                              className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-950 font-mono-num text-[11px] font-bold"
                            >
                              {fmtDigits(formatDatesInTextDMY(stamp, language), language)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {liveSelectedNotif.lateReasonReply ? (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3.5 space-y-1.5">
                      <p className="text-xs font-extrabold text-emerald-800 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        {tx(language, 'Submitted Explanation', 'জমাকৃত কারণ')}
                      </p>
                      <p className="text-xs text-[#050505] whitespace-pre-line">
                        {liveSelectedNotif.lateReasonReply}
                      </p>
                      {liveSelectedNotif.lateReasonRepliedAt && (
                        <p className="text-[10px] text-[#65676B]">
                          {tx(language, 'Submitted on:', 'জমা দেওয়ার সময়:')}{' '}
                          {formatTimestamp(liveSelectedNotif.lateReasonRepliedAt, language)}
                        </p>
                      )}
                    </div>
                  ) : (
                    <form
                      onSubmit={handleSubmitLateReason}
                      className="rounded-xl border border-[#CED0D4] bg-[#F7F8FA] p-3.5 space-y-2.5"
                    >
                      <label className="block text-xs font-extrabold text-[#050505]">
                        {tx(
                          language,
                          'Explain Reason for 3-Day Repeated Lateness *',
                          'টানা ৩ দিন দেরি হওয়ার সুস্পষ্ট কারণ লিখুন *'
                        )}
                      </label>
                      <textarea
                        rows={3}
                        required
                        maxLength={500}
                        value={lateReasonDraft}
                        onChange={(e) => setLateReasonDraft(e.target.value)}
                        className="w-full p-3 rounded-xl bg-white border border-[#CED0D4] text-xs focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      />
                      <button
                        type="submit"
                        disabled={submittingLateReason}
                        className="w-full min-h-[40px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {submittingLateReason
                          ? tx(language, 'Submitting...', 'জমা হচ্ছে...')
                          : tx(language, 'Submit Late Reason to Headteacher', 'প্রধান শিক্ষকের নিকট কারণ জমা দিন')}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* 3-Day Consecutive Late Alarm: Management Alert & Direct Call Panel */}
              {liveSelectedNotif && liveSelectedNotif.alarmType === 'consecutive_late_management' && (
                <div className="space-y-3">
                  <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-extrabold">
                          <ShieldAlert className="w-3 h-3" />
                          {tx(language, '3-Day Consecutive Late Alert', '৩ দিন বিলম্বিত হাজিরার সতর্কতা')}
                        </span>
                        <h4 className="text-sm font-extrabold text-[#050505] mt-1.5">
                          {liveSelectedNotif.lateTargetName || liveSelectedNotif.title}
                        </h4>
                        <p className="text-[11px] font-semibold text-[#65676B]">
                          {liveSelectedNotif.lateTargetType === 'student'
                            ? `${tx(language, 'Student', 'শিক্ষার্থী')}${
                                liveSelectedNotif.lateTargetClass
                                  ? ` · ${tx(language, 'Class', 'শ্রেণি')} ${localizeClassName(
                                      liveSelectedNotif.lateTargetClass,
                                      language
                                    )}`
                                  : ''
                              }`
                            : tx(language, 'Teacher / Staff', 'শিক্ষক / কর্মচারী')}
                          {liveSelectedNotif.lateTargetPhone
                            ? ` · ${fmtDigits(liveSelectedNotif.lateTargetPhone, language)}`
                            : ''}
                        </p>
                      </div>

                      {sanitizeTelHref(liveSelectedNotif.lateTargetPhone) && (
                        <a
                          href={sanitizeTelHref(liveSelectedNotif.lateTargetPhone) || '#'}
                          className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                        >
                          <Phone className="w-4 h-4" />
                          {liveSelectedNotif.lateTargetType === 'student'
                            ? tx(language, 'Call Guardian', 'অভিভাবককে কল করুন')
                            : tx(language, 'Call Teacher / Staff', 'শিক্ষক / কর্মচারীকে কল করুন')}
                        </a>
                      )}
                    </div>

                    {liveSelectedNotif.lateDates && liveSelectedNotif.lateDates.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-bold text-amber-900">
                          {tx(language, '3 Consecutive Late Check-Ins:', 'টানা ৩ দিনের বিলম্বিত উপস্থিতি:')}
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {liveSelectedNotif.lateDates.map((stamp, idx) => (
                            <span
                              key={`${stamp}_${idx}`}
                              className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-950 font-mono-num text-[11px] font-bold"
                            >
                              {fmtDigits(formatDatesInTextDMY(stamp, language), language)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {(liveSelectedNotif.senderName || liveSelectedNotif.senderNameBn) && (
                      <p className="text-[11px] font-semibold text-[#0B3B8C]">
                        {tx(language, 'Formal Alarm Issued From:', 'আনুষ্ঠানিক সতর্কবার্তা প্রেরক:')}{' '}
                        {language === 'bn'
                          ? liveSelectedNotif.senderNameBn || liveSelectedNotif.senderName
                          : liveSelectedNotif.senderName}
                      </p>
                    )}
                  </div>

                  {liveSelectedNotif.lateReasonReply ? (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3.5 space-y-1">
                      <p className="text-xs font-extrabold text-emerald-800 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        {tx(language, 'Explanation Received:', 'প্রাপ্ত ব্যাখ্যা / কারণ:')}
                      </p>
                      <p className="text-xs text-[#050505] whitespace-pre-line">
                        {liveSelectedNotif.lateReasonReply}
                      </p>
                      {liveSelectedNotif.lateReasonRepliedAt && (
                        <p className="text-[10px] text-[#65676B]">
                          {liveSelectedNotif.lateReasonRepliedBy
                            ? `${liveSelectedNotif.lateReasonRepliedBy} · `
                            : ''}
                          {formatTimestamp(liveSelectedNotif.lateReasonRepliedAt, language)}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3 text-xs text-[#65676B]">
                      {tx(
                        language,
                        'Awaiting written explanation from the late student/teacher.',
                        'বিলম্বে আসা শিক্ষার্থী/শিক্ষকের লিখিত কারণের অপেক্ষায় রয়েছে।'
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Linked Examination Schedule Details (Stage 1 Headteacher Edit/Publish & Stage 2 Strict Admin Approval) */}
              {linkedDetails.kind === 'exam_schedule' &&
                (() => {
                  const sch = linkedDetails.record;
                  const officialExam = OFFICIAL_EXAMINATIONS.find((o) => o.key === sch.examKey);
                  const localizedExamTitle = officialExam
                    ? language === 'bn'
                      ? `${officialExam.nameBn} ${fmtDigits(sch.session, 'bn')}`
                      : `${officialExam.nameEn} ${sch.session}`
                    : sch.examName;
                  const canHtEditStage1 =
                    sch.status === 'pending_headteacher' && effectiveRole === 'headteacher';
                  const isStage2Admin = sch.status === 'pending_admin';
                  const displayDates = sch.pendingDates || sch.publishedDates;

                  return (
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-violet-700 uppercase tracking-wide">
                          {tx(language, 'Examination Schedule Details', 'পরীক্ষার সময়সূচির বিস্তারিত')}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            sch.status === 'published'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : sch.status === 'pending_admin'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {sch.status === 'published'
                            ? tx(language, 'Published on Home Page', 'হোম পেজে প্রকাশিত')
                            : sch.status === 'pending_admin'
                              ? tx(language, 'Pending Admin Approval', 'অ্যাডমিন অনুমোদন অপেক্ষমাণ')
                              : tx(language, 'Pending Headteacher Approval', 'প্রধান শিক্ষক অনুমোদন অপেক্ষমাণ')}
                        </span>
                      </div>

                      <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 space-y-1">
                        <h4 className="text-sm font-extrabold text-[#0B3B8C]">{localizedExamTitle}</h4>
                        <p className="text-[11px] text-[#65676B]">
                          {tx(language, 'Education Year:', 'শিক্ষাবর্ষ:')}{' '}
                          <span className="font-bold text-[#050505] font-mono-num">
                            {fmtDigits(sch.session, language)}
                          </span>
                          {sch.createdByName &&
                            ` · ${tx(language, 'Submitted by:', 'জমা দিয়েছেন:')} ${sch.createdByName}`}
                        </p>
                        {sch.changeRequestedByName && isStage2Admin && (
                          <p className="text-[11px] font-semibold text-rose-700">
                            {tx(language, 'Date change requested by:', 'তারিখ পরিবর্তনের অনুরোধকারী:')}{' '}
                            {sch.changeRequestedByName}
                          </p>
                        )}
                      </div>

                      {/* Stage 2: Side-by-Side Previous Dates vs. Requested New Dates */}
                      {isStage2Admin && sch.publishedDates && sch.pendingDates ? (
                        <div className="space-y-2.5">
                          <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-3 flex items-start gap-2">
                            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <p className="text-[11px] font-semibold text-rose-900 leading-relaxed">
                              {effectiveRole === 'admin'
                                ? tx(
                                    language,
                                    'Review the Previous Live Dates vs. Requested New Dates below. Clicking Approve will immediately update the live schedule on the Home Page.',
                                    'নিচে পূর্বের প্রকাশিত তারিখ বনাম প্রস্তাবিত নতুন তারিখ পর্যালোচনা করুন। অনুমোদন করলে হোম পেজের সময়সূচি সাথে সাথে হালনাগাদ হয়ে যাবে।'
                                  )
                                : tx(
                                    language,
                                    'Strict Admin Approval Required: Previously published dates remain live on the Home Page until the Admin approves these changes.',
                                    'অ্যাডমিনের অনুমোদন বাধ্যতামূলক: অ্যাডমিন অনুমোদন না করা পর্যন্ত পূর্বের প্রকাশিত তারিখগুলোই হোম পেজে থাকবে।'
                                  )}
                            </p>
                          </div>

                          <div className="rounded-xl border border-[#CED0D4] overflow-hidden">
                            <table className="w-full text-xs border-collapse">
                              <thead>
                                <tr className="bg-[#F0F2F5] text-left text-[11px] font-bold text-[#050505]">
                                  <th className="px-3 py-2">{tx(language, 'Schedule Field', 'তারিখের বিবরণ')}</th>
                                  <th className="px-3 py-2">{tx(language, 'Previous (Live)', 'পূর্বের তারিখ')}</th>
                                  <th className="px-3 py-2">{tx(language, 'Requested New', 'নতুন প্রস্তাবিত')}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E4E6EB]">
                                {EXAM_SCHEDULE_DATE_FIELDS.map((f) => {
                                  const prevVal = sch.publishedDates?.[f.key] || '—';
                                  const nextVal = sch.pendingDates?.[f.key] || '—';
                                  const changed = prevVal !== nextVal;
                                  return (
                                    <tr key={f.key} className={changed ? 'bg-amber-50' : 'bg-white'}>
                                      <td className="px-3 py-2 font-semibold text-[#050505]">
                                        {language === 'bn' ? f.labelBn : f.labelEn}
                                      </td>
                                      <td className="px-3 py-2 font-mono-num text-[#65676B]">
                                        {formatDateDMY(prevVal, language)}
                                      </td>
                                      <td
                                        className={`px-3 py-2 font-mono-num ${
                                          changed
                                            ? 'text-rose-700 font-extrabold'
                                            : 'text-[#050505] font-semibold'
                                        }`}
                                      >
                                        {formatDateDMY(nextVal, language)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : canHtEditStage1 && editingSchedule ? (
                        <div className="rounded-xl border-2 border-[#1877F2]/40 bg-[#FAFBFD] p-3.5 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-extrabold text-[#1877F2]">
                              {tx(
                                language,
                                'Edit Schedule Dates Before Publishing',
                                'প্রকাশের আগে সময়সূচির তারিখ সম্পাদনা করুন'
                              )}
                            </p>
                            <button
                              type="button"
                              onClick={() => setEditingSchedule(false)}
                              className="text-[11px] font-bold text-[#65676B] hover:text-[#050505]"
                            >
                              {tx(language, 'Cancel Edit', 'সম্পাদনা বাতিল')}
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {EXAM_SCHEDULE_DATE_FIELDS.map((f) => (
                              <div key={f.key}>
                                <label className="block text-[11px] font-bold text-[#050505] mb-1">
                                  {language === 'bn' ? f.labelBn : f.labelEn} *
                                </label>
                                <input
                                  type="date"
                                  required
                                  value={scheduleDatesDraft[f.key]}
                                  onChange={(e) =>
                                    setScheduleDatesDraft((prev) => ({
                                      ...prev,
                                      [f.key]: e.target.value,
                                    }))
                                  }
                                  className="w-full h-9 px-3 rounded-lg bg-white border border-[#CED0D4] text-xs font-mono-num"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        displayDates && (
                          <div className="space-y-2.5">
                            {canHtEditStage1 && (
                              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#BFD9FF] bg-[#E7F3FF]/60 p-3">
                                <p className="text-[11px] font-semibold text-[#0B3B8C]">
                                  {tx(
                                    language,
                                    'Stage 1 Initial Publish: As Headteacher, you can edit dates or Approve & Publish directly to the Home Page.',
                                    'ধাপ ১ প্রথম প্রকাশ: প্রধান শিক্ষক হিসেবে আপনি তারিখ সম্পাদনা করে সরাসরি হোম পেজে অনুমোদন ও প্রকাশ করতে পারবেন।'
                                  )}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setScheduleDatesDraft({ ...displayDates });
                                    setEditingSchedule(true);
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  {tx(language, 'Edit', 'সম্পাদনা')}
                                </button>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {EXAM_SCHEDULE_DATE_FIELDS.map((f) => (
                                <div
                                  key={f.key}
                                  className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2"
                                >
                                  <p className="text-[11px] font-semibold text-[#65676B]">
                                    {language === 'bn' ? f.labelBn : f.labelEn}
                                  </p>
                                  <p className="text-xs font-extrabold font-mono-num text-[#050505] mt-0.5">
                                    {formatDateDMY(displayDates[f.key], language)}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  );
                })()}

              {/* Exam Routine Details & Headteacher Approval / Inline Edit Preview */}
              {linkedDetails.kind === 'exam_routine' &&
                (() => {
                  const sheet = linkedDetails.record;
                  const titleText = localizeMasterExamTitle(
                    sheet.examKey,
                    sheet.examName,
                    sheet.session,
                    language
                  );
                  const canHtEditRoutine =
                    effectiveRole === 'headteacher' && sheet.status === 'pending_headteacher';
                  const sortedSheetRows = sortRoutineRows(sheet.rows || []);

                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-[#0B3B8C] uppercase tracking-wide">
                          {tx(language, 'Exam Routine Preview', 'পরীক্ষার রুটিন পর্যালোচনা')}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            sheet.status === 'published'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : sheet.status === 'pending_headteacher'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {sheet.status === 'published'
                            ? tx(language, 'Published to All Accounts', 'সকল অ্যাকাউন্টে প্রকাশিত')
                            : sheet.status === 'pending_headteacher'
                              ? tx(language, 'Pending Headteacher Approval', 'প্রধান শিক্ষক অনুমোদন অপেক্ষমাণ')
                              : tx(language, 'Draft', 'খসড়া')}
                        </span>
                      </div>

                      <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 space-y-1">
                        <h4 className="text-sm font-extrabold text-[#0B3B8C]">{titleText}</h4>
                        <p className="text-[11px] text-[#65676B]">
                          {tx(language, 'Time:', 'সময়:')}{' '}
                          <span className="font-bold text-[#050505] font-mono-num">
                            {formatExamTimeRange(sheet.startTime, sheet.endTime, language)}
                          </span>
                          {sheet.createdByName &&
                            ` · ${tx(language, 'Submitted by:', 'জমা দিয়েছেন:')} ${sheet.createdByName}`}
                        </p>
                      </div>

                      {canHtEditRoutine && !editingRoutine && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#BFD9FF] bg-[#E7F3FF]/60 p-3">
                          <p className="text-[11px] font-semibold text-[#0B3B8C]">
                            {tx(
                              language,
                              "Review the complete routine below. You can edit any date or subject before clicking Approve & Publish to all Home Pages, Teacher's Copy, Student's Copy & Admit Cards.",
                              'নিচের সম্পূর্ণ রুটিনটি পর্যালোচনা করুন। প্রয়োজনে তারিখ বা বিষয় সম্পাদনা করে অনুমোদন ও প্রকাশ করলে সকল হোম পেজ, শিক্ষকের কপি, শিক্ষার্থীর কপি ও প্রবেশপত্রে স্বয়ংক্রিয়ভাবে যুক্ত হবে।'
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setRoutineStartTimeDraft(sheet.startTime || '10:00');
                              setRoutineEndTimeDraft(sheet.endTime || '12:00');
                              setRoutineRowsDraft(
                                sortedSheetRows.map((r) => ({
                                  ...r,
                                  dayName: r.dayName || getDayNameFromISO(r.examDate).en,
                                  subjects: { ...createEmptySubjectsMap(), ...(r.subjects || {}) },
                                }))
                              );
                              setEditingRoutine(true);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            {tx(language, 'Edit Routine', 'রুটিন সম্পাদনা')}
                          </button>
                        </div>
                      )}

                      {canHtEditRoutine && editingRoutine ? (
                        <div className="rounded-xl border-2 border-[#1877F2]/40 bg-[#FAFBFD] p-3 space-y-3">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <p className="text-xs font-extrabold text-[#1877F2]">
                              {tx(
                                language,
                                'Edit Routine Before Publishing',
                                'প্রকাশের আগে রুটিন সম্পাদনা করুন'
                              )}
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const today = getTodayISO();
                                  setRoutineRowsDraft((prev) => [
                                    ...prev,
                                    {
                                      id: generateSafeId('rrow'),
                                      examDate: today,
                                      dayName: getDayNameFromISO(today).en,
                                      subjects: createEmptySubjectsMap(),
                                    },
                                  ]);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[#E7F3FF] text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                {tx(language, 'Add Date', 'তারিখ যোগ')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingRoutine(false)}
                                className="text-[11px] font-bold text-[#65676B] hover:text-[#050505]"
                              >
                                {tx(language, 'Cancel Edit', 'বাতিল')}
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-[#65676B] mb-0.5">
                                {tx(language, 'Start Time', 'শুরুর সময়')}
                              </label>
                              <input
                                type="time"
                                value={routineStartTimeDraft}
                                onChange={(e) => setRoutineStartTimeDraft(e.target.value)}
                                className="w-full h-8 px-2 rounded-lg bg-white border border-[#CED0D4] text-xs font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-[#65676B] mb-0.5">
                                {tx(language, 'End Time', 'শেষের সময়')}
                              </label>
                              <input
                                type="time"
                                value={routineEndTimeDraft}
                                onChange={(e) => setRoutineEndTimeDraft(e.target.value)}
                                className="w-full h-8 px-2 rounded-lg bg-white border border-[#CED0D4] text-xs font-mono-num"
                              />
                            </div>
                          </div>

                          <div className="overflow-x-auto rounded-lg border border-[#CED0D4]">
                            <table className="w-full text-[11px] border-collapse min-w-[820px]">
                              <thead>
                                <tr className="bg-[#0B3B8C] text-white font-bold">
                                  <th className="px-2 py-1.5 text-center">
                                    {tx(language, 'Date', 'তারিখ')}
                                  </th>
                                  <th className="px-2 py-1.5 text-center">
                                    {tx(language, 'Day', 'বার')}
                                  </th>
                                  {CLASS_LIST.map((cls) => (
                                    <th key={cls} className="px-1.5 py-1.5 text-center">
                                      {localizeClassName(cls, language)}
                                    </th>
                                  ))}
                                  <th className="px-1.5 py-1.5 text-center" />
                                </tr>
                              </thead>
                              <tbody>
                                {routineRowsDraft.map((row) => (
                                  <tr key={row.id} className="bg-white border-t border-[#E4E6EB]">
                                    <td className="p-1.5">
                                      <input
                                        type="date"
                                        value={row.examDate}
                                        onChange={(e) => {
                                          const d = e.target.value;
                                          setRoutineRowsDraft((prev) =>
                                            prev.map((r) =>
                                              r.id === row.id
                                                ? { ...r, examDate: d, dayName: getDayNameFromISO(d).en }
                                                : r
                                            )
                                          );
                                        }}
                                        className="w-full h-7 px-1.5 rounded border border-[#CED0D4] text-[11px] font-mono-num"
                                      />
                                    </td>
                                    <td className="px-1.5 py-1 text-center font-bold text-[#0B3B8C] whitespace-nowrap">
                                      {localizeDayName(
                                        getDayNameFromISO(row.examDate).en || row.dayName,
                                        language
                                      )}
                                    </td>
                                    {CLASS_LIST.map((cls) => {
                                      const val = String(row.subjects?.[cls] || '');
                                      return (
                                        <td key={cls} className="p-1">
                                          <select
                                            value={val}
                                            onChange={(e) => {
                                              const sub = e.target.value;
                                              setRoutineRowsDraft((prev) =>
                                                prev.map((r) =>
                                                  r.id === row.id
                                                    ? {
                                                        ...r,
                                                        subjects: { ...r.subjects, [cls]: sub },
                                                      }
                                                    : r
                                                )
                                              );
                                            }}
                                            className="w-full h-7 px-1 rounded border border-[#CED0D4] text-[10px]"
                                          >
                                            <option value="">❌</option>
                                            {(classSubjectsMap[cls] || []).map((opt) => (
                                              <option key={opt.code + opt.name} value={opt.name}>
                                                {opt.name}
                                              </option>
                                            ))}
                                          </select>
                                        </td>
                                      );
                                    })}
                                    <td className="p-1 text-center">
                                      {routineRowsDraft.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setRoutineRowsDraft((prev) =>
                                              prev.filter((r) => r.id !== row.id)
                                            )
                                          }
                                          className="p-1 rounded text-rose-600 hover:bg-rose-50"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-[#CED0D4]">
                          <table className="w-full text-[11px] border-collapse min-w-[740px]">
                            <thead>
                              <tr className="bg-[#E7F3FF] text-[#0B3B8C] font-bold">
                                <th className="border border-[#CED0D4] px-2 py-2 text-center whitespace-nowrap">
                                  {tx(language, 'Date (DD/MM/YYYY)', 'তারিখ')}
                                </th>
                                <th className="border border-[#CED0D4] px-2 py-2 text-center whitespace-nowrap">
                                  {tx(language, 'Day Name', 'বার')}
                                </th>
                                {CLASS_LIST.map((cls) => (
                                  <th
                                    key={cls}
                                    className="border border-[#CED0D4] px-1.5 py-2 text-center whitespace-nowrap"
                                  >
                                    {localizeClassName(cls, language)}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {sortedSheetRows.map((row, rIdx) => (
                                <tr
                                  key={row.id}
                                  className={rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFC]'}
                                >
                                  <td className="border border-[#CED0D4] px-2 py-1.5 text-center font-mono-num font-bold text-[#0B3B8C] whitespace-nowrap">
                                    {formatDateDMY(row.examDate, language)}
                                  </td>
                                  <td className="border border-[#CED0D4] px-2 py-1.5 text-center font-semibold text-[#050505] whitespace-nowrap">
                                    {localizeDayName(
                                      row.dayName || getDayNameFromISO(row.examDate).en,
                                      language
                                    )}
                                  </td>
                                  {CLASS_LIST.map((cls) => {
                                    const sub = String(row.subjects?.[cls] || '').trim();
                                    return (
                                      <td
                                        key={cls}
                                        className="border border-[#CED0D4] px-1.5 py-1.5 text-center"
                                      >
                                        {sub ? (
                                          <span className="font-semibold text-[#050505]">
                                            {sub}
                                          </span>
                                        ) : (
                                          <span className="text-rose-600 font-bold">❌</span>
                                        )}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* Generic Full Notification Message */}
              {linkedDetails.kind === 'generic' &&
                !liveSelectedNotif?.alarmType && (
                  <div className="rounded-xl bg-[#F7F8FA] p-4 border border-[#E4E6EB] space-y-2">
                    <p className="text-xs text-[#050505] leading-relaxed whitespace-pre-line">
                      {selectedNotif.message}
                    </p>
                  </div>
                )}
            </div>

            {/* Modal Footer: Direct Approve / Reject Actions for Headteacher & Admin */}
            <div className="px-5 py-3.5 border-t border-[#E4E6EB] bg-[#FAFBFD] space-y-2.5">
              {isPendingReviewable ? (
                confirmReject ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2">
                    <p className="text-xs font-bold text-rose-800">
                      {tx(
                        language,
                        'Confirm rejection? This will reject the request and notify the applicant.',
                        'বাতিল নিশ্চিত করবেন? এটি আবেদনটি বাতিল করবে এবং আবেদনকারীকে জানাবে।'
                      )}
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => setConfirmReject(false)}
                        className="min-h-[36px] px-3 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700"
                      >
                        {tx(language, 'Cancel', 'ফিরে যান')}
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleRejectLinked()}
                        className="min-h-[36px] px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        {actionBusy
                          ? tx(language, 'Rejecting...', 'বাতিল হচ্ছে...')
                          : tx(language, 'Yes, Reject', 'হ্যাঁ, বাতিল করুন')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2.5 flex-wrap">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setConfirmReject(true)}
                      className="flex-1 min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <XCircle className="w-4 h-4" />
                      {tx(language, 'Reject', 'বাতিল')}
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleApproveLinked()}
                      className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <UserCheck className="w-4 h-4" />
                      {actionBusy
                        ? tx(language, 'Processing...', 'সম্পন্ন হচ্ছে...')
                        : (linkedDetails.kind === 'exam_schedule' &&
                              linkedDetails.record.status === 'pending_headteacher') ||
                            (linkedDetails.kind === 'exam_routine' &&
                              linkedDetails.record.status === 'pending_headteacher')
                          ? tx(language, 'Approve & Publish', 'অনুমোদন ও প্রকাশ')
                          : linkedDetails.kind === 'exam_schedule' &&
                              linkedDetails.record.status === 'pending_admin'
                            ? tx(language, 'Approve Changes', 'পরিবর্তন অনুমোদন')
                            : tx(language, 'Approve', 'অনুমোদন')}
                    </button>
                  </div>
                )
              ) : (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {((linkedDetails.kind === 'admission' ||
                    linkedDetails.kind === 'leave' ||
                    linkedDetails.kind === 'user') &&
                    linkedDetails.record.status === 'approved') && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      {tx(language, 'Already Approved', 'ইতিমধ্যে অনুমোদিত')}
                    </span>
                  )}
                  {(linkedDetails.kind === 'exam_schedule' ||
                    linkedDetails.kind === 'exam_routine') &&
                    linkedDetails.record.status === 'published' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        {tx(language, 'Published Live on Home Page', 'হোম পেজে প্রকাশিত')}
                      </span>
                    )}
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => handleNavigateRelatedSection(selectedNotif)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      {tx(language, 'Open Section', 'সংশ্লিষ্ট বিভাগে যান')}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAdmission(false);
                        setEditingSchedule(false);
                        setEditingRoutine(false);
                        setSelectedNotif(null);
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold"
                    >
                      {tx(language, 'Close', 'বন্ধ করুন')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Headteacher / Admin Approval Modal — Assign Roll Number, Section & Academic Session */}
      {approveAdmissionTarget && (
        <AdmissionApprovalModal
          admission={approveAdmissionTarget}
          students={students}
          defaultSession={extractEducationYear(
            approveAdmissionTarget.admissionYear || settings.academicSession
          )}
          defaultAdmissionFee={
            resolveClassFeeStructure(
              settings,
              extractEducationYear(
                approveAdmissionTarget.admissionYear || settings.academicSession
              ),
              approveAdmissionTarget.appliedClass
            ).admissionFee
          }
          language={language}
          busy={actionBusy}
          onCancel={() => setApproveAdmissionTarget(null)}
          onFixFirst={() => {
            const target = approveAdmissionTarget;
            setApproveAdmissionTarget(null);
            startEditingAdmission(target);
          }}
          onConfirmApprove={handleConfirmAdmissionApprove}
        />
      )}

      {/* Headteacher Mark Edit Review Modal */}
      {activeReviewMarkEditReq &&
        activeReviewMarkEditReq.payload &&
        activeReviewMarkEditReq.payload.kind === 'EDIT_EXAM_MARK' &&
        (() => {
          const mp = activeReviewMarkEditReq.payload as AdminApprovalEditExamMarkPayload;
          const isBusy = approvalBusyId === activeReviewMarkEditReq.id;
          const isMultiPart =
            (mp.writtenFull > 0 ? 1 : 0) +
              (mp.oralFull > 0 ? 1 : 0) +
              (mp.practicalFull > 0 ? 1 : 0) >
            1;
          return (
            <div
              className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="mark-edit-review-modal-title"
              onClick={() => setReviewMarkEditReqId(null)}
            >
              <div
                className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[#E4E6EB] overflow-hidden max-h-[92vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Header */}
                <div className="px-4 sm:px-5 py-3.5 bg-[#F7FAFF] border-b border-[#E4E6EB] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3
                        id="mark-edit-review-modal-title"
                        className="text-sm sm:text-base font-extrabold text-[#050505] truncate"
                      >
                        {tx(language, 'Mark Edit Review', 'নম্বর পরিবর্তন পর্যালোচনা')}
                      </h3>
                      <p className="text-[11px] font-semibold text-[#65676B] truncate">
                        {mp.examName} · {tx(language, 'Session', 'শিক্ষাবর্ষ')}{' '}
                        {fmtDigits(mp.session, language)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        activeReviewMarkEditReq.status === 'PENDING'
                          ? 'bg-amber-100 text-amber-900'
                          : activeReviewMarkEditReq.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {activeReviewMarkEditReq.status === 'PENDING'
                        ? tx(language, 'Pending', 'অপেক্ষমাণ')
                        : activeReviewMarkEditReq.status === 'APPROVED'
                          ? tx(language, 'Approved', 'অনুমোদিত')
                          : tx(language, 'Rejected', 'বাতিল')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReviewMarkEditReqId(null)}
                      aria-label={tx(language, 'Close', 'বন্ধ করুন')}
                      className="w-8 h-8 rounded-full bg-[#E4E6EB]/70 hover:bg-[#E4E6EB] text-[#050505] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Modal Content */}
                <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
                  {/* Student, Class, Roll & Subject Info Grid */}
                  <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 text-xs">
                    <div className="col-span-2 sm:col-span-1">
                      <p className="text-[10.5px] font-bold uppercase text-[#65676B]">
                        {tx(language, 'Student Name', 'শিক্ষার্থীর নাম')}
                      </p>
                      <p className="text-sm font-extrabold text-[#050505] mt-0.5">
                        {language === 'bn' && mp.studentNameBn ? mp.studentNameBn : mp.studentName}
                      </p>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <p className="text-[10.5px] font-bold uppercase text-[#65676B]">
                        {tx(language, 'Class & Roll No.', 'শ্রেণি ও রোল নং')}
                      </p>
                      <p className="text-sm font-extrabold text-[#1877F2] mt-0.5">
                        {localizeClassName(mp.className, language)} ·{' '}
                        {tx(language, 'Roll', 'রোল')}{' '}
                        <span className="font-mono-num">{fmtDigits(mp.rollNumber, language)}</span>
                      </p>
                    </div>
                    <div className="col-span-2">
                      <p className="text-[10.5px] font-bold uppercase text-[#65676B]">
                        {tx(language, 'Subject', 'বিষয়')}
                      </p>
                      <p className="text-sm font-bold text-[#050505] mt-0.5">
                        {fmtDigits(mp.subjectCode, language)} — {mp.subject}{' '}
                        <span className="text-xs font-normal text-[#65676B]">
                          ({tx(language, 'Full Marks:', 'পূর্ণমান:')}{' '}
                          {fmtDigits(mp.fullMarks, language)})
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Edited By & Stated Reason */}
                  <div className="rounded-xl bg-amber-50/75 border border-amber-200 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                      <span className="font-bold text-amber-950">
                        {tx(language, 'Edited By:', 'সম্পাদনার অনুরোধকারী:')}{' '}
                        <span className="font-extrabold">{activeReviewMarkEditReq.requestedBy}</span>
                        {activeReviewMarkEditReq.requestedByRole
                          ? ` (${localizeRole(activeReviewMarkEditReq.requestedByRole, language)})`
                          : ''}
                      </span>
                      <span className="text-[11px] text-amber-900/80 font-mono-num">
                        {formatTimestamp(activeReviewMarkEditReq.createdAt)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-white border border-amber-200/80 p-2.5">
                      <p className="text-[10.5px] font-extrabold uppercase text-amber-900">
                        {tx(language, 'Reason for Edit', 'নম্বর পরিবর্তনের কারণ')}
                      </p>
                      <p className="text-sm font-medium text-[#050505] mt-1 leading-relaxed">
                        {mp.reason}
                      </p>
                    </div>
                  </div>

                  {/* Exact Mark Comparison: Previous Mark vs Proposed New Mark */}
                  <div className="space-y-2">
                    <p className="text-xs font-extrabold uppercase tracking-wide text-[#65676B]">
                      {tx(language, 'Exact Mark Comparison', 'নম্বরের তুলনামূলক বিবরণ')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                      {/* Previous Mark Card */}
                      <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-3.5 text-center space-y-1">
                        <p className="text-[11px] font-extrabold uppercase text-rose-700">
                          {tx(language, 'Previous Mark', 'পূর্বের নম্বর')}
                        </p>
                        <p className="text-2xl font-black font-mono-num text-rose-900">
                          {fmtDigits(mp.previousObtainedMarks, language)}
                          <span className="text-sm font-bold text-rose-700/80">
                            /{fmtDigits(mp.fullMarks, language)}
                          </span>
                        </p>
                        <p className="text-xs font-bold text-rose-800">
                          {tx(language, 'Grade', 'গ্রেড')}: {mp.previousGrade} · GP{' '}
                          {mp.previousGpa.toFixed(2)}
                        </p>
                        {isMultiPart && (
                          <div className="pt-1.5 mt-1.5 border-t border-rose-200/80 flex items-center justify-center gap-2 flex-wrap text-[11px] font-semibold text-rose-800 font-mono-num">
                            {mp.writtenFull > 0 && (
                              <span>
                                {tx(language, 'W:', 'লি:')} {fmtDigits(mp.previousWrittenMarks, language)}
                              </span>
                            )}
                            {mp.oralFull > 0 && (
                              <span>
                                {tx(language, 'O:', 'মৌ:')} {fmtDigits(mp.previousOralMarks, language)}
                              </span>
                            )}
                            {mp.practicalFull > 0 && (
                              <span>
                                {tx(language, 'P:', 'ব্য:')} {fmtDigits(mp.previousPracticalMarks, language)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="hidden sm:flex items-center justify-center">
                        <div className="w-8 h-8 rounded-full bg-[#F0F2F5] text-[#1877F2] flex items-center justify-center">
                          <ArrowRight className="w-4 h-4" />
                        </div>
                      </div>

                      {/* Proposed New Mark Card */}
                      <div className="rounded-xl bg-emerald-50/80 border-2 border-emerald-300 p-3.5 text-center space-y-1">
                        <p className="text-[11px] font-extrabold uppercase text-emerald-700">
                          {tx(language, 'Proposed New Mark', 'প্রস্তাবিত নতুন নম্বর')}
                        </p>
                        <p className="text-2xl font-black font-mono-num text-emerald-900">
                          {fmtDigits(mp.proposedObtainedMarks, language)}
                          <span className="text-sm font-bold text-emerald-700/80">
                            /{fmtDigits(mp.fullMarks, language)}
                          </span>
                        </p>
                        <p className="text-xs font-bold text-emerald-800">
                          {tx(language, 'Grade', 'গ্রেড')}: {mp.proposedGrade} · GP{' '}
                          {mp.proposedGpa.toFixed(2)}
                        </p>
                        {isMultiPart && (
                          <div className="pt-1.5 mt-1.5 border-t border-emerald-200 flex items-center justify-center gap-2 flex-wrap text-[11px] font-semibold text-emerald-900 font-mono-num">
                            {mp.writtenFull > 0 && (
                              <span>
                                {tx(language, 'W:', 'লি:')} {fmtDigits(mp.proposedWrittenMarks, language)}
                              </span>
                            )}
                            {mp.oralFull > 0 && (
                              <span>
                                {tx(language, 'O:', 'মৌ:')} {fmtDigits(mp.proposedOralMarks, language)}
                              </span>
                            )}
                            {mp.practicalFull > 0 && (
                              <span>
                                {tx(language, 'P:', 'ব্য:')} {fmtDigits(mp.proposedPracticalMarks, language)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Modal Footer Actions */}
                <div className="px-4 sm:px-5 py-3.5 bg-[#FAFBFD] border-t border-[#E4E6EB] flex items-center justify-end gap-2.5 flex-wrap">
                  {activeReviewMarkEditReq.status === 'PENDING' && isHeadteacherRole ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          await handleRejectAdminRequest(activeReviewMarkEditReq.id);
                          setReviewMarkEditReqId(null);
                        }}
                        className="min-h-[44px] px-4 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[#E41E3F] text-sm font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        {tx(language, 'Reject', 'বাতিল করুন')}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          await handleApproveAdminRequest(activeReviewMarkEditReq.id);
                          setReviewMarkEditReqId(null);
                        }}
                        className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {isBusy
                          ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                          : tx(language, 'Approve & Save Mark', 'অনুমোদন ও সংরক্ষণ করুন')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setReviewMarkEditReqId(null)}
                      className="min-h-[42px] px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-sm font-bold cursor-pointer"
                    >
                      {tx(language, 'Close', 'বন্ধ করুন')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};
