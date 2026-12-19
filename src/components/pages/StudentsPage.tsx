import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  GraduationCap,
  ImagePlus,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasAddressData,
  normalizeStructuredAddress,
} from '../../lib/bdLocations';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import {
  ADMIN_APPROVAL_ALERT_MESSAGES,
  buildStudentProfileEditDiff,
  canClassTeacherEditClass,
  getAdminApprovalAlertMessage,
  type AdminApprovalEditStudentProfilePayload,
} from '../../lib/adminApproval';
import { collectPersonNidDocuments, computePersonAttendanceStats } from '../../lib/performance';
import { buildStudentQrDownloadEntity, downloadEntityQrPng } from '../../lib/qrDownload';
import {
  compareRollAsc,
  extractEducationYear,
  formatTitleCaseName,
  getEducationYearOptions,
  isImageFileCandidate,
  isStudentEnrolledInYear,
  matchesPhoneSearchQuery,
  normalizeClassNameKey,
  optimizeProfilePhotoFile,
  PROFILE_PHOTO_HELPER_NOTE_BN,
  PROFILE_PHOTO_HELPER_NOTE_EN,
  resolveClassFeeStructure,
} from '../../lib/utils';
import {
  CLASS_LIST,
  COUNTRY_CODES,
  GRADUATED_CLASS_LABEL,
  type IdentityDocType,
  type StructuredAddress,
  type StudentRecord,
  type UploadedDocumentFile,
} from '../../types';
import { AddressFieldsGroup } from '../AddressFieldsGroup';
import { ConfirmModal } from '../ConfirmModal';
import { DocumentPreviewModal, DocumentUploadSection } from '../DocumentUploadSection';
import { detectHasOtherGuardian, OtherGuardianFields } from '../OtherGuardianFields';
import { SiblingBadge, SiblingsInSchoolCard } from '../SiblingsInfoCard';
import { findExistingSiblingsByPhone, findSiblingsForStudent } from '../../lib/siblings';
import { getMatchesForEntity } from '../../lib/accountMatchDetector';
import { useDebouncedValue } from '../../lib/useDebouncedValue';

interface StudentsPageProps {
  initialClassFilter?: string | null;
  initialClassNonce?: number;
}

