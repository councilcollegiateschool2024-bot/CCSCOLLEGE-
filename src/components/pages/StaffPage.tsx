import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  Camera,
  Check,
  Download,
  Eye,
  FileText,
  GraduationCap,
  ImagePlus,
  Loader2,
  MapPin,
  PenTool,
  Pencil,
  Phone,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasAddressData,
  normalizeStructuredAddress,
} from '../../lib/bdLocations';
import { fmtDigits, localizeClassName, localizeRole, tx } from '../../lib/i18n';
import {
  ADMIN_APPROVAL_ALERT_MESSAGES,
  getAdminApprovalAlertMessage,
} from '../../lib/adminApproval';
import {
  collectPersonAcademicCertificates,
  collectPersonNidDocuments,
  computePersonAttendanceStats,
  evaluateTeacherPerformance,
  findLinkedUserForStaff,
  getPerformanceTierBadgeClass,
} from '../../lib/performance';
import { buildStaffQrDownloadEntity, downloadEntityQrPng } from '../../lib/qrDownload';
import {
  formatDateDMYDash,
  formatDisplayMobile,
  formatTitleCaseName,
  getRoleLabel,
  getTodayISO,
  isImageFileCandidate,
  isSamePhoneNumber,
  isStaffActiveMember,
  matchesPhoneSearchQuery,
  normalizeBdPhone,
  optimizeProfilePhotoFile,
  PROFILE_PHOTO_HELPER_NOTE_BN,
  PROFILE_PHOTO_HELPER_NOTE_EN,
  sortPersonnelHeadteacherFirst,
} from '../../lib/utils';
import {
  CLASS_LIST,
  COUNTRY_CODES,
  type ClassTeacherAssignment,
  type IdentityDocType,
  type StaffMember,
  type StructuredAddress,
  type TeacherClassSubjectAssignment,
  type UploadedDocumentFile,
} from '../../types';
import { AddressFieldsGroup } from '../AddressFieldsGroup';
import {
  AssignedClassSubjectsDisplay,
  AssignedClassSubjectsEditor,
  deriveClassesAndSubjects,
  hydrateClassSubjectRows,
  sanitizeClassSubjectAssignments,
} from '../AssignedClassSubjectsEditor';
import { ConfirmModal } from '../ConfirmModal';
import { DocumentPreviewModal, DocumentUploadSection } from '../DocumentUploadSection';
import { detectHasOtherGuardian, OtherGuardianFields } from '../OtherGuardianFields';
import { SignaturePad } from '../SignaturePad';
import { getMatchesForEntity } from '../../lib/accountMatchDetector';
import { useDebouncedValue } from '../../lib/useDebouncedValue';