export const StudentsPage: React.FC<StudentsPageProps> = ({
  initialClassFilter,
  initialClassNonce,
}) => {
  const {
    effectiveRole,
    currentProfile,
    language,
    settings,
    students,
    admissions,
    staff,
    attendance,
    leaves,
    adminApprovalRequests,
    updateStudent,
    restoreHiddenClassStudents,
    addStudentExtraDue,
    submitAdminApprovalRequest,
    approveAdminApprovalRequest,
    rejectAdminApprovalRequest,
    pushToast,
    openEntityProfile,
    accountMatchPairs,
    openAccountMatchReview,
  } = useSchool();

  const pendingDeleteStudentIds = useMemo(
    () =>
      new Set(
        adminApprovalRequests
          .filter((r) => r.type === 'DELETE_STUDENT' && r.status === 'PENDING')
          .map((r) => r.targetId)
      ),
    [adminApprovalRequests]
  );

  const pendingStudentEditRequests = useMemo(
    () =>
      adminApprovalRequests.filter(
        (r) => r.type === 'EDIT_STUDENT_PROFILE' && r.status === 'PENDING'
      ),
    [adminApprovalRequests]
  );

  const pendingEditStudentIds = useMemo(
    () => new Set(pendingStudentEditRequests.map((r) => r.targetId)),
    [pendingStudentEditRequests]
  );

  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  const [classFilter, setClassFilter] = useState<string>(
    initialClassFilter && CLASS_LIST.includes(initialClassFilter as (typeof CLASS_LIST)[number])
      ? initialClassFilter
      : CLASS_LIST[0]
  );

  React.useEffect(() => {
    if (
      initialClassFilter &&
      CLASS_LIST.includes(initialClassFilter as (typeof CLASS_LIST)[number])
    ) {
      setClassFilter(initialClassFilter);
    }
  }, [initialClassFilter, initialClassNonce]);

  const defaultYear = useMemo(
    () => extractEducationYear(settings.academicSession) || '2026',
    [settings.academicSession]
  );
  const yearOptions = useMemo(
    () =>
      getEducationYearOptions(
        settings.academicSession,
        settings.feeStructure,
        students.map((s) => s.session || s.admissionYear)
      ),
    [settings.academicSession, settings.feeStructure, students]
  );
  const [yearFilter, setYearFilter] = useState<string>(defaultYear);
  const [searchText, setSearchText] = useState('');
  const debouncedSearchText = useDebouncedValue(searchText, 250);
  const [visibleCount, setVisibleCount] = useState(24);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudentRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [downloadingQrId, setDownloadingQrId] = useState<string | null>(null);
  const [statusViewMode, setStatusViewMode] = useState<'active' | 'pending_hidden' | 'all'>('active');
  const [checkingHidden, setCheckingHidden] = useState(false);
  const [restoreSummary, setRestoreSummary] = useState<string>('');
  const photoGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const photoCameraInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState({
    fullName: '',
    fullNameBn: '',
    fatherName: '',
    fatherNameBn: '',
    motherName: '',
    motherNameBn: '',
    className: CLASS_LIST[0] as string,
    section: 'A',
    rollNumber: '',
    session: settings.academicSession,
    hasOtherGuardian: false,
    guardianName: '',
    guardianNameBn: '',
    guardianRelation: '',
    phoneCode: '+880',
    phoneNumber: '',
    address: '',
    presentAddress: createEmptyAddress() as StructuredAddress,
    permanentAddress: createEmptyAddress() as StructuredAddress,
    sameAsPresentAddress: false,
    avatarUrl: '',
    identityDocType: 'birth_certificate' as IdentityDocType,
    identityDoc: null as UploadedDocumentFile | null,
    fatherNidDoc: null as UploadedDocumentFile | null,
    motherNidDoc: null as UploadedDocumentFile | null,
    nidDocuments: [] as UploadedDocumentFile[],
    bloodGroup: '',
    dateOfBirth: '',
    gender: 'Male',
    dafEnabled: false,
    customAdmissionFee: '',
    dmfEnabled: false,
    customMonthlyFee: '',
    previousDueAmount: '',
    previousDueNote: '',
  });
  const [guardianError, setGuardianError] = useState('');

  const canDirectEdit = ['headteacher', 'admin'].includes(effectiveRole);
  const canDelete = effectiveRole === 'headteacher';
  const canManageCustomFee = ['headteacher', 'admin'].includes(effectiveRole);
  const isTeacherApprovalEditMode = effectiveRole === 'teacher' && Boolean(editingId);

  const canClassTeacherEditStudent = (stu: StudentRecord) =>
    effectiveRole === 'teacher' &&
    canClassTeacherEditClass(stu.className, currentProfile, staff, settings);

  const openEditForm = (stu: StudentRecord) => {
    const initialHasOther = detectHasOtherGuardian({
      guardianType: stu.guardianType,
      guardianName: stu.guardianName,
      guardianNameBn: stu.guardianNameBn,
      fatherName: stu.fatherName,
    });
    const normPresent = normalizeStructuredAddress(stu.presentAddress);
    const sameAddr = Boolean(stu.sameAsPresentAddress);
    const normPerm = sameAddr ? normPresent : normalizeStructuredAddress(stu.permanentAddress);
    setEditingId(stu.id);
    setForm({
      fullName: stu.fullName || '',
      fullNameBn: stu.fullNameBn || '',
      fatherName: stu.fatherName || '',
      fatherNameBn: stu.fatherNameBn || '',
      motherName: stu.motherName || '',
      motherNameBn: stu.motherNameBn || '',
      className: stu.className || CLASS_LIST[0],
      section: stu.section || 'A',
      rollNumber: stu.rollNumber || '',
      session: stu.session || defaultYear,
      hasOtherGuardian: initialHasOther,
      guardianName: initialHasOther ? stu.guardianName || '' : '',
      guardianNameBn: initialHasOther ? stu.guardianNameBn || '' : '',
      guardianRelation: initialHasOther ? stu.guardianRelation || '' : '',
      phoneCode: stu.phoneCode || '+880',
      phoneNumber: stu.phoneNumber || '',
      address: stu.address || '',
      presentAddress: normPresent,
      permanentAddress: normPerm,
      sameAsPresentAddress: sameAddr,
      avatarUrl: stu.avatarUrl || '',
      identityDocType: stu.identityDocType || 'birth_certificate',
      identityDoc: stu.identityDoc || null,
      fatherNidDoc: stu.fatherNidDoc || null,
      motherNidDoc: stu.motherNidDoc || null,
      nidDocuments: stu.nidDocuments || [],
      bloodGroup: stu.bloodGroup || '',
      dateOfBirth: stu.dateOfBirth || '',
      gender: stu.gender || 'Male',
      dafEnabled: stu.customAdmissionFee !== undefined && stu.customAdmissionFee !== null,
      customAdmissionFee:
        stu.customAdmissionFee !== undefined && stu.customAdmissionFee !== null
          ? String(stu.customAdmissionFee)
          : '',
      dmfEnabled: stu.customMonthlyFee !== undefined && stu.customMonthlyFee !== null,
      customMonthlyFee:
        stu.customMonthlyFee !== undefined && stu.customMonthlyFee !== null
          ? String(stu.customMonthlyFee)
          : '',
      previousDueAmount: '',
      previousDueNote: '',
    });
    setGuardianError('');
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const classStatusStats = useMemo(() => {
    const targetClsKey = classFilter === 'All' ? '' : normalizeClassNameKey(classFilter);
    const inClass = students.filter((s) =>
      !targetClsKey ? true : normalizeClassNameKey(s.className) === targetClsKey
    );
    const activeAllYears = inClass.filter((s) => s.status !== 'left' && s.status !== 'alumni');
    const pendingOrHidden = inClass.filter((s) => {
      const st = String(s.status || 'active').trim().toLowerCase();
      return st !== 'active' && st !== 'promoted' && st !== 'left' && st !== 'alumni';
    });
    const archivedOrLeft = inClass.filter((s) => s.status === 'left' || s.status === 'alumni');
    const inSelectedYear = activeAllYears.filter((s) =>
      yearFilter === 'All' ? true : isStudentEnrolledInYear(s, yearFilter, settings.academicSession)
    );
    const otherSessionCount = activeAllYears.length - inSelectedYear.length;
    const pendingAdmissionsForClass = admissions.filter(
      (a) =>
        a.status === 'pending' &&
        (!targetClsKey || normalizeClassNameKey(a.appliedClass) === targetClsKey)
    );
    return {
      totalInClass: inClass.length,
      activeInSelectedYear: inSelectedYear.length,
      pendingOrHiddenCount: pendingOrHidden.length,
      otherSessionCount,
      archivedOrLeftCount: archivedOrLeft.length,
      pendingAdmissionsCount: pendingAdmissionsForClass.length,
    };
  }, [admissions, classFilter, settings.academicSession, students, yearFilter]);

  const filteredStudents = useMemo(() => {
    const q = debouncedSearchText.trim().toLowerCase();
    const targetClsKey = classFilter === 'All' ? '' : normalizeClassNameKey(classFilter);
    const classOrder = (cls: string) => {
      const idx = CLASS_LIST.findIndex(
        (c) => normalizeClassNameKey(c) === normalizeClassNameKey(cls)
      );
      return idx >= 0 ? idx : CLASS_LIST.length + 1;
    };
    return students
      .filter((s) => {
        if (statusViewMode === 'all') return true;
        if (statusViewMode === 'pending_hidden') {
          const st = String(s.status || 'active').trim().toLowerCase();
          const isPendingHidden = st !== 'active' && st !== 'promoted';
          const isOtherYear =
            yearFilter !== 'All' &&
            !isStudentEnrolledInYear(s, yearFilter, settings.academicSession);
          return isPendingHidden || isOtherYear;
        }
        return s.status !== 'left' && s.status !== 'alumni';
      })
      .filter((s) => {
        if (statusViewMode !== 'active' || yearFilter === 'All') return true;
        return isStudentEnrolledInYear(s, yearFilter, settings.academicSession);
      })
      .filter((s) =>
        !targetClsKey ? true : normalizeClassNameKey(s.className) === targetClsKey
      )
      .filter((s) => {
        if (!q) return true;
        if (
          matchesPhoneSearchQuery(
            debouncedSearchText,
            s.normalizedPhone,
            s.phoneNumber,
            s.guardianNormalizedPhone,
            s.guardianPhoneNumber
          )
        ) {
          return true;
        }
        return [
          s.fullName,
          s.fullNameBn,
          s.fatherName,
          s.fatherNameBn,
          s.motherName,
          s.motherNameBn,
          s.rollNumber,
          s.guardianName,
          s.normalizedPhone,
          s.className,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      })
      .sort(
        (a, b) =>
          classOrder(a.className) - classOrder(b.className) ||
          compareRollAsc(a.rollNumber, b.rollNumber)
      );
  }, [classFilter, debouncedSearchText, settings.academicSession, statusViewMode, students, yearFilter]);

  const handleRestoreHiddenStudents = async () => {
    setCheckingHidden(true);
    setRestoreSummary('');
    try {
      const targetSession = yearFilter === 'All' ? defaultYear : yearFilter;
      const res = await restoreHiddenClassStudents(classFilter, targetSession);
      const parts: string[] = [];
      if (res.restoredCount > 0) {
        parts.push(
          tx(
            language,
            `Restored ${res.restoredCount} missing account(s)`,
            `${fmtDigits(res.restoredCount, language)}টি লুকানো/হারানো শিক্ষার্থী পুনরুদ্ধার হয়েছে`
          )
        );
      }
      if (res.normalizedSessionCount > 0) {
        parts.push(
          tx(
            language,
            `fixed session on ${res.normalizedSessionCount} record(s)`,
            `${fmtDigits(res.normalizedSessionCount, language)}টির সেশন ঠিক করা হয়েছে`
          )
        );
      }
      if (res.reactivatedCount > 0) {
        parts.push(
          tx(
            language,
            `unhid ${res.reactivatedCount} hidden/pending profile(s)`,
            `${fmtDigits(res.reactivatedCount, language)}টি পেন্ডিং/লুকানো প্রোফাইল সক্রিয় হয়েছে`
          )
        );
      }
      const extras: string[] = [];
      if (res.otherSessionCount > 0) {
        extras.push(
          tx(
            language,
            `${res.otherSessionCount} in other session(s)`,
            `${fmtDigits(res.otherSessionCount, language)} জন অন্য সেশনে`
          )
        );
      }
      if (res.pendingAdmissionsCount > 0) {
        extras.push(
          tx(
            language,
            `${res.pendingAdmissionsCount} pending admission(s)`,
            `${fmtDigits(res.pendingAdmissionsCount, language)}টি ভর্তি অনুমোদন অপেক্ষমাণ`
          )
        );
      }
      if (res.archivedCount > 0) {
        extras.push(
          tx(
            language,
            `${res.archivedCount} left/archived`,
            `${fmtDigits(res.archivedCount, language)} জন বিদায়ী/আর্কাইভ`
          )
        );
      }
      const baseSummary =
        parts.length > 0
          ? `${parts.join(', ')}. ${localizeClassName(classFilter, language)} (${fmtDigits(targetSession, language)}): ${fmtDigits(res.totalVisibleInSession, language)} ${tx(language, 'active students visible.', 'জন সক্রিয় শিক্ষার্থী দৃশ্যমান।')}`
          : tx(
              language,
              `Checked all ${classFilter} records: ${res.totalVisibleInSession} active student(s) visible in Session ${targetSession}.${extras.length ? ` (${extras.join(' · ')})` : ''}`,
              `${localizeClassName(classFilter, language)} শ্রেণির সব রেকর্ড যাচাই সম্পন্ন: সেশন ${fmtDigits(targetSession, language)}-এ ${fmtDigits(res.totalVisibleInSession, language)} জন সক্রিয় শিক্ষার্থী দৃশ্যমান।${extras.length ? ` (${extras.join(' · ')})` : ''}`
            );
      setRestoreSummary(baseSummary);
      setStatusViewMode('active');
      pushToast('success', baseSummary);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to check hidden student records', 'শিক্ষার্থীর রেকর্ড যাচাই করা যায়নি');
      pushToast('error', msg);
    } finally {
      setCheckingHidden(false);
    }
  };

  React.useEffect(() => {
    setVisibleCount(24);
    setRestoreSummary('');
  }, [classFilter, yearFilter, debouncedSearchText, statusViewMode]);

  const visibleStudents = useMemo(
    () => filteredStudents.slice(0, visibleCount),
    [filteredStudents, visibleCount]
  );

  const visibleStudentCardMeta = useMemo(() => {
    const map = new Map<
      string,
      {
        addrSummary: string;
        nidDocs: ReturnType<typeof collectPersonNidDocuments>;
        attStats: ReturnType<typeof computePersonAttendanceStats>;
        studentSiblings: ReturnType<typeof findSiblingsForStudent>;
      }
    >();
    for (const s of visibleStudents) {
      map.set(s.id, {
        addrSummary: formatStructuredAddress(s.presentAddress) || s.address || '',
        nidDocs: collectPersonNidDocuments(s),
        attStats: computePersonAttendanceStats(attendance, leaves, 'student', [s.id]),
        studentSiblings: findSiblingsForStudent(s, students),
      });
    }
    return map;
  }, [attendance, leaves, students, visibleStudents]);

  const resetForm = () => {
    setEditingId(null);
    setForm({
      fullName: '',
      fullNameBn: '',
      fatherName: '',
      fatherNameBn: '',
      motherName: '',
      motherNameBn: '',
      className: CLASS_LIST.includes(classFilter as (typeof CLASS_LIST)[number])
        ? classFilter
        : CLASS_LIST[0],
      section: 'A',
      rollNumber: '',
      session: yearFilter === 'All' ? defaultYear : yearFilter,
      hasOtherGuardian: false,
      guardianName: '',
      guardianNameBn: '',
      guardianRelation: '',
      phoneCode: '+880',
      phoneNumber: '',
      address: '',
      presentAddress: createEmptyAddress(),
      permanentAddress: createEmptyAddress(),
      sameAsPresentAddress: false,
      avatarUrl: '',
      identityDocType: 'birth_certificate',
      identityDoc: null,
      fatherNidDoc: null,
      motherNidDoc: null,
      nidDocuments: [],
      bloodGroup: '',
      dateOfBirth: '',
      gender: 'Male',
      dafEnabled: false,
      customAdmissionFee: '',
      dmfEnabled: false,
      customMonthlyFee: '',
      previousDueAmount: '',
      previousDueNote: '',
    });
    setGuardianError('');
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    setPhotoError('');
    if (!isImageFileCandidate(file)) {
      const msg = tx(
        language,
        'Photo rejected: Unsupported file format. Please choose an image from your gallery or camera.',
        'ছবি গৃহীত হয়নি: ফরম্যাট সমর্থিত নয়। অনুগ্রহ করে গ্যালারি বা ক্যামেরা থেকে সঠিক ছবি নির্বাচন করুন।'
      );
      setPhotoError(msg);
      pushToast('error', msg);
      inputEl.value = '';
      return;
    }
    setProcessingPhoto(true);
    try {
      const optimized = await optimizeProfilePhotoFile(file);
      // Show immediate preview in form state
      setForm((p) => ({ ...p, avatarUrl: optimized }));
      if (editingId && canDirectEdit) {
        // Persist compressed 300x300 JPEG immediately (localStorage + IndexedDB fallback + backend)
        await updateStudent(editingId, { avatarUrl: optimized });
      } else {
        pushToast(
          'success',
          tx(
            language,
            'Profile photo updated (click Submit to send changes for approval).',
            'প্রোফাইল ছবি আপডেট হয়েছে (অনুমোদনের জন্য ফর্মটি সাবমিট করুন)।'
          )
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(
              language,
              'Unable to process or save profile photo. Please choose another image.',
              'ছবি প্রক্রিয়াকরণ বা সংরক্ষণ করা যায়নি। অনুগ্রহ করে অন্য একটি ছবি নির্বাচন করুন।'
            );
      setPhotoError(msg);
      pushToast('error', msg);
    } finally {
      setProcessingPhoto(false);
      inputEl.value = '';
    }
  };

  const handleDownloadQr = async (student: StudentRecord) => {
    setDownloadingQrId(student.id);
    try {
      await downloadEntityQrPng(buildStudentQrDownloadEntity(student), settings, language);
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
    const normalizedFullName = formatTitleCaseName(form.fullName);
    const normalizedFatherName = formatTitleCaseName(form.fatherName);
    const normalizedMotherName = formatTitleCaseName(form.motherName);
    const normalizedOtherGuardian = form.hasOtherGuardian
      ? formatTitleCaseName(form.guardianName)
      : '';
    if (form.hasOtherGuardian && !normalizedOtherGuardian) {
      const msg = "Please enter the Other Guardian's name";
      setGuardianError(msg);
      pushToast('error', msg);
      return;
    }

    setBusy(true);
    const resolvedPermanent = form.sameAsPresentAddress
      ? form.presentAddress
      : form.permanentAddress;
    const formattedAddress = formatStructuredAddress(form.presentAddress) || form.address;
    const {
      hasOtherGuardian,
      dafEnabled,
      customAdmissionFee: customAdmRaw,
      dmfEnabled,
      customMonthlyFee: customMonthlyRaw,
      previousDueAmount: previousDueAmountRaw,
      previousDueNote: previousDueNoteRaw,
      ...restForm
    } = form;

    const trimmedAdm = String(customAdmRaw ?? '').trim();
    const parsedCustomAdmFee =
      dafEnabled && trimmedAdm !== ''
        ? Math.max(0, Math.min(1000000, Math.round(Number(trimmedAdm) || 0)))
        : null;

    const trimmedMonthly = String(customMonthlyRaw ?? '').trim();
    const parsedCustomMonthlyFee =
      dmfEnabled && trimmedMonthly !== ''
        ? Math.max(0, Math.min(1000000, Math.round(Number(trimmedMonthly) || 0)))
        : null;

    const parsedPreviousDue = Math.max(
      0,
      Math.min(1000000, Math.round(Number(String(previousDueAmountRaw ?? '').trim()) || 0))
    );
    const cleanedPreviousDueNote =
      String(previousDueNoteRaw ?? '').trim() || 'Previous / Custom Due Fee';

    const existingStudent = editingId ? students.find((x) => x.id === editingId) : null;
    const targetYr = extractEducationYear(form.session || settings.academicSession);

    const normalizedGuardianName = hasOtherGuardian
      ? normalizedOtherGuardian
      : normalizedFatherName || normalizedFullName;

    const initialExtraDues =
      !editingId && canManageCustomFee && parsedPreviousDue > 0
        ? [
            {
              id: `due_${Date.now().toString(36)}`,
              amount: parsedPreviousDue,
              note: cleanedPreviousDueNote.slice(0, 160),
              educationYear: targetYr,
              addedAt: new Date().toISOString(),
            },
          ]
        : undefined;

    const payload = {
      ...restForm,
      fullName: normalizedFullName,
      fatherName: normalizedFatherName,
      motherName: normalizedMotherName,
      guardianName: normalizedGuardianName,
      guardianNameBn: hasOtherGuardian ? form.guardianNameBn.trim() : '',
      guardianType: (hasOtherGuardian ? 'other' : '') as '' | 'other',
      guardianRelation: hasOtherGuardian ? form.guardianRelation.trim() : '',
      address: formattedAddress,
      presentAddress: hasAddressData(form.presentAddress) ? form.presentAddress : undefined,
      permanentAddress: hasAddressData(resolvedPermanent) ? resolvedPermanent : undefined,
      admissionType: existingStudent?.admissionType || 'new_admission',
      admissionYear: existingStudent?.admissionYear || targetYr,
      includeAdmissionFee: existingStudent ? existingStudent.includeAdmissionFee ?? true : true,
      ...(initialExtraDues ? { extraDues: initialExtraDues } : {}),
      ...(canManageCustomFee
        ? {
            dafEnabled: parsedCustomAdmFee !== null,
            customAdmissionFee: parsedCustomAdmFee,
            dmfEnabled: parsedCustomMonthlyFee !== null,
            customMonthlyFee: parsedCustomMonthlyFee,
          }
        : {}),
    };
    try {
      if (editingId) {
        if (effectiveRole === 'teacher') {
          if (!existingStudent || !canClassTeacherEditStudent(existingStudent)) {
            throw new Error(
              tx(
                language,
                'Only the assigned Class Teacher can submit profile edits for students in this class.',
                'শুধুমাত্র নির্ধারিত শ্রেণি শিক্ষক তাঁর শ্রেণির শিক্ষার্থীদের প্রোফাইল পরিবর্তনের অনুরোধ পাঠাতে পারবেন।'
              )
            );
          }
          const proposedPatch: Partial<StudentRecord> = {
            fullName: payload.fullName,
            fullNameBn: payload.fullNameBn,
            fatherName: payload.fatherName,
            fatherNameBn: payload.fatherNameBn,
            motherName: payload.motherName,
            motherNameBn: payload.motherNameBn,
            guardianName: payload.guardianName,
            guardianNameBn: payload.guardianNameBn,
            guardianType: payload.guardianType,
            guardianRelation: payload.guardianRelation,
            className: existingStudent.className,
            section: payload.section,
            rollNumber: payload.rollNumber,
            session: payload.session,
            phoneCode: payload.phoneCode,
            phoneNumber: payload.phoneNumber,
            address: payload.address,
            presentAddress: payload.presentAddress,
            permanentAddress: payload.permanentAddress,
            sameAsPresentAddress: payload.sameAsPresentAddress,
            avatarUrl: payload.avatarUrl,
            identityDocType: payload.identityDocType,
            identityDoc: payload.identityDoc,
            fatherNidDoc: payload.fatherNidDoc,
            motherNidDoc: payload.motherNidDoc,
            nidDocuments: payload.nidDocuments,
            bloodGroup: payload.bloodGroup,
            dateOfBirth: payload.dateOfBirth,
            gender: payload.gender,
          };
          const { changedFields, previousSnapshot, proposedPatch: cleanPatch } =
            buildStudentProfileEditDiff(existingStudent, proposedPatch);
          if (changedFields.length === 0) {
            pushToast(
              'info',
              tx(language, 'No changes were made to this student profile.', 'প্রোফাইলে কোনো পরিবর্তন পাওয়া যায়নি।')
            );
            setBusy(false);
            return;
          }
          const fieldSummary = changedFields
            .slice(0, 4)
            .map((c) => (language === 'bn' ? c.labelBn : c.label))
            .join(', ');
          const details =
            language === 'bn'
              ? `শিক্ষার্থী: ${existingStudent.fullNameBn || existingStudent.fullName} · ${localizeClassName(existingStudent.className, 'bn')} · রোল ${fmtDigits(existingStudent.rollNumber, 'bn')} — পরিবর্তিত তথ্য (${fmtDigits(changedFields.length, 'bn')}টি): ${fieldSummary}${changedFields.length > 4 ? '...' : ''}`
              : `Student: ${existingStudent.fullName} · ${existingStudent.className} · Roll ${existingStudent.rollNumber} — ${changedFields.length} field(s) requested: ${fieldSummary}${changedFields.length > 4 ? '...' : ''}`;
          await submitAdminApprovalRequest({
            actionType: 'EDIT_STUDENT_PROFILE',
            targetId: editingId,
            details,
            payload: {
              kind: 'EDIT_STUDENT_PROFILE',
              studentId: editingId,
              studentName: existingStudent.fullName,
              studentNameBn: existingStudent.fullNameBn,
              className: existingStudent.className,
              rollNumber: existingStudent.rollNumber,
              previousSnapshot,
              proposedPatch: cleanPatch,
              changedFields,
            },
          });
        } else {
          await updateStudent(editingId, payload);
          if (canManageCustomFee && parsedPreviousDue > 0) {
            await addStudentExtraDue(editingId, {
              amount: parsedPreviousDue,
              note: cleanedPreviousDueNote,
              educationYear: targetYr,
            });
          }
        }
      } else {
        pushToast(
          'error',
          tx(
            language,
            'Direct student creation is disabled. Please use Sign Up / Create Account or submit an Admission Form for Headteacher approval.',
            'সরাসরি শিক্ষার্থী অ্যাকাউন্ট তৈরি বন্ধ রয়েছে। নতুন শিক্ষার্থীর জন্য অনুগ্রহ করে সাইন আপ অথবা ভর্তি ফরম (প্রধান শিক্ষকের অনুমোদনসহ) ব্যবহার করুন।'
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
          : tx(language, 'Unable to save student', 'শিক্ষার্থীর তথ্য সংরক্ষণ করা যায়নি')
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-28">
          {/* Headteacher Only: Pending Class Teacher Student Profile Edit Approvals */}
          {effectiveRole === 'headteacher' && pendingStudentEditRequests.length > 0 && (
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border-2 border-amber-300 overflow-hidden">
              <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-amber-700 shrink-0" />
                  <div>
                    <h3 className="text-sm font-extrabold text-amber-950">
                      {tx(
                        language,
                        'Pending Student Profile Edit Approvals (Headteacher)',
                        'শিক্ষার্থীর প্রোফাইল পরিবর্তন অনুমোদন অপেক্ষমাণ (প্রধান শিক্ষক)'
                      )}
                    </h3>
                    <p className="text-[11px] text-amber-900">
                      {tx(
                        language,
                        'Existing student profiles stay unchanged until you click Approve.',
                        'আপনি অনুমোদন না করা পর্যন্ত শিক্ষার্থীর বর্তমান তথ্য অপরিবর্তিত থাকবে।'
                      )}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-950 text-xs font-extrabold font-mono-num">
                  {fmtDigits(pendingStudentEditRequests.length, language)}{' '}
                  {tx(language, 'Pending', 'অপেক্ষমাণ')}
                </span>
              </div>
              <div className="divide-y divide-[#E4E6EB]">
                {pendingStudentEditRequests.map((req) => {
                  const p =
                    req.payload && req.payload.kind === 'EDIT_STUDENT_PROFILE'
                      ? (req.payload as AdminApprovalEditStudentProfilePayload)
                      : null;
                  const isItemBusy = reviewBusyId === req.id;
                  return (
                    <div key={req.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <p className="text-sm font-extrabold text-[#050505]">
                            {p ? `${p.studentNameBn || p.studentName}` : req.details}
                            {p && (
                              <span className="text-xs font-bold text-[#1877F2] ml-2">
                                {localizeClassName(p.className, language)} ·{' '}
                                {tx(language, 'Roll', 'রোল')}{' '}
                                {fmtDigits(p.rollNumber || '-', language)}
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-[#65676B]">
                            {tx(language, 'Requested by Class Teacher:', 'অনুরোধকারী শ্রেণি শিক্ষক:')}{' '}
                            <span className="font-bold text-[#050505]">{req.requestedBy}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isItemBusy}
                            onClick={async () => {
                              setReviewBusyId(req.id);
                              try {
                                await rejectAdminApprovalRequest(req.id);
                              } finally {
                                setReviewBusyId(null);
                              }
                            }}
                            className="min-h-[36px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5 text-[#65676B]" />
                            {tx(language, 'Reject', 'বাতিল')}
                          </button>
                          <button
                            type="button"
                            disabled={isItemBusy}
                            onClick={async () => {
                              setReviewBusyId(req.id);
                              try {
                                await approveAdminApprovalRequest(req.id);
                              } finally {
                                setReviewBusyId(null);
                              }
                            }}
                            className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isItemBusy
                              ? tx(language, 'Applying...', 'প্রয়োগ হচ্ছে...')
                              : tx(language, 'Approve & Apply', 'অনুমোদন ও প্রয়োগ করুন')}
                          </button>
                        </div>
                      </div>
                      {p && p.changedFields.length > 0 && (
                        <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-2.5 space-y-1.5">
                          {p.changedFields.map((ch) => (
                            <div
                              key={ch.field}
                              className="text-xs flex flex-wrap items-baseline gap-1.5"
                            >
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
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Class Dropdown + Search + Add Bar */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              <div className="w-full sm:w-44">
                <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                  {tx(language, 'Education Year / Session', 'শিক্ষাবর্ষ / সেশন')}
                </label>
                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-amber-50 border border-amber-300 text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                >
                  {yearOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {fmtDigits(yr, language)}
                    </option>
                  ))}
                  <option value="All">{tx(language, 'All Years', 'সকল শিক্ষাবর্ষ')}</option>
                </select>
              </div>
              <div className="w-full sm:w-48">
                <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                  {tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
                </label>
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#E7F3FF] border border-[#1877F2]/30 text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                >
                  {CLASS_LIST.map((c) => (
                    <option key={c} value={c}>
                      {localizeClassName(c, language)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder=""
                  className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-xs text-[#65676B] flex-wrap gap-2">
              <span className="font-bold text-[#050505] inline-flex items-center gap-1.5 flex-wrap">
                <GraduationCap className="w-4 h-4 text-[#1877F2]" />
                {localizeClassName(classFilter, language)} ·{' '}
                {yearFilter === 'All'
                  ? tx(language, 'All Years', 'সকল শিক্ষাবর্ষ')
                  : `${tx(language, 'Session', 'সেশন')} ${fmtDigits(yearFilter, language)}`}{' '}
                · {tx(language, 'Sorted by Roll Number', 'রোল ক্রমানুসারে সাজানো')} (
                {fmtDigits(filteredStudents.length, language)})
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                {(classStatusStats.pendingOrHiddenCount > 0 ||
                  classStatusStats.otherSessionCount > 0 ||
                  classStatusStats.archivedOrLeftCount > 0 ||
                  classStatusStats.pendingAdmissionsCount > 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      setStatusViewMode((prev) =>
                        prev === 'active'
                          ? 'all'
                          : prev === 'all'
                            ? 'pending_hidden'
                            : 'active'
                      )
                    }
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold border transition-colors inline-flex items-center gap-1.5 ${
                      statusViewMode !== 'active'
                        ? 'bg-amber-100 border-amber-400 text-amber-950'
                        : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                    {statusViewMode === 'active'
                      ? tx(
                          language,
                          `Hidden / Other (${classStatusStats.pendingOrHiddenCount + classStatusStats.otherSessionCount + classStatusStats.archivedOrLeftCount}${classStatusStats.pendingAdmissionsCount > 0 ? ` · ${classStatusStats.pendingAdmissionsCount} Pending Adm` : ''})`,
                          `লুকানো / অন্যান্য (${fmtDigits(classStatusStats.pendingOrHiddenCount + classStatusStats.otherSessionCount + classStatusStats.archivedOrLeftCount, language)}${classStatusStats.pendingAdmissionsCount > 0 ? ` · ${fmtDigits(classStatusStats.pendingAdmissionsCount, language)} পেন্ডিং ভর্তি` : ''})`
                        )
                      : statusViewMode === 'all'
                        ? tx(language, 'Showing All Statuses (Tap for Hidden Only)', 'সব স্ট্যাটাস দৃশ্যমান (লুকানো দেখতে ট্যাপ করুন)')
                        : tx(language, 'Showing Hidden/Other (Tap for Active)', 'লুকানো/অন্যান্য দৃশ্যমান (সক্রিয় দেখতে ট্যাপ করুন)')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={checkingHidden}
                  onClick={handleRestoreHiddenStudents}
                  className="min-h-[32px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] border border-[#1877F2]/30 text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
                >
                  {checkingHidden ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  {tx(
                    language,
                    `Restore Hidden / Check All ${classFilter} Students`,
                    `লুকানো পুনরুদ্ধার / সব ${localizeClassName(classFilter, language)} শিক্ষার্থী যাচাই`
                  )}
                </button>
              </div>
            </div>
            {restoreSummary && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-900 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  {restoreSummary}
                </span>
                <button
                  type="button"
                  onClick={() => setRestoreSummary('')}
                  className="text-[11px] font-bold text-emerald-700 hover:underline shrink-0"
                >
                  {tx(language, 'Dismiss', 'বন্ধ')}
                </button>
              </div>
            )}
          </div>

          {/* Edit Student Form (Direct student creation disabled) */}
          {showForm && Boolean(editingId) && (canDirectEdit || isTeacherApprovalEditMode) && (
            <form
              onSubmit={handleSubmit}
              className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Edit Student Profile', 'শিক্ষার্থীর প্রোফাইল সম্পাদনা')}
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
              {isTeacherApprovalEditMode && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-950">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <p className="font-semibold leading-relaxed">
                    {tx(
                      language,
                      `Class Teacher Edit Mode: Any additions, updates, or removals you submit will NOT apply immediately. A Pending Approval Request will be sent to Headteacher (${settings.headteacherName || 'Md. Sohel Rana'}), and the student profile remains unchanged until approved.`,
                      `শ্রেণি শিক্ষক সম্পাদনা মোড: আপনার করা কোনো পরিবর্তন, সংযোজন বা মুছে ফেলা সরাসরি কার্যকর হবে না। এটি প্রধান শিক্ষক (${settings.headteacherNameBn || settings.headteacherName || 'মোঃ সোহেল রানা'})-এর অনুমোদনের জন্য পাঠানো হবে এবং অনুমোদনের আগে প্রোফাইল অপরিবর্তিত থাকবে।`
                    )}
                  </p>
                </div>
              )}

              {/* Optional Student Photo */}
              <div className="flex items-center gap-3 p-3 rounded-xl bg-[#F7F8FA] border border-[#E4E6EB]">
                {form.avatarUrl ? (
                  <img
                    src={form.avatarUrl}
                    alt={form.fullName || 'Student'}
                    loading="lazy"
                    decoding="async"
                    className="w-12 h-12 rounded-full object-cover border border-[#CED0D4] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center font-bold text-lg shrink-0">
                    {(form.fullName || form.fullNameBn || 'S').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    ref={photoGalleryInputRef}
                    type="file"
                    accept="image/*"
                    disabled={processingPhoto}
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <input
                    ref={photoCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    disabled={processingPhoto}
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={() => photoGalleryInputRef.current?.click()}
                    className="min-h-[36px] px-3 rounded-lg bg-white border border-[#CED0D4] hover:bg-[#F0F2F5] text-xs font-semibold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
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
                          : tx(language, 'Upload Student Photo', 'শিক্ষার্থীর ছবি আপলোড করুন')}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={() => photoCameraInputRef.current?.click()}
                    className="min-h-[36px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-semibold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#65676B]" />
                    <span>{tx(language, 'Camera', 'ক্যামেরা')}</span>
                  </button>
                  {form.avatarUrl && (
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={async () => {
                        setForm((p) => ({ ...p, avatarUrl: '' }));
                        setPhotoError('');
                        if (editingId && canDirectEdit) {
                          await updateStudent(editingId, { avatarUrl: '' }).catch(() => {});
                        }
                      }}
                      className="text-xs font-semibold text-[#E41E3F] hover:underline disabled:opacity-60"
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

              {/* Bilingual Student Name — Bangla FIRST, English immediately below */}
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Student Full Name (in Bangla)', 'শিক্ষার্থীর পূর্ণ নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={form.fullNameBn}
                    onChange={(e) => setForm((p) => ({ ...p, fullNameBn: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Student Full Name (in English) *', 'শিক্ষার্থীর পূর্ণ নাম (ইংরেজিতে) *')}
                  </label>
                  <input
                    type="text"
                    required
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

              {/* Parents' Names (Bangla First) + Academic & Contact Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, "Father's Name (in Bangla)", 'পিতার নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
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
                  idPrefix="students-page-guardian"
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
                    {tx(language, 'Class', 'শ্রেণি')}
                  </label>
                  <select
                    disabled={isTeacherApprovalEditMode}
                    value={form.className}
                    onChange={(e) => setForm((p) => ({ ...p, className: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold disabled:opacity-60"
                  >
                    {CLASS_LIST.map((c) => (
                      <option key={c} value={c}>
                        {localizeClassName(c, language)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Class Roll Number *', 'শ্রেণি রোল নম্বর *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.rollNumber}
                    onChange={(e) => setForm((p) => ({ ...p, rollNumber: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Section', 'শাখা')}
                  </label>
                  <input
                    type="text"
                    value={form.section}
                    onChange={(e) => setForm((p) => ({ ...p, section: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(
                      language,
                      'Guardian Mobile Number (Siblings Can Share) *',
                      'অভিভাবকের মোবাইল নম্বর (ভাই-বোন একই নম্বর ব্যবহার করতে পারবে) *'
                    )}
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
                      value={form.phoneNumber}
                      onChange={(e) => setForm((p) => ({ ...p, phoneNumber: e.target.value }))}
                      className="flex-1 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                    />
                  </div>
                  {(() => {
                    if (form.phoneNumber.replace(/\D/g, '').length < 7) return null;
                    const matchedSibs = findExistingSiblingsByPhone(
                      {
                        phoneCode: form.phoneCode,
                        phoneNumber: form.phoneNumber,
                        fatherName: form.fatherName,
                        motherName: form.motherName,
                        excludeStudentId: editingId || undefined,
                      },
                      students
                    );
                    if (matchedSibs.length === 0) return null;
                    return (
                      <div className="mt-2">
                        <SiblingsInSchoolCard
                          siblings={matchedSibs}
                          language={language}
                          compact
                          titleOverride={tx(
                            language,
                            'Siblings Found on This Guardian Mobile (ভাই-বোন শনাক্ত)',
                            'এই অভিভাবকের নম্বরে বিদ্যমান ভাই-বোন পাওয়া গেছে'
                          )}
                          noteText={tx(
                            language,
                            'Allowed! This student will receive a separate unique Student ID and be linked as a Sibling (ভাই-বোন) with zero data mixing.',
                            'অনুমোদিত! নতুন শিক্ষার্থীর জন্য আলাদা আইডি তৈরি হবে এবং আপন ভাই-বোন হিসেবে যুক্ত থাকবে—কোনো তথ্য মিশ্রিত হবে না।'
                          )}
                          onOpenSibling={(sib) =>
                            openEntityProfile({ kind: 'student', studentId: sib.id })
                          }
                        />
                      </div>
                    );
                  })()}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Blood Group', 'রক্তের গ্রুপ')}
                  </label>
                  <input
                    type="text"
                    value={form.bloodGroup}
                    onChange={(e) => setForm((p) => ({ ...p, bloodGroup: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Date of Birth', 'জন্ম তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={form.dateOfBirth}
                    onChange={(e) => setForm((p) => ({ ...p, dateOfBirth: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Gender', 'লিঙ্গ')}
                  </label>
                  <select
                    value={form.gender}
                    onChange={(e) => setForm((p) => ({ ...p, gender: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  >
                    <option value="Male">{tx(language, 'Male', 'ছাত্র')}</option>
                    <option value="Female">{tx(language, 'Female', 'ছাত্রী')}</option>
                  </select>
                </div>
              </div>

              {/* Cascading Present & Permanent Address */}
              <AddressFieldsGroup
                presentAddress={form.presentAddress}
                permanentAddress={form.permanentAddress}
                sameAsPresent={form.sameAsPresentAddress}
                onChangePresent={(next) => setForm((p) => ({ ...p, presentAddress: next }))}
                onChangePermanent={(next) => setForm((p) => ({ ...p, permanentAddress: next }))}
                onToggleSameAsPresent={(same) =>
                  setForm((p) => ({ ...p, sameAsPresentAddress: same }))
                }
                compact
              />

              {/* Student Birth Certificate/NID + Father's & Mother's NIDs */}
              <DocumentUploadSection
                mode="student"
                identityDocType={form.identityDocType}
                identityDoc={form.identityDoc}
                onChangeIdentityDocType={(t) => setForm((p) => ({ ...p, identityDocType: t }))}
                onChangeIdentityDoc={(doc) => setForm((p) => ({ ...p, identityDoc: doc }))}
                nidDocuments={form.nidDocuments}
                onChangeNidDocuments={(docs) => setForm((p) => ({ ...p, nidDocuments: docs }))}
                fatherNidDoc={form.fatherNidDoc}
                motherNidDoc={form.motherNidDoc}
                onChangeFatherNidDoc={(doc) => setForm((p) => ({ ...p, fatherNidDoc: doc }))}
                onChangeMotherNidDoc={(doc) => setForm((p) => ({ ...p, motherNidDoc: doc }))}
              />

              {/* Admin & Headteacher Only: Fee Structure with DAF & DMF Discount Checkboxes */}
              {canManageCustomFee && (() => {
                const clsFee = resolveClassFeeStructure(
                  settings,
                  form.session || settings.academicSession,
                  form.className
                );
                const effAdm =
                  form.dafEnabled && form.customAdmissionFee.trim() !== ''
                    ? Math.max(0, Math.round(Number(form.customAdmissionFee) || 0))
                    : clsFee.admissionFee;
                const effMonthly =
                  form.dmfEnabled && form.customMonthlyFee.trim() !== ''
                    ? Math.max(0, Math.round(Number(form.customMonthlyFee) || 0))
                    : clsFee.monthlyFee;
                const totalExam =
                  clsFee.examFees.first_terminal +
                  clsFee.examFees.second_terminal +
                  clsFee.examFees.pre_test +
                  clsFee.examFees.annual;
                return (
                  <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-xs font-extrabold text-purple-900">
                        {tx(
                          language,
                          `Class ${form.className} Fee Structure & DAF / DMF Discounts`,
                          `শ্রেণি ${localizeClassName(form.className, 'bn')} ফি কাঠামো ও DAF / DMF ছাড়`
                        )}
                      </p>
                      <span className="text-[11px] font-mono-num font-bold text-purple-800">
                        {tx(language, '12 × Monthly:', '১২ × মাসিক:')}{' '}
                        ৳{fmtDigits((effMonthly * 12).toLocaleString(), language)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="rounded-lg bg-white border border-purple-100 p-2">
                        <span className="text-[10px] font-semibold text-[#65676B] block">
                          {tx(language, 'Admission Fee', 'ভর্তি ফি')}
                        </span>
                        <span className="font-extrabold font-mono-num text-[#050505]">
                          ৳{fmtDigits(effAdm.toLocaleString(), language)}
                        </span>
                      </div>
                      <div className="rounded-lg bg-white border border-purple-100 p-2">
                        <span className="text-[10px] font-semibold text-[#65676B] block">
                          {tx(language, 'Monthly Fee', 'মাসিক বেতন')}
                        </span>
                        <span className="font-extrabold font-mono-num text-[#050505]">
                          ৳{fmtDigits(effMonthly.toLocaleString(), language)}
                        </span>
                      </div>
                      <div className="rounded-lg bg-white border border-purple-100 p-2">
                        <span className="text-[10px] font-semibold text-[#65676B] block">
                          {tx(language, 'Session Fee', 'সেশন ফি')}
                        </span>
                        <span className="font-extrabold font-mono-num text-[#050505]">
                          ৳{fmtDigits(clsFee.sessionFee.toLocaleString(), language)}
                        </span>
                      </div>
                      <div className="rounded-lg bg-white border border-purple-100 p-2">
                        <span className="text-[10px] font-semibold text-[#65676B] block">
                          {tx(language, 'Exam Fee (Total)', 'মোট পরীক্ষা ফি')}
                        </span>
                        <span className="font-extrabold font-mono-num text-[#050505]">
                          ৳{fmtDigits(totalExam.toLocaleString(), language)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl bg-white border border-purple-200 p-2.5 space-y-2">
                        <label className="flex items-center gap-2 text-xs font-bold text-purple-900 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.dafEnabled}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                dafEnabled: e.target.checked,
                                customAdmissionFee: e.target.checked ? p.customAdmissionFee : '',
                              }))
                            }
                            className="w-4 h-4 rounded accent-purple-600"
                          />
                          <span>
                            {tx(language, 'DAF — Discount Admission Fee', 'DAF — ভর্তি ফি ছাড়')}
                          </span>
                        </label>
                        {form.dafEnabled && (
                          <input
                            type="number"
                            min={0}
                            max={1000000}
                            value={form.customAdmissionFee}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, customAdmissionFee: e.target.value }))
                            }
                            className="w-full h-9 px-3 rounded-lg bg-[#F7F8FA] border border-purple-200 text-sm font-mono-num"
                          />
                        )}
                      </div>

                      <div className="rounded-xl bg-white border border-purple-200 p-2.5 space-y-2">
                        <label className="flex items-center gap-2 text-xs font-bold text-purple-900 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.dmfEnabled}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                dmfEnabled: e.target.checked,
                                customMonthlyFee: e.target.checked ? p.customMonthlyFee : '',
                              }))
                            }
                            className="w-4 h-4 rounded accent-purple-600"
                          />
                          <span>
                            {tx(language, 'DMF — Discount Monthly Fee (×12)', 'DMF — মাসিক বেতন ছাড় (×১২)')}
                          </span>
                        </label>
                        {form.dmfEnabled && (
                          <input
                            type="number"
                            min={0}
                            max={1000000}
                            value={form.customMonthlyFee}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, customMonthlyFee: e.target.value }))
                            }
                            className="w-full h-9 px-3 rounded-lg bg-[#F7F8FA] border border-purple-200 text-sm font-mono-num"
                          />
                        )}
                      </div>
                    </div>

                    {/* Previous / Custom Due Fee (৳) Entry */}
                    <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs font-bold text-amber-950">
                          {tx(
                            language,
                            'Previous / Custom Due Fee (৳)',
                            'পূর্ববর্তী / কাস্টম বকেয়া ফি (৳)'
                          )}
                        </p>
                        <span className="text-[10.5px] font-semibold text-amber-800">
                          {tx(
                            language,
                            'Included in total payable & due',
                            'মোট প্রদেয় ও বকেয়া হিসাবে যুক্ত হবে'
                          )}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-amber-900 mb-1">
                            {tx(language, 'Amount (৳)', 'পরিমাণ (৳)')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={1000000}
                            value={form.previousDueAmount}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, previousDueAmount: e.target.value }))
                            }
                            className="w-full h-9 px-3 rounded-lg bg-white border border-amber-300 text-sm font-bold font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-amber-900 mb-1">
                            {tx(language, 'Reason / Note', 'কারণ / মন্তব্য')}
                          </label>
                          <input
                            type="text"
                            maxLength={160}
                            value={form.previousDueNote}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, previousDueNote: e.target.value }))
                            }
                            className="w-full h-9 px-3 rounded-lg bg-white border border-amber-300 text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[42px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold"
              >
                {busy
                  ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                  : isTeacherApprovalEditMode
                    ? tx(language, 'Submit for Headteacher Approval', 'প্রধান শিক্ষকের অনুমোদনের জন্য পাঠান')
                    : editingId
                      ? tx(language, 'Update Student', 'শিক্ষার্থী হালনাগাদ করুন')
                      : tx(language, 'Save Student', 'শিক্ষার্থী সংরক্ষণ করুন')}
              </button>
            </form>
          )}

          {/* Student List */}
          <div className="space-y-2.5">
            {filteredStudents.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 text-center text-sm text-[#65676B]">
                {tx(language, 'No students match your filter.', 'আপনার অনুসন্ধানের সাথে কোনো শিক্ষার্থী পাওয়া যায়নি।')}
              </div>
            ) : (
              visibleStudents.map((s) => {
                const meta = visibleStudentCardMeta.get(s.id);
                const addrSummary = meta?.addrSummary || '';
                const nidDocs = meta?.nidDocs || [];
                const attStats = meta?.attStats || { totalDays: 0, presentPercent: 0 };
                const studentSiblings = meta?.studentSiblings || [];
                const primaryName = s.fullNameBn || s.fullName || '';
                const secondaryName = s.fullNameBn && s.fullName ? s.fullName : '';
                const paddedRoll = /^\d+$/.test(s.rollNumber.trim())
                  ? s.rollNumber.trim().padStart(2, '0')
                  : s.rollNumber.trim();
                const studentMatches = getMatchesForEntity(accountMatchPairs, 'student', s.id);
                const canReviewMatch = effectiveRole === 'headteacher' || effectiveRole === 'admin';
                const telHref = s.normalizedPhone
                  ? `tel:${String(s.normalizedPhone).replace(/[^\d+]/g, '')}`
                  : '';
                return (
                  <div
                    key={s.id}
                    onClick={() => openEntityProfile({ kind: 'student', studentId: s.id })}
                    className={`bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border hover:shadow-md transition-all p-4 space-y-2.5 cursor-pointer ${
                      studentMatches.length > 0
                        ? 'border-amber-300 hover:border-amber-400'
                        : 'border-transparent hover:border-[#CED0D4]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {/* Roll Badge + Student Photo */}
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#1877F2] font-mono-num font-extrabold text-xs flex items-center justify-center">
                            {fmtDigits(paddedRoll, language)}
                          </span>
                          {s.avatarUrl ? (
                            <img
                              src={s.avatarUrl}
                              alt={primaryName}
                              loading="lazy"
                              decoding="async"
                              className="w-11 h-11 rounded-full object-cover border border-[#E4E6EB]"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-slate-100 text-[#050505] flex items-center justify-center font-bold text-base">
                              {(primaryName || 'S').charAt(0).toUpperCase()}
                            </div>
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#050505] flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-[#050505] hover:text-[#1877F2] transition-colors">
                              {primaryName}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono-num ${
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
                            <SiblingBadge count={studentSiblings.length} language={language} compact />
                            {studentMatches.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (canReviewMatch) {
                                    openAccountMatchReview(studentMatches[0].pairKey);
                                  }
                                }}
                                title={tx(
                                  language,
                                  'Possible Match Detected — tap to review',
                                  'সম্ভাব্য মিল পাওয়া গেছে — পর্যালোচনা করতে ট্যাপ করুন'
                                )}
                                className={`px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold inline-flex items-center gap-1 ${
                                  canReviewMatch ? 'hover:bg-amber-200 cursor-pointer' : 'cursor-default'
                                }`}
                              >
                                <AlertTriangle className="w-3 h-3 text-amber-700" />
                                {tx(language, 'Possible Match Detected', 'সম্ভাব্য মিল পাওয়া গেছে')}
                              </button>
                            )}
                            {s.status === 'alumni' && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                {localizeClassName(GRADUATED_CLASS_LABEL, language)}
                              </span>
                            )}
                            {pendingEditStudentIds.has(s.id) && (
                              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {tx(language, 'Edit Pending Approval', 'এডিট অনুমোদন অপেক্ষমাণ')}
                              </span>
                            )}
                            {canManageCustomFee &&
                              s.customAdmissionFee !== undefined &&
                              s.customAdmissionFee !== null && (
                                <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 text-[10px] font-bold font-mono-num">
                                  DAF: ৳{fmtDigits(Number(s.customAdmissionFee).toLocaleString(), language)}
                                </span>
                              )}
                            {canManageCustomFee &&
                              s.customMonthlyFee !== undefined &&
                              s.customMonthlyFee !== null && (
                                <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 text-[10px] font-bold font-mono-num">
                                  DMF: ৳{fmtDigits(Number(s.customMonthlyFee).toLocaleString(), language)}/mo
                                </span>
                              )}
                          </div>
                          {secondaryName && (
                            <p className="text-xs font-semibold text-[#65676B]">{secondaryName}</p>
                          )}
                          <p className="text-xs text-[#65676B] mt-0.5">
                            {localizeClassName(s.className, language)} · {tx(language, 'Sec', 'শাখা')}{' '}
                            {s.section || 'A'} · {tx(language, 'Roll', 'রোল')}{' '}
                            <span className="font-mono-num font-semibold text-[#050505]">
                              {fmtDigits(s.rollNumber, language)}
                            </span>{' '}
                            · {tx(language, 'Session', 'শিক্ষাবর্ষ')}{' '}
                            {fmtDigits(s.session || settings.academicSession, language)}
                          </p>
                          <div className="text-xs text-[#65676B] mt-0.5 flex items-center gap-2 flex-wrap">
                            <span>
                              {tx(language, 'Guardian', 'অভিভাবক')}: {s.guardianName}
                            </span>
                            {telHref && (
                              <a
                                href={telHref}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-mono-num font-bold text-[11px]"
                              >
                                <Phone className="w-3 h-3" />
                                {s.normalizedPhone}
                              </a>
                            )}
                          </div>
                          {addrSummary && (
                            <p className="text-[11px] text-[#65676B] mt-0.5 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-[#1877F2] shrink-0" />
                              <span>{addrSummary}</span>
                            </p>
                          )}
                          {studentSiblings.length > 0 && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[11px]"
                            >
                              <span className="font-bold text-indigo-800">
                                {tx(language, 'Siblings (ভাই-বোন):', 'আপন ভাই-বোন:')}
                              </span>
                              {studentSiblings.map((sib) => (
                                <button
                                  key={sib.id}
                                  type="button"
                                  onClick={() =>
                                    openEntityProfile({ kind: 'student', studentId: sib.id })
                                  }
                                  className="px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 font-semibold transition-colors"
                                >
                                  {language === 'bn'
                                    ? sib.fullNameBn || sib.fullName
                                    : sib.fullName}{' '}
                                  ({language === 'bn' ? sib.relationBn : sib.relationEn} ·{' '}
                                  {localizeClassName(sib.className, language)},{' '}
                                  {tx(language, 'Roll', 'রোল')}{' '}
                                  {fmtDigits(sib.rollNumber || '-', language)})
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <div
                        className="flex items-center gap-2 flex-wrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(canDirectEdit || canClassTeacherEditStudent(s)) && (
                          <button
                            type="button"
                            onClick={() => openEditForm(s)}
                            className="min-h-[36px] px-3 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            {effectiveRole === 'teacher'
                              ? tx(language, 'Edit (Approval)', 'এডিট (অনুমোদন)')
                              : tx(language, 'Edit', 'এডিট')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEntityProfile({ kind: 'student', studentId: s.id })}
                          className="min-h-[36px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#1877F2]" />
                          {tx(language, 'Full Profile', 'পূর্ণ প্রোফাইল')}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingQrId === s.id}
                          onClick={() => void handleDownloadQr(s)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {downloadingQrId === s.id
                            ? tx(language, 'Downloading...', 'ডাউনলোড হচ্ছে...')
                            : tx(language, 'Download QR', 'QR ডাউনলোড')}
                        </button>
                        {canDelete && (
                          pendingDeleteStudentIds.has(s.id) ? (
                            <span className="min-h-[36px] px-3 rounded-lg bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap">
                              <Trash2 className="w-3.5 h-3.5" />
                              {tx(language, 'Pending Deletion', 'ডিলিট অপেক্ষমাণ')}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(s)}
                              className="min-h-[36px] px-3 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {tx(language, 'Delete', 'মুছুন')}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {nidDocs.length > 0 && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="pt-2 border-t border-[#E4E6EB] flex items-center gap-2 flex-wrap"
                      >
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
                      </div>
                    )}
                  </div>
                );
              })
            )}
            {filteredStudents.length > visibleCount && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 24)}
                  className="min-h-[40px] px-5 rounded-xl bg-white hover:bg-[#F0F2F5] border border-[#CED0D4] text-xs font-bold text-[#1877F2] shadow-xs transition-colors"
                >
                  {tx(
                    language,
                    `Load More (${filteredStudents.length - visibleCount} remaining)`,
                    `আরও দেখুন (${fmtDigits(filteredStudents.length - visibleCount, language)} জন বাকি)`
                  )}
                </button>
              </div>
            )}
          </div>

      {previewDoc && <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}

      {deleteTarget && (
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={tx(
          language,
          ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT.titleEn,
          ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT.titleBn
        )}
        message={
          deleteTarget
            ? `${getAdminApprovalAlertMessage('DELETE_STUDENT', language)} (${
                language === 'bn'
                  ? deleteTarget.fullNameBn || deleteTarget.fullName
                  : deleteTarget.fullName
              } · ${localizeClassName(deleteTarget.className, language)} · ${tx(
                language,
                `Roll ${deleteTarget.rollNumber}`,
                `রোল ${fmtDigits(deleteTarget.rollNumber, 'bn')}`
              )})`
            : ''
        }
        confirmLabel={tx(
          language,
          ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT.confirmEn,
          ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT.confirmBn
        )}
        destructive
        busy={busy}
        onCancel={() => !busy && setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setBusy(true);
          try {
            const details =
              language === 'bn'
                ? `শিক্ষার্থী: ${deleteTarget.fullNameBn || deleteTarget.fullName} · ${localizeClassName(deleteTarget.className, 'bn')} · রোল ${fmtDigits(deleteTarget.rollNumber, 'bn')} (ID: ${deleteTarget.id})`
                : `Student: ${deleteTarget.fullName} · ${deleteTarget.className} · Roll ${deleteTarget.rollNumber} (ID: ${deleteTarget.id})`;
            await submitAdminApprovalRequest({
              actionType: 'DELETE_STUDENT',
              targetId: deleteTarget.id,
              details,
              payload: {
                kind: 'DELETE_STUDENT',
                studentId: deleteTarget.id,
                fullName: deleteTarget.fullName,
                className: deleteTarget.className,
                rollNumber: deleteTarget.rollNumber,
              },
            });
            setDeleteTarget(null);
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error
                ? err.message
                : tx(language, 'Unable to send delete request', 'ডিলিট অনুরোধ পাঠানো যায়নি')
            );
          } finally {
            setBusy(false);
          }
        }}
      />
      )}
    </div>
  );
};