export const StaffPage: React.FC = () => {
  const {
    effectiveRole,
    language,
    settings,
    markSystem,
    staff,
    users,
    attendance,
    leaves,
    results,
    notices,
    adminApprovalRequests,
    updateStaff,
    saveSettings,
    archiveStaffToStore,
    submitAdminApprovalRequest,
    pushToast,
    openEntityProfile,
    accountMatchPairs,
    openAccountMatchReview,
  } = useSchool();

  const pendingDeleteStaffIds = useMemo(
    () =>
      new Set(
        adminApprovalRequests
          .filter((r) => r.type === 'DELETE_TEACHER' && r.status === 'PENDING')
          .map((r) => r.targetId)
      ),
    [adminApprovalRequests]
  );

  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState('');
  const debouncedSearchText = useDebouncedValue(searchText, 250);
  const [visibleCount, setVisibleCount] = useState(24);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null);
  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [downloadingQrId, setDownloadingQrId] = useState<string | null>(null);
  const [assignCtTarget, setAssignCtTarget] = useState<StaffMember | null>(null);
  const [assignCtDraft, setAssignCtDraft] = useState<Record<string, string>>({});
  const [savingCt, setSavingCt] = useState(false);
  const [editFormCtDraft, setEditFormCtDraft] = useState<Record<string, string>>({});

  const [form, setForm] = useState({
    fullName: '',
    fullNameBn: '',
    fatherName: '',
    fatherNameBn: '',
    motherName: '',
    motherNameBn: '',
    hasOtherGuardian: false,
    guardianName: '',
    guardianNameBn: '',
    guardianRelation: '',
    roleType: 'teacher' as StaffMember['roleType'],
    nidNumber: '',
    qualification: '',
    assignedClassSubjects: [{ className: '', subjectName: '' }] as TeacherClassSubjectAssignment[],
    bio: '',
    avatarUrl: '',
    signatureDataUrl: '',
    phoneCode: '+880',
    phoneNumber: '',
    email: '',
    joiningDate: getTodayISO(),
    monthlySalary: '',
    presentAddress: createEmptyAddress() as StructuredAddress,
    permanentAddress: createEmptyAddress() as StructuredAddress,
    sameAsPresentAddress: false,
    identityDocType: 'nid' as IdentityDocType,
    identityDoc: null as UploadedDocumentFile | null,
    nidDocuments: [] as UploadedDocumentFile[],
    academicCertificates: [] as UploadedDocumentFile[],
    trainingCertificates: [] as UploadedDocumentFile[],
  });
  const [guardianError, setGuardianError] = useState('');

  const canManage = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const canRequestDelete = effectiveRole === 'headteacher';
  const isHeadteacherOnly = effectiveRole === 'headteacher';

  // Enrich staff directory records strictly using 1:1 ID-prioritized user match (NEVER overwriting name/phone with another user)
  const enrichedStaff = useMemo(() => {
    const merged: StaffMember[] = staff.filter((m) => isStaffActiveMember(m)).map((m) => {
      const linked = findLinkedUserForStaff(m, users) || undefined;
      const syncedRole: StaffMember['roleType'] =
        linked &&
        linked.status === 'approved' &&
        ['headteacher', 'assistant_headteacher', 'admin', 'teacher', 'staff', 'accountant'].includes(
          linked.role
        )
          ? (linked.role as StaffMember['roleType'])
          : m.roleType;
      return {
        ...m,
        roleType: syncedRole,
        fullNameBn: m.fullNameBn || linked?.fullNameBn || '',
        fatherName: m.fatherName || linked?.fatherName || '',
        fatherNameBn: m.fatherNameBn || linked?.fatherNameBn || '',
        motherName: m.motherName || linked?.motherName || '',
        motherNameBn: m.motherNameBn || linked?.motherNameBn || '',
        guardianName: m.guardianName || linked?.guardianName || '',
        guardianNameBn: m.guardianNameBn || linked?.guardianNameBn || '',
        guardianType: m.guardianType || linked?.guardianType || '',
        guardianRelation: m.guardianRelation || linked?.guardianRelation || '',
        avatarUrl: m.avatarUrl || linked?.avatarUrl || '',
        signatureDataUrl: m.signatureDataUrl || linked?.signatureDataUrl || '',
        presentAddress: m.presentAddress || linked?.presentAddress,
        permanentAddress: m.permanentAddress || linked?.permanentAddress,
        sameAsPresentAddress: m.sameAsPresentAddress ?? linked?.sameAsPresentAddress,
        identityDocType: m.identityDocType || linked?.identityDocType || 'nid',
        identityDoc: m.identityDoc || linked?.identityDoc || null,
        nidDocuments:
          m.nidDocuments && m.nidDocuments.length > 0
            ? m.nidDocuments
            : linked?.nidDocuments || [],
        academicCertificates:
          m.academicCertificates && m.academicCertificates.length > 0
            ? m.academicCertificates
            : linked?.academicCertificates || [],
        trainingCertificates:
          m.trainingCertificates && m.trainingCertificates.length > 0
            ? m.trainingCertificates
            : linked?.trainingCertificates || [],
        qualification: m.qualification || linked?.qualification || '',
        bio: m.bio || linked?.bio || '',
        assignedClasses:
          m.assignedClasses && m.assignedClasses.length > 0
            ? m.assignedClasses
            : linked?.assignedClasses || [],
        subjects:
          m.subjects && m.subjects.length > 0 ? m.subjects : linked?.subjects || [],
        assignedClassSubjects:
          m.assignedClassSubjects && m.assignedClassSubjects.length > 0
            ? m.assignedClassSubjects
            : linked?.assignedClassSubjects || [],
      };
    });

    // Ensure approved Headteacher account is always visible
    for (const u of users) {
      if (u.status !== 'approved' || u.role !== 'headteacher') continue;
      const alreadyPresent = merged.some(
        (m) =>
          (u.normalizedPhone && isSamePhoneNumber(m.normalizedPhone, u.normalizedPhone)) ||
          (u.uid === 'core_headteacher_sohel' && m.id === 'stf_headteacher_sohel')
      );
      if (!alreadyPresent) {
        merged.unshift({
          id: u.uid === 'core_headteacher_sohel' ? 'stf_headteacher_sohel' : `stf_usr_${u.uid}`,
          fullName: u.fullName,
          fullNameBn: u.fullNameBn || '',
          fatherName: u.fatherName || '',
          fatherNameBn: u.fatherNameBn || '',
          motherName: u.motherName || '',
          motherNameBn: u.motherNameBn || '',
          roleType: 'headteacher',
          designation: '',
          nidNumber: u.nidNumber || '',
          qualification: u.qualification || '',
          subjects: u.subjects || [],
          assignedClasses: u.assignedClasses || [],
          assignedClassSubjects: u.assignedClassSubjects || [],
          bio: u.bio || '',
          avatarUrl: u.avatarUrl || '',
          signatureDataUrl: u.signatureDataUrl || '',
          presentAddress: u.presentAddress,
          permanentAddress: u.permanentAddress,
          sameAsPresentAddress: u.sameAsPresentAddress,
          identityDocType: u.identityDocType || 'nid',
          identityDoc: u.identityDoc || null,
          nidDocuments: u.nidDocuments || [],
          academicCertificates: u.academicCertificates || [],
          trainingCertificates: u.trainingCertificates || [],
          phoneCode: u.phoneCode || '+880',
          phoneNumber: u.phoneNumber || '',
          normalizedPhone: u.normalizedPhone || '',
          email: u.email && !u.email.endsWith('@ccs.school') ? u.email : '',
          status: 'active',
          schoolId: u.schoolId,
          ownerId: u.uid,
        });
      }
    }

    return sortPersonnelHeadteacherFirst(merged);
  }, [staff, users]);

  const activeHeadteacherCount = useMemo(
    () => enrichedStaff.filter((m) => m.roleType === 'headteacher').length,
    [enrichedStaff]
  );

  const filtered = useMemo(() => {
    const q = debouncedSearchText.trim().toLowerCase();
    const list = enrichedStaff
      .filter((m) => {
        if (roleFilter === 'all') return true;
        if (roleFilter === 'teacher') {
          return (
            m.roleType === 'headteacher' ||
            m.roleType === 'assistant_headteacher' ||
            m.roleType === 'teacher'
          );
        }
        return m.roleType === roleFilter;
      })
      .filter((m) => {
        if (!q) return true;
        if (matchesPhoneSearchQuery(debouncedSearchText, m.normalizedPhone, m.phoneNumber)) {
          return true;
        }
        return [
          m.fullName,
          m.fullNameBn,
          m.nidNumber,
          m.qualification,
          m.roleType,
          m.bio,
          m.normalizedPhone,
          formatDisplayMobile(m.normalizedPhone, m.phoneNumber),
          ...(m.subjects || []),
          ...(m.assignedClasses || []),
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      });
    return sortPersonnelHeadteacherFirst(list);
  }, [debouncedSearchText, enrichedStaff, roleFilter]);

  React.useEffect(() => {
    setVisibleCount(24);
  }, [roleFilter, debouncedSearchText]);

  const visibleStaff = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  const visibleStaffCardMeta = useMemo(() => {
    const map = new Map<
      string,
      {
        linkedUser: ReturnType<typeof findLinkedUserForStaff>;
        classTeacherFor: string[];
        classTeacherDetails: Array<{ className: string; section?: string }>;
        perf: ReturnType<typeof evaluateTeacherPerformance>;
        attStats: ReturnType<typeof computePersonAttendanceStats>;
        nidDocs: ReturnType<typeof collectPersonNidDocuments>;
        academicDocs: ReturnType<typeof collectPersonAcademicCertificates>;
      }
    >();
    for (const m of visibleStaff) {
      const linkedUser = findLinkedUserForStaff(m, users);
      const classTeacherFor: string[] = [];
      const classTeacherDetails: Array<{ className: string; section?: string }> = [];
      if (settings.classTeachers) {
        for (const [cls, ct] of Object.entries(settings.classTeachers)) {
          if (!ct) continue;
          const isMatch =
            (m.id && ct.staffId === m.id) ||
            (linkedUser?.uid && ct.userId === linkedUser.uid);
          if (isMatch) {
            classTeacherFor.push(cls);
            classTeacherDetails.push({ className: cls, section: ct.section || '' });
          }
        }
      }
      map.set(m.id, {
        linkedUser,
        classTeacherFor,
        classTeacherDetails,
        perf: evaluateTeacherPerformance({
          staffMember: m,
          linkedUser,
          attendance,
          leaves,
          results,
          notices,
          settings,
        }),
        attStats: computePersonAttendanceStats(
          attendance,
          leaves,
          'staff',
          [m.id, linkedUser?.uid || ''].filter(Boolean)
        ),
        nidDocs: collectPersonNidDocuments(m),
        academicDocs: collectPersonAcademicCertificates(m),
      });
    }
    return map;
  }, [attendance, leaves, notices, results, settings, users, visibleStaff]);

  const resetForm = () => {
    setEditingId(null);
    setForm({
      fullName: '',
      fullNameBn: '',
      fatherName: '',
      fatherNameBn: '',
      motherName: '',
      motherNameBn: '',
      hasOtherGuardian: false,
      guardianName: '',
      guardianNameBn: '',
      guardianRelation: '',
      roleType: 'teacher',
      nidNumber: '',
      qualification: '',
      assignedClassSubjects: [{ className: '', subjectName: '' }],
      bio: '',
      avatarUrl: '',
      signatureDataUrl: '',
      phoneCode: '+880',
      phoneNumber: '',
      email: '',
      joiningDate: getTodayISO(),
      monthlySalary: '',
      presentAddress: createEmptyAddress(),
      permanentAddress: createEmptyAddress(),
      sameAsPresentAddress: false,
      identityDocType: 'nid',
      identityDoc: null,
      nidDocuments: [],
      academicCertificates: [],
      trainingCertificates: [],
    });
    setEditFormCtDraft({});
    setGuardianError('');
  };

  const getInitialClassTeacherDraftForStaff = (member: StaffMember): Record<string, string> => {
    const linked = findLinkedUserForStaff(member, users);
    const draft: Record<string, string> = {};
    if (settings.classTeachers) {
      for (const [cls, ct] of Object.entries(settings.classTeachers)) {
        if (!ct) continue;
        if (
          (member.id && ct.staffId === member.id) ||
          (linked?.uid && ct.userId === linked.uid)
        ) {
          draft[cls] = ct.section || '';
        }
      }
    }
    return draft;
  };

  const openAssignClassTeacherModal = (member: StaffMember) => {
    if (!canManage) return;
    setAssignCtTarget({ ...member });
    setAssignCtDraft(getInitialClassTeacherDraftForStaff(member));
  };

  const persistClassTeacherAssignments = async (
    targetMember: StaffMember,
    selectedMap: Record<string, string>,
    overrideName?: { fullName?: string; fullNameBn?: string; normalizedPhone?: string }
  ) => {
    if (!canManage) return;
    const linked = findLinkedUserForStaff(targetMember, users);
    const teacherName = (overrideName?.fullName || targetMember.fullName || '').trim();
    const teacherNameBn = (overrideName?.fullNameBn ?? targetMember.fullNameBn ?? '').trim();
    const teacherPhone = (overrideName?.normalizedPhone || targetMember.normalizedPhone || '').trim();

    const nextClassTeachers: Record<string, ClassTeacherAssignment> = {
      ...(settings.classTeachers || {}),
    };

    // Remove classes previously assigned to this teacher that were unchecked
    for (const [cls, ct] of Object.entries(nextClassTeachers)) {
      if (!ct) continue;
      const belongsToTarget =
        ct.staffId === targetMember.id || (linked?.uid && ct.userId === linked.uid);
      if (belongsToTarget && !(cls in selectedMap)) {
        delete nextClassTeachers[cls];
      }
    }

    // Apply all selected classes for this teacher
    for (const [cls, sec] of Object.entries(selectedMap)) {
      nextClassTeachers[cls] = {
        staffId: targetMember.id,
        userId: linked?.uid || '',
        name: teacherName,
        nameBn: teacherNameBn,
        phone: teacherPhone,
        ...(sec.trim() ? { section: sec.trim() } : {}),
      };
    }

    await saveSettings({ classTeachers: nextClassTeachers });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    if (!isImageFileCandidate(file)) {
      const msg = tx(
        language,
        'Photo rejected: Unsupported file format. Only JPG, PNG, or WEBP images (300x300 px, max 100 KB) are allowed.',
        'ছবি গৃহীত হয়নি: ফরম্যাট সমর্থিত নয়। শুধুমাত্র JPG, PNG বা WEBP ছবি (৩০০×৩০০ পিক্সেল, সর্বোচ্চ ১০০ KB) গ্রহণযোগ্য।'
      );
      setPhotoError(msg);
      pushToast('error', msg);
      return;
    }
    setProcessingPhoto(true);
    try {
      const optimized = await optimizeProfilePhotoFile(file);
      setForm((p) => ({ ...p, avatarUrl: optimized }));
      pushToast(
        'info',
        tx(
          language,
          'Profile photo ready (300×300 px, under 100 KB). Save member to persist.',
          'প্রোফাইল ছবি প্রস্তুত (৩০০×৩০০ পিক্সেল, ১০০ KB-এর নিচে)। সংরক্ষণের জন্য সদস্য সেভ করুন।'
        )
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(
              language,
              'Photo rejected: File size exceeds 100 KB limit or image is unreadable. Please choose a smaller JPG/PNG photo.',
              'ছবি গৃহীত হয়নি: ছবির সাইজ ১০০ KB-এর বেশি অথবা ছবিটি পড়া যায়নি। অনুগ্রহ করে ছোট JPG/PNG ছবি দিন।'
            );
      setPhotoError(msg);
      pushToast('error', msg);
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleDownloadQr = async (member: StaffMember) => {
    setDownloadingQrId(member.id);
    try {
      await downloadEntityQrPng(buildStaffQrDownloadEntity(member), settings, language);
      pushToast('success', 'QR Code downloaded as PNG');
    } catch {
      pushToast('error', 'Unable to download QR code');
    } finally {
      setDownloadingQrId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardianError('');
    const normalizedGuardian = form.hasOtherGuardian ? formatTitleCaseName(form.guardianName) : '';
    if (form.hasOtherGuardian && !normalizedGuardian) {
      const msg = "Please enter the Other Guardian's name";
      setGuardianError(msg);
      pushToast('error', msg);
      return;
    }
    setBusy(true);
    const cleanedAssignments = sanitizeClassSubjectAssignments(form.assignedClassSubjects);
    const { assignedClasses, subjects } = deriveClassesAndSubjects(cleanedAssignments);
    const resolvedPermanent = form.sameAsPresentAddress
      ? form.presentAddress
      : form.permanentAddress;
    const formattedAddress = formatStructuredAddress(form.presentAddress);

    const payloadBase = {
      fullName: formatTitleCaseName(form.fullName),
      fullNameBn: form.fullNameBn.trim(),
      fatherName: formatTitleCaseName(form.fatherName),
      fatherNameBn: form.fatherNameBn.trim(),
      motherName: formatTitleCaseName(form.motherName),
      motherNameBn: form.motherNameBn.trim(),
      guardianName: form.hasOtherGuardian ? normalizedGuardian : '',
      guardianNameBn: form.hasOtherGuardian ? form.guardianNameBn.trim() : '',
      guardianType: (form.hasOtherGuardian ? 'other' : '') as '' | 'other',
      guardianRelation: form.hasOtherGuardian ? form.guardianRelation.trim() : '',
      roleType: form.roleType,
      designation: '',
      nidNumber: form.nidNumber.trim().slice(0, 40),
      qualification: form.qualification,
      subjects,
      assignedClasses,
      assignedClassSubjects: cleanedAssignments,
      bio: form.bio.trim().slice(0, 500),
      avatarUrl: form.avatarUrl,
      signatureDataUrl: form.signatureDataUrl,
      address: formattedAddress,
      presentAddress: hasAddressData(form.presentAddress) ? form.presentAddress : undefined,
      permanentAddress: hasAddressData(resolvedPermanent) ? resolvedPermanent : undefined,
      sameAsPresentAddress: form.sameAsPresentAddress,
      identityDocType: form.identityDocType,
      identityDoc: form.identityDoc,
      nidDocuments: form.nidDocuments,
      academicCertificates: form.academicCertificates,
      trainingCertificates: form.trainingCertificates,
      phoneCode: form.phoneCode,
      phoneNumber: form.phoneNumber,
      email: form.email,
      joiningDate: form.joiningDate.trim() || undefined,
      ...(isHeadteacherOnly
        ? {
            monthlySalary:
              Number(form.monthlySalary) > 0 ? Math.round(Number(form.monthlySalary)) : 0,
          }
        : {}),
    };

    try {
      if (editingId) {
        const targetStaff = enrichedStaff.find((x) => x.id === editingId) || staff.find((x) => x.id === editingId);
        const selectedCtClasses = Object.keys(editFormCtDraft);
        const mergedAssignedClasses = Array.from(
          new Set([...payloadBase.assignedClasses, ...selectedCtClasses])
        );
        await updateStaff(editingId, {
          ...payloadBase,
          assignedClasses: mergedAssignedClasses,
        });
        if (canManage && targetStaff) {
          const nextNormPhone = normalizeBdPhone(`${payloadBase.phoneCode}${payloadBase.phoneNumber}`);
          await persistClassTeacherAssignments(targetStaff, editFormCtDraft, {
            fullName: payloadBase.fullName,
            fullNameBn: payloadBase.fullNameBn,
            normalizedPhone: nextNormPhone || targetStaff.normalizedPhone,
          });
        }
      } else {
        pushToast(
          'error',
          tx(
            language,
            'Direct teacher/staff creation is disabled. New teacher or staff accounts must be created via official Sign Up / Create Account.',
            'সরাসরি শিক্ষক/কর্মচারী অ্যাকাউন্ট তৈরি বন্ধ রয়েছে। নতুন শিক্ষক বা কর্মচারী অ্যাকাউন্ট শুধুমাত্র অফিসিয়াল সাইন আপ-এর মাধ্যমে তৈরি করতে হবে।'
          )
        );
        return;
      }
      resetForm();
      setShowForm(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to save staff record', 'শিক্ষক/কর্মচারীর তথ্য সংরক্ষণ করা যায়নি')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleEdit = (m: StaffMember) => {
    // Isolate an independent clone of the selected staff member so edits never mutate another card
    const cloned: StaffMember = { ...m };
    const nextPresent = { ...normalizeStructuredAddress(cloned.presentAddress) };
    const nextSame = Boolean(cloned.sameAsPresentAddress);
    const initHasOther = detectHasOtherGuardian(cloned);
    setEditingId(cloned.id);
    setEditFormCtDraft(getInitialClassTeacherDraftForStaff(cloned));
    setGuardianError('');
    setForm({
      fullName: cloned.fullName,
      fullNameBn: cloned.fullNameBn || '',
      fatherName: cloned.fatherName || '',
      fatherNameBn: cloned.fatherNameBn || '',
      motherName: cloned.motherName || '',
      motherNameBn: cloned.motherNameBn || '',
      hasOtherGuardian: initHasOther,
      guardianName: initHasOther ? cloned.guardianName || '' : '',
      guardianNameBn: initHasOther ? cloned.guardianNameBn || '' : '',
      guardianRelation: initHasOther ? cloned.guardianRelation || '' : '',
      roleType: cloned.roleType,
      nidNumber: cloned.nidNumber || '',
      qualification: cloned.qualification || '',
      assignedClassSubjects: hydrateClassSubjectRows(cloned.assignedClassSubjects),
      bio: cloned.bio || '',
      avatarUrl: cloned.avatarUrl || '',
      signatureDataUrl: cloned.signatureDataUrl || '',
      phoneCode: cloned.phoneCode || '+880',
      phoneNumber: cloned.phoneNumber || '',
      email: cloned.email || '',
      joiningDate: cloned.joiningDate || '',
      monthlySalary: cloned.monthlySalary && cloned.monthlySalary > 0 ? String(cloned.monthlySalary) : '',
      presentAddress: nextPresent,
      permanentAddress: nextSame ? { ...nextPresent } : { ...normalizeStructuredAddress(cloned.permanentAddress) },
      sameAsPresentAddress: nextSame,
      identityDocType: cloned.identityDocType || 'nid',
      identityDoc: cloned.identityDoc ? { ...cloned.identityDoc } : null,
      nidDocuments: Array.isArray(cloned.nidDocuments) ? cloned.nidDocuments.map((d) => ({ ...d })) : [],
      academicCertificates: Array.isArray(cloned.academicCertificates)
        ? cloned.academicCertificates.map((d) => ({ ...d }))
        : [],
      trainingCertificates: Array.isArray(cloned.trainingCertificates)
        ? cloned.trainingCertificates.map((d) => ({ ...d }))
        : [],
    });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-4 pb-28">
      {/* Search + Role Filter + Add Button */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder=""
              className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#F0F2F5] text-sm focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              ['all', 'teacher', 'headteacher', 'assistant_headteacher', 'staff', 'accountant', 'admin'] as const
            ).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  roleFilter === r
                    ? 'bg-[#1877F2] text-white'
                    : 'bg-[#F0F2F5] text-[#65676B] hover:bg-[#E4E6EB]'
                }`}
              >
                {r === 'all'
                  ? tx(language, 'All Personnel', 'সকল সদস্য')
                  : getRoleLabel(r, language)}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-[#65676B]">
            {tx(
              language,
              'New teacher/staff accounts are created via official Sign Up.',
              'নতুন শিক্ষক/কর্মচারী অ্যাকাউন্ট শুধুমাত্র অফিসিয়াল সাইন আপ-এর মাধ্যমে তৈরি হয়।'
            )}
          </span>
        </div>
      </div>

      {/* Edit Staff Form (Direct teacher/staff creation disabled) */}
      {showForm && Boolean(editingId) && canManage && (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#050505]">
              {tx(language, 'Edit Teacher / Staff Profile', 'শিক্ষক / কর্মচারীর প্রোফাইল সম্পাদনা')}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="text-xs font-semibold text-[#65676B]"
            >
              {tx(language, 'Cancel', 'বাতিল')}
            </button>
          </div>

          {/* Profile Photo Picker */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[#F7F8FA] border border-[#E4E6EB]">
            {form.avatarUrl ? (
              <img
                src={form.avatarUrl}
                alt={form.fullName || 'Profile'}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-[#CED0D4] shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center font-bold text-lg shrink-0">
                {(form.fullName || form.fullNameBn || 'T').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              <label className="relative min-h-[36px] px-3 rounded-lg bg-white border border-[#CED0D4] hover:bg-[#F0F2F5] text-xs font-semibold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer">
                {processingPhoto ? (
                  <Loader2 className="w-3.5 h-3.5 text-[#1877F2] animate-spin" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5 text-[#1877F2]" />
                )}
                <span>
                  {processingPhoto
                    ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ হচ্ছে...')
                    : form.avatarUrl
                      ? tx(language, 'Change Photo', 'ছবি পরিবর্তন করুন')
                      : tx(language, 'Upload Photo', 'ছবি আপলোড করুন')}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={processingPhoto}
                  onChange={handlePhotoUpload}
                  className="sr-only"
                />
              </label>
              <label className="relative min-h-[36px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-semibold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer">
                <Camera className="w-3.5 h-3.5 text-[#65676B]" />
                <span>{tx(language, 'Camera', 'ক্যামেরা')}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="user"
                  disabled={processingPhoto}
                  onChange={handlePhotoUpload}
                  className="sr-only"
                />
              </label>
              {form.avatarUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setForm((p) => ({ ...p, avatarUrl: '' }));
                    setPhotoError('');
                  }}
                  className="text-xs font-semibold text-[#E41E3F] hover:underline"
                >
                  {tx(language, 'Remove', 'মুছুন')}
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] font-semibold text-[#65676B] -mt-1">
            {tx(language, PROFILE_PHOTO_HELPER_NOTE_EN, PROFILE_PHOTO_HELPER_NOTE_BN)}
          </p>
          {photoError && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 text-[#E41E3F] px-3 py-2 text-xs font-semibold"
            >
              {photoError}
            </div>
          )}

          {/* Bilingual Name — Bangla FIRST, English immediately below */}
          <div className="space-y-2.5">
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, 'Full Name (in Bangla)', 'পূর্ণ নাম (বাংলায়)')}
              </label>
              <input
                type="text"
                placeholder=""
                value={form.fullNameBn}
                onChange={(e) => setForm((p) => ({ ...p, fullNameBn: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, 'Full Name (in English) *', 'পূর্ণ নাম (ইংরেজিতে) *')}
              </label>
              <input
                type="text"
                required
                placeholder=""
                value={form.fullName}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    fullName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                  }))
                }
                onBlur={() => setForm((p) => ({ ...p, fullName: formatTitleCaseName(p.fullName) }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, "Father's Name (in Bangla)", 'পিতার নাম (বাংলায়)')}
              </label>
              <input
                type="text"
                placeholder=""
                value={form.fatherNameBn}
                onChange={(e) => setForm((p) => ({ ...p, fatherNameBn: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, "Father's Name (in English)", 'পিতার নাম (ইংরেজিতে)')}
              </label>
              <input
                type="text"
                placeholder=""
                value={form.fatherName}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    fatherName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                  }))
                }
                onBlur={() => setForm((p) => ({ ...p, fatherName: formatTitleCaseName(p.fatherName) }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>
            <OtherGuardianFields
              idPrefix="staff-page-guardian"
              compact
              checked={form.hasOtherGuardian}
              onCheckedChange={(checked) => {
                setForm((p) => ({
                  ...p,
                  hasOtherGuardian: checked,
                  ...(!checked ? { guardianName: '', guardianNameBn: '', guardianRelation: '' } : {}),
                }));
                if (!checked) setGuardianError('');
              }}
              guardianName={form.guardianName}
              onGuardianNameChange={(val) => {
                setForm((p) => ({ ...p, guardianName: val }));
                if (guardianError) setGuardianError('');
              }}
              guardianNameBn={form.guardianNameBn}
              onGuardianNameBnChange={(val) => setForm((p) => ({ ...p, guardianNameBn: val }))}
              guardianRelation={form.guardianRelation}
              onGuardianRelationChange={(val) => setForm((p) => ({ ...p, guardianRelation: val }))}
              error={guardianError}
            />
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, "Mother's Name (in Bangla)", 'মাতার নাম (বাংলায়)')}
              </label>
              <input
                type="text"
                placeholder=""
                value={form.motherNameBn}
                onChange={(e) => setForm((p) => ({ ...p, motherNameBn: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, "Mother's Name (in English)", 'মাতার নাম (ইংরেজিতে)')}
              </label>
              <input
                type="text"
                placeholder=""
                value={form.motherName}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    motherName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                  }))
                }
                onBlur={() => setForm((p) => ({ ...p, motherName: formatTitleCaseName(p.motherName) }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, 'Role', 'পদবি ধরন')}
              </label>
              <select
                value={form.roleType}
                onChange={(e) =>
                  setForm((p) => ({ ...p, roleType: e.target.value as StaffMember['roleType'] }))
                }
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
              >
                <option value="headteacher">{localizeRole('headteacher', language)}</option>
                <option value="assistant_headteacher">
                  {localizeRole('assistant_headteacher', language)}
                </option>
                <option value="teacher">{localizeRole('teacher', language)}</option>
                <option value="staff">{localizeRole('staff', language)}</option>
                <option value="accountant">{localizeRole('accountant', language)}</option>
                <option value="admin">{localizeRole('admin', language)}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, 'National ID (NID)', 'জাতীয় পরিচয়পত্র (NID)')}
              </label>
              <input
                type="text"
                maxLength={40}
                placeholder=""
                value={form.nidNumber}
                onChange={(e) => setForm((p) => ({ ...p, nidNumber: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, 'Qualification', 'শিক্ষাগত যোগ্যতা')}
              </label>
              <input
                type="text"
                placeholder=""
                value={form.qualification}
                onChange={(e) => setForm((p) => ({ ...p, qualification: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <AssignedClassSubjectsEditor
                rows={form.assignedClassSubjects}
                onChange={(next) => setForm((p) => ({ ...p, assignedClassSubjects: next }))}
                markSystem={markSystem}
                language={language}
                compact
              />
            </div>

            {/* Assign Class Teacher Multi-Select (Headteacher / Admin Only) */}
            {canManage && (
              <div className="sm:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    {tx(
                      language,
                      'Assign Class Teacher (One or More Classes)',
                      'শ্রেণি শিক্ষক নির্ধারণ (এক বা একাধিক শ্রেণি)'
                    )}
                  </label>
                  <span className="text-[11px] font-semibold text-emerald-700">
                    {tx(
                      language,
                      'Grants mark entry, attendance & student permissions + prints on MarkSheets',
                      'নম্বর এন্ট্রি, হাজিরা ও শিক্ষার্থী অনুমতি দেয় এবং মার্কশিটে নাম প্রদর্শিত হয়'
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {CLASS_LIST.map((clsName) => {
                    const isSelected = clsName in editFormCtDraft;
                    const existingAssign = settings.classTeachers?.[clsName];
                    const heldByOther =
                      existingAssign &&
                      existingAssign.staffId &&
                      existingAssign.staffId !== editingId;
                    return (
                      <div
                        key={clsName}
                        className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                          isSelected
                            ? 'bg-white border-emerald-400 shadow-xs'
                            : 'bg-white/70 border-[#E4E6EB]'
                        }`}
                      >
                        <label className="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setEditFormCtDraft((prev) => {
                                const next = { ...prev };
                                if (checked) {
                                  next[clsName] = prev[clsName] ?? '';
                                } else {
                                  delete next[clsName];
                                }
                                return next;
                              });
                            }}
                            className="w-4 h-4 accent-emerald-600 rounded shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[#050505] block">
                              {tx(language, `Class ${clsName}`, `${localizeClassName(clsName, 'bn')} শ্রেণি`)}
                            </span>
                            {heldByOther && !isSelected && (
                              <span className="text-[10px] text-[#65676B] truncate block">
                                {tx(language, 'Current:', 'বর্তমান:')} {existingAssign.name}
                              </span>
                            )}
                          </div>
                        </label>
                        {isSelected && (
                          <select
                            value={editFormCtDraft[clsName] || ''}
                            onChange={(e) =>
                              setEditFormCtDraft((prev) => ({ ...prev, [clsName]: e.target.value }))
                            }
                            aria-label={`Section for ${clsName}`}
                            className="h-7 px-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900"
                          >
                            <option value="">{tx(language, 'All Sec', 'সকল শাখা')}</option>
                            <option value="A">{tx(language, 'Sec A', 'শাখা ক (A)')}</option>
                            <option value="B">{tx(language, 'Sec B', 'শাখা খ (B)')}</option>
                            <option value="C">{tx(language, 'Sec C', 'শাখা গ (C)')}</option>
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, 'Short Bio', 'সংক্ষিপ্ত পরিচিতি')}
              </label>
              <textarea
                rows={2}
                maxLength={500}
                placeholder=""
                value={form.bio}
                onChange={(e) => setForm((p) => ({ ...p, bio: e.target.value }))}
                className="w-full p-3 rounded-xl bg-[#F0F2F5] text-sm resize-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, 'Unique Mobile Number *', 'মোবাইল নম্বর *')}
              </label>
              <div className="flex gap-2">
                <select
                  value={form.phoneCode}
                  onChange={(e) => setForm((p) => ({ ...p, phoneCode: e.target.value }))}
                  className="h-10 px-2.5 rounded-xl bg-[#F0F2F5] text-xs font-bold font-mono-num shrink-0"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  required
                  placeholder=""
                  value={form.phoneNumber}
                  onChange={(e) => setForm((p) => ({ ...p, phoneNumber: e.target.value }))}
                  className="flex-1 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1">
                {tx(language, 'Email Address', 'ইমেইল ঠিকানা')}
              </label>
              <input
                type="email"
                placeholder=""
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#65676B] mb-1 flex items-center justify-between gap-2">
                <span>{tx(language, 'Joining Date (DD-MM-YYYY)', 'যোগদানের তারিখ (দিন-মাস-বছর)')}</span>
                {form.joiningDate && (
                  <span className="font-mono-num text-[11px] font-bold text-[#1877F2]">
                    {formatDateDMYDash(form.joiningDate, language)}
                  </span>
                )}
              </label>
              <input
                type="date"
                value={form.joiningDate}
                onChange={(e) => setForm((p) => ({ ...p, joiningDate: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
              />
            </div>
            {isHeadteacherOnly && (
              <div>
                <label className="block text-xs font-semibold text-[#65676B] mb-1">
                  {tx(language, 'Monthly Salary (৳)', 'মাসিক বেতন (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  placeholder=""
                  value={form.monthlySalary}
                  onChange={(e) => setForm((p) => ({ ...p, monthlySalary: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                />
              </div>
            )}
          </div>

          {/* Cascading Present & Permanent Address */}
          <AddressFieldsGroup
            presentAddress={form.presentAddress}
            permanentAddress={form.permanentAddress}
            sameAsPresent={form.sameAsPresentAddress}
            onChangePresent={(next) => setForm((p) => ({ ...p, presentAddress: next }))}
            onChangePermanent={(next) => setForm((p) => ({ ...p, permanentAddress: next }))}
            onToggleSameAsPresent={(same) => setForm((p) => ({ ...p, sameAsPresentAddress: same }))}
            compact
          />

          {/* Teacher / Staff Digital Signature */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
            <div className="flex items-center gap-2">
              <PenTool className="w-4 h-4 text-[#1877F2]" />
              <p className="text-xs font-extrabold text-slate-800">
                {tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
              </p>
            </div>
            <SignaturePad
              value={form.signatureDataUrl}
              onChange={(sig) => setForm((p) => ({ ...p, signatureDataUrl: sig }))}
            />
          </div>

          {/* NID / Birth Certificate + Academic & Training Certificates */}
          <DocumentUploadSection
            mode="staff"
            identityDocType={form.identityDocType}
            identityDoc={form.identityDoc}
            onChangeIdentityDocType={(t) => setForm((p) => ({ ...p, identityDocType: t }))}
            onChangeIdentityDoc={(doc) => setForm((p) => ({ ...p, identityDoc: doc }))}
            nidDocuments={form.nidDocuments}
            onChangeNidDocuments={(docs) => setForm((p) => ({ ...p, nidDocuments: docs }))}
            academicCertificates={form.academicCertificates}
            trainingCertificates={form.trainingCertificates}
            onChangeAcademicCertificates={(docs) =>
              setForm((p) => ({ ...p, academicCertificates: docs }))
            }
            onChangeTrainingCertificates={(docs) =>
              setForm((p) => ({ ...p, trainingCertificates: docs }))
            }
          />

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[42px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold"
          >
            {busy
              ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
              : editingId
                ? tx(language, 'Update Member', 'সদস্য হালনাগাদ করুন')
                : tx(language, 'Save Member', 'সদস্য সংরক্ষণ করুন')}
          </button>
        </form>
      )}

      {/* Teacher / Headteacher / Staff Cards — Headteacher prominently at top */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center text-sm text-[#65676B]">
            {tx(language, 'No personnel records found.', 'কোনো শিক্ষক বা কর্মচারীর তথ্য পাওয়া যায়নি।')}
          </div>
        ) : (
          visibleStaff.map((m) => {
            const meta = visibleStaffCardMeta.get(m.id);
            const isHeadteacherCard = m.roleType === 'headteacher';
            const isSoleHeadteacher = isHeadteacherCard && activeHeadteacherCount <= 1;
            const displayMobile = formatDisplayMobile(m.normalizedPhone, m.phoneNumber);
            const hasBio = Boolean(m.bio && m.bio.trim());
            const addrLine = formatStructuredAddress(m.presentAddress) || m.address || '';
            const linkedUser = meta?.linkedUser;
            const classTeacherFor = meta?.classTeacherFor || [];
            const classTeacherDetails = meta?.classTeacherDetails || [];
            const combinedClasses = Array.from(
              new Set([...(m.assignedClasses || []), ...classTeacherFor])
            );
            const subjectsList = m.subjects || [];
            const perf = meta?.perf ?? null;
            const attStats = meta?.attStats || { totalDays: 0, presentPercent: 0 };
            const nidDocs = meta?.nidDocs || [];
            const academicDocs = meta?.academicDocs || [];
            const totalDocs = nidDocs.length + academicDocs.length;
            const primaryName = m.fullNameBn || m.fullName || '';
            const secondaryName = m.fullNameBn && m.fullName ? m.fullName : '';
            const staffMatches = getMatchesForEntity(accountMatchPairs, 'staff', m.id);
            const canReviewMatch = effectiveRole === 'headteacher' || effectiveRole === 'admin';
            const telHref = displayMobile ? `tel:${displayMobile.replace(/[^\d+]/g, '')}` : '';

            return (
              <div
                key={m.id}
                onClick={() =>
                  openEntityProfile({
                    kind: 'staff',
                    staffId: m.id,
                    userId: linkedUser?.uid,
                  })
                }
                className={`rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-3 cursor-pointer hover:shadow-md transition-shadow ${
                  staffMatches.length > 0
                    ? 'bg-white border-2 border-amber-300'
                    : isHeadteacherCard
                      ? 'bg-white border-2 border-[#1877F2]/30'
                      : 'bg-white border border-transparent hover:border-[#CED0D4]'
                }`}
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    {/* 1. Profile Picture */}
                    <div className="shrink-0">
                      {m.avatarUrl ? (
                        <img
                          src={m.avatarUrl}
                          alt={primaryName}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className={`w-14 h-14 rounded-2xl object-cover border-2 ${
                            isHeadteacherCard ? 'border-[#1877F2]' : 'border-[#E4E6EB]'
                          }`}
                        />
                      ) : (
                        <div
                          className={`w-14 h-14 rounded-2xl flex items-center justify-center font-extrabold text-xl ${
                            isHeadteacherCard
                              ? 'bg-[#1877F2] text-white'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {(primaryName || 'T').charAt(0).toUpperCase()}
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      {/* 2. Teacher Name (Bangla first, then English, with performance title in brackets) */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-base font-extrabold text-[#050505] hover:text-[#1877F2] leading-snug">
                          {primaryName}
                        </span>
                        {staffMatches.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (canReviewMatch) {
                                openAccountMatchReview(staffMatches[0].pairKey);
                              }
                            }}
                            title={tx(
                              language,
                              'Possible Match Detected — tap to review',
                              'সম্ভাব্য মিল পাওয়া গেছে — পর্যালোচনা করতে ট্যাপ করুন'
                            )}
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 inline-flex items-center gap-1 ${
                              canReviewMatch ? 'hover:bg-amber-200 cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            <AlertTriangle className="w-3 h-3 text-amber-700" />
                            {tx(language, 'Possible Match Detected', 'সম্ভাব্য মিল পাওয়া গেছে')}
                          </button>
                        )}
                        {perf && (
                          <span
                            className={`inline-block text-[11px] font-extrabold px-2 py-0.5 rounded-md ${getPerformanceTierBadgeClass(perf.tier)}`}
                          >
                            {perf.bracketTitle}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md font-mono-num ${
                            attStats.totalDays === 0
                              ? 'bg-slate-100 text-slate-600'
                              : attStats.presentPercent >= 80
                                ? 'bg-emerald-50 text-emerald-700'
                                : attStats.presentPercent >= 60
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {tx(language, 'Present', 'উপস্থিত')}:{' '}
                          {fmtDigits(attStats.presentPercent, language)}%
                        </span>
                        {m.resignationDate && (
                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-mono-num">
                            {tx(language, 'Resigned', 'পদত্যাগ')}: {formatDateDMYDash(m.resignationDate, language)}
                          </span>
                        )}
                      </div>

                      {secondaryName && (
                        <p className="text-xs font-semibold text-[#65676B]">{secondaryName}</p>
                      )}

                      {/* 3. Role + Class Teacher */}
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                            isHeadteacherCard
                              ? 'text-white bg-[#1877F2]'
                              : 'text-[#1877F2] bg-[#E7F3FF]'
                          }`}
                        >
                          {getRoleLabel(m.roleType, language)}
                        </span>
                        {classTeacherDetails.map(({ className: cls, section: sec }) => (
                          <span
                            key={cls}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            {tx(
                              language,
                              `Class Teacher: ${cls}${sec ? ` (${sec})` : ''}`,
                              `শ্রেণি শিক্ষক: ${localizeClassName(cls, 'bn')}${sec ? ` (${sec})` : ''}`
                            )}
                          </span>
                        ))}
                      </div>

                      {/* 6. Mobile Number with direct tel: Call option */}
                      <div className="flex items-center gap-2.5 flex-wrap pt-1">
                        {displayMobile ? (
                          <a
                            href={telHref}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold font-mono-num text-emerald-800 transition-colors"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>{displayMobile}</span>
                            <span className="text-[10px] font-sans font-extrabold uppercase tracking-wide text-emerald-700">
                              · {tx(language, 'Call', 'কল')}
                            </span>
                          </a>
                        ) : (
                          <span className="text-xs text-[#65676B]">
                            {tx(language, 'Mobile: —', 'মোবাইল: —')}
                          </span>
                        )}

                        {m.joiningDate && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F0F2F5] text-[11px] font-bold text-[#050505]">
                            <Calendar className="w-3 h-3 text-[#1877F2] shrink-0" />
                            <span className="text-[#65676B] font-semibold">
                              {tx(language, 'Joined:', 'যোগদান:')}
                            </span>
                            <span className="font-mono-num">
                              {formatDateDMYDash(m.joiningDate, language)}
                            </span>
                          </span>
                        )}

                        {canManage && addrLine && (
                          <span className="text-[11px] text-[#65676B] inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#1877F2] shrink-0" />
                            <span>{addrLine}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-2 flex-wrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        openEntityProfile({
                          kind: 'staff',
                          staffId: m.id,
                          userId: linkedUser?.uid,
                        })
                      }
                      className="min-h-[36px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#1877F2]" />
                      {tx(language, 'Full Profile', 'পূর্ণ প্রোফাইল')}
                    </button>
                    <button
                      type="button"
                      disabled={downloadingQrId === m.id}
                      onClick={() => void handleDownloadQr(m)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {downloadingQrId === m.id
                        ? tx(language, 'Downloading...', 'ডাউনলোড হচ্ছে...')
                        : tx(language, 'Download QR', 'QR ডাউনলোড')}
                    </button>
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => openAssignClassTeacherModal(m)}
                          className="min-h-[36px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                          {tx(language, 'Assign Class Teacher', 'শ্রেণি শিক্ষক নির্ধারণ')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEdit(m)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          {tx(language, 'Edit', 'সম্পাদনা')}
                        </button>
                        {canRequestDelete && !isSoleHeadteacher && (
                          pendingDeleteStaffIds.has(m.id) ? (
                            <span className="min-h-[36px] px-3 rounded-lg bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap">
                              <Trash2 className="w-3.5 h-3.5" />
                              {tx(language, 'Pending Deletion', 'ডিলিট অপেক্ষমাণ')}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(m)}
                              className="min-h-[36px] px-3 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {tx(language, 'Delete', 'মুছুন')}
                            </button>
                          )
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* 4 & 5. Structured Teacher Qualification + Assigned Classes & Subjects Taught */}
                <div className="pt-2.5 border-t border-[#E4E6EB] grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-[#F7F8FA] px-3 py-2">
                    <span className="text-[11px] font-semibold text-[#65676B] flex items-center gap-1">
                      <Award className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                      {tx(language, 'Educational Qualification', 'শিক্ষাগত যোগ্যতা')}
                    </span>
                    <p className="font-bold text-[#050505] mt-0.5">
                      {m.qualification?.trim() || '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F7F8FA] px-3 py-2 sm:col-span-2">
                    <span className="text-[11px] font-semibold text-[#65676B] flex items-center gap-1 mb-1">
                      <BookOpen className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                      {tx(language, 'Assigned Classes & Subjects', 'দায়িত্বপ্রাপ্ত শ্রেণি ও বিষয়সমূহ')}
                    </span>
                    <AssignedClassSubjectsDisplay
                      assignments={
                        m.assignedClassSubjects?.length
                          ? m.assignedClassSubjects
                          : linkedUser?.assignedClassSubjects
                      }
                      fallbackClasses={combinedClasses}
                      fallbackSubjects={subjectsList}
                      language={language}
                    />
                  </div>
                </div>

                {hasBio && (
                  <p className="text-xs text-[#050505]/85 leading-relaxed pt-1">
                    {m.bio}
                  </p>
                )}

                {/* Admin/Headteacher quick view for Signature & Uploaded Categorized Documents */}
                {canManage && (m.signatureDataUrl || totalDocs > 0) && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="pt-2 border-t border-[#E4E6EB] flex items-center gap-2 flex-wrap"
                  >
                    {m.signatureDataUrl && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700">
                        <PenTool className="w-3 h-3 text-[#1877F2]" />
                        {tx(language, 'Signature:', 'স্বাক্ষর:')}
                        <img
                          src={m.signatureDataUrl}
                          alt={tx(language, 'Signature', 'স্বাক্ষর')}
                          loading="lazy"
                          decoding="async"
                          className="h-5 max-w-[72px] object-contain"
                        />
                      </span>
                    )}
                    {nidDocs.map((item) => (
                      <button
                        key={item.doc.id}
                        type="button"
                        onClick={() => setPreviewDoc(item.doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[11px] font-bold text-[#1877F2]"
                      >
                        <FileText className="w-3 h-3" />
                        {language === 'bn' ? item.labelBn : item.labelEn}
                      </button>
                    ))}
                    {academicDocs.map((item) => (
                      <button
                        key={item.doc.id}
                        type="button"
                        onClick={() => setPreviewDoc(item.doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-bold text-emerald-800"
                      >
                        <GraduationCap className="w-3 h-3" />
                        {language === 'bn' ? item.labelBn : item.labelEn}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        {filtered.length > visibleCount && (
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 24)}
              className="min-h-[40px] px-5 rounded-xl bg-white hover:bg-[#F0F2F5] border border-[#CED0D4] text-xs font-bold text-[#1877F2] shadow-xs transition-colors"
            >
              {tx(
                language,
                `Load More (${filtered.length - visibleCount} remaining)`,
                `আরও দেখুন (${fmtDigits(filtered.length - visibleCount, language)} জন বাকি)`
              )}
            </button>
          </div>
        )}
      </div>

      {/* Document Preview Modal */}
      {previewDoc && <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}

      {/* Assign Class Teacher Modal (Headteacher / Admin Only) */}
      {assignCtTarget && canManage && (
        <div
          className="fixed inset-0 z-[75] bg-slate-900/60 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => !savingCt && setAssignCtTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-[#E4E6EB] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2 bg-emerald-50/60">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-[#050505] truncate">
                    {tx(language, 'Assign Class Teacher', 'শ্রেণি শিক্ষক নির্ধারণ')}
                  </h3>
                  <p className="text-xs font-semibold text-[#65676B] truncate">
                    {language === 'bn'
                      ? assignCtTarget.fullNameBn || assignCtTarget.fullName
                      : assignCtTarget.fullName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingCt}
                onClick={() => setAssignCtTarget(null)}
                className="w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center text-[#65676B]"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 max-h-[65dvh] overflow-y-auto">
              <p className="text-xs text-[#65676B] leading-relaxed">
                {tx(
                  language,
                  'Select one or more classes below to assign this teacher as Class Teacher. They will automatically gain Class Teacher permissions (mark entry, attendance, student view/edit) and their name will appear on MarkSheets & Tabulation Sheets.',
                  'এই শিক্ষককে শ্রেণি শিক্ষক হিসেবে নির্ধারণ করতে নিচের এক বা একাধিক শ্রেণি নির্বাচন করুন। এতে তিনি স্বয়ংক্রিয়ভাবে শ্রেণি শিক্ষকের অনুমতি (নম্বর এন্ট্রি, হাজিরা ও শিক্ষার্থী ব্যবস্থাপনা) পাবেন এবং মার্কশিট ও ট্যাবুলেশন শিটে তাঁর নাম যুক্ত হবে।'
                )}
              </p>

              <div className="space-y-2">
                {CLASS_LIST.map((clsName) => {
                  const isSelected = clsName in assignCtDraft;
                  const currentAssign = settings.classTeachers?.[clsName];
                  const heldByOther =
                    currentAssign &&
                    currentAssign.staffId &&
                    currentAssign.staffId !== assignCtTarget.id;

                  return (
                    <div
                      key={clsName}
                      className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-emerald-50/70 border-emerald-400'
                          : 'bg-[#F7F8FA] border-[#E4E6EB] hover:border-[#CED0D4]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setAssignCtDraft((prev) => {
                            const next = { ...prev };
                            if (clsName in next) {
                              delete next[clsName];
                            } else {
                              next[clsName] = '';
                            }
                            return next;
                          });
                        }}
                        className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                      >
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-[#CED0D4]'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <div className="min-w-0">
                          <span className="text-sm font-bold text-[#050505] block">
                            {tx(language, `Class ${clsName}`, `${localizeClassName(clsName, 'bn')} শ্রেণি`)}
                          </span>
                          {heldByOther && (
                            <span className="text-[11px] text-amber-700 font-semibold block truncate">
                              {isSelected
                                ? tx(
                                    language,
                                    `Will replace: ${currentAssign.name}`,
                                    `পরিবর্তিত হবে: ${currentAssign.nameBn || currentAssign.name}`
                                  )
                                : tx(
                                    language,
                                    `Currently assigned to: ${currentAssign.name}`,
                                    `বর্তমান শ্রেণি শিক্ষক: ${currentAssign.nameBn || currentAssign.name}`
                                  )}
                            </span>
                          )}
                        </div>
                      </button>

                      {isSelected && (
                        <select
                          value={assignCtDraft[clsName] || ''}
                          onChange={(e) =>
                            setAssignCtDraft((prev) => ({ ...prev, [clsName]: e.target.value }))
                          }
                          aria-label={`Section for ${clsName}`}
                          className="h-8 px-2.5 rounded-lg bg-white border border-emerald-300 text-xs font-bold text-emerald-900 shrink-0"
                        >
                          <option value="">{tx(language, 'All Sections', 'সকল শাখা')}</option>
                          <option value="A">{tx(language, 'Section A', 'শাখা ক (A)')}</option>
                          <option value="B">{tx(language, 'Section B', 'শাখা খ (B)')}</option>
                          <option value="C">{tx(language, 'Section C', 'শাখা গ (C)')}</option>
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-4 py-3 border-t border-[#E4E6EB] bg-[#F7F8FA] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingCt}
                onClick={() => setAssignCtTarget(null)}
                className="min-h-[38px] px-4 rounded-xl bg-white border border-[#CED0D4] text-xs font-bold text-[#65676B] hover:bg-[#F0F2F5]"
              >
                {tx(language, 'Cancel', 'বাতিল')}
              </button>
              <button
                type="button"
                disabled={savingCt}
                onClick={async () => {
                  if (!assignCtTarget) return;
                  setSavingCt(true);
                  try {
                    const selectedClasses = Object.keys(assignCtDraft);
                    await persistClassTeacherAssignments(assignCtTarget, assignCtDraft);
                    if (selectedClasses.length > 0) {
                      const existingClasses = assignCtTarget.assignedClasses || [];
                      const missing = selectedClasses.filter((c) => !existingClasses.includes(c));
                      if (missing.length > 0) {
                        await updateStaff(assignCtTarget.id, {
                          assignedClasses: Array.from(new Set([...existingClasses, ...missing])),
                        });
                      }
                    }
                    pushToast(
                      'success',
                      selectedClasses.length > 0
                        ? tx(
                            language,
                            `${assignCtTarget.fullName} assigned as Class Teacher (${selectedClasses.join(', ')})`,
                            `${assignCtTarget.fullNameBn || assignCtTarget.fullName}-কে শ্রেণি শিক্ষক নির্ধারণ করা হয়েছে (${selectedClasses.map((c) => localizeClassName(c, 'bn')).join(', ')})`
                          )
                        : tx(
                            language,
                            `Class Teacher assignment cleared for ${assignCtTarget.fullName}`,
                            `${assignCtTarget.fullNameBn || assignCtTarget.fullName}-এর শ্রেণি শিক্ষক দায়িত্ব সরানো হয়েছে`
                          )
                    );
                    setAssignCtTarget(null);
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error
                        ? err.message
                        : tx(language, 'Failed to save Class Teacher assignment', 'শ্রেণি শিক্ষক নির্ধারণ সংরক্ষণ করা যায়নি')
                    );
                  } finally {
                    setSavingCt(false);
                  }
                }}
                className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                {savingCt ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                {savingCt
                  ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                  : tx(language, 'Save Class Teacher', 'সংরক্ষণ করুন')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move to Store Account / Admin Approval Confirmation Modal */}
      {deleteTarget && (() => {
        const canDirectArchiveDelete = effectiveRole === 'headteacher' || effectiveRole === 'admin';
        const targetLabel = `${
          language === 'bn'
            ? deleteTarget.fullNameBn || deleteTarget.fullName
            : deleteTarget.fullName
        } · ${localizeRole(deleteTarget.roleType, language)}`;
        return (
          <ConfirmModal
            open={Boolean(deleteTarget)}
            title={
              canDirectArchiveDelete
                ? tx(language, 'Move Teacher/Staff to Store Account?', 'শিক্ষক/স্টাফকে স্টোর অ্যাকাউন্টে সরাবেন?')
                : tx(
                    language,
                    ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_TEACHER.titleEn,
                    ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_TEACHER.titleBn
                  )
            }
            message={
              canDirectArchiveDelete
                ? tx(
                    language,
                    `Move ${targetLabel} to Menu → Settings → Store Account (status: Deleted)? They will be removed from the active Teachers & Staff list and attendance sheets. You can Restore or Permanently Delete them later inside Store Account.`,
                    `${targetLabel}-কে মেনু → সেটিংস → স্টোর অ্যাকাউন্ট (স্ট্যাটাস: ডিলিটেড)-এ সরিয়ে নেবেন? এতে অ্যাকাউন্টটি সক্রিয় তালিকা ও হাজিরা থেকে বাদ যাবে। পরে স্টোর অ্যাকাউন্ট থেকে পুনরুদ্ধার বা স্থায়ীভাবে মুছে ফেলা যাবে।`
                  )
                : `${getAdminApprovalAlertMessage('DELETE_TEACHER', language)} (${targetLabel})`
            }
            confirmLabel={
              canDirectArchiveDelete
                ? tx(language, 'Move to Store Account', 'স্টোর অ্যাকাউন্টে সরান')
                : tx(
                    language,
                    ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_TEACHER.confirmEn,
                    ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_TEACHER.confirmBn
                  )
            }
            destructive
            busy={busy}
            onCancel={() => !busy && setDeleteTarget(null)}
            onConfirm={async () => {
              if (!deleteTarget) return;
              setBusy(true);
              try {
                if (canDirectArchiveDelete) {
                  await archiveStaffToStore(deleteTarget);
                } else {
                  const roleLabel = localizeRole(deleteTarget.roleType, language);
                  const details =
                    language === 'bn'
                      ? `টিচার/স্টাফ: ${deleteTarget.fullNameBn || deleteTarget.fullName} · ${roleLabel} (ID: ${deleteTarget.id})`
                      : `Teacher/Staff: ${deleteTarget.fullName} · ${roleLabel} (ID: ${deleteTarget.id})`;
                  await submitAdminApprovalRequest({
                    actionType: 'DELETE_TEACHER',
                    targetId: deleteTarget.id,
                    details,
                    payload: {
                      kind: 'DELETE_TEACHER',
                      staffId: deleteTarget.id,
                      fullName: deleteTarget.fullName,
                    },
                  });
                }
                setDeleteTarget(null);
              } catch (err) {
                pushToast(
                  'error',
                  err instanceof Error
                    ? err.message
                    : tx(language, 'Unable to archive staff account', 'স্টাফ অ্যাকাউন্ট সংরক্ষণ করা যায়নি')
                );
              } finally {
                setBusy(false);
              }
            }}
          />
        );
      })()}
    </div>
  );
};
