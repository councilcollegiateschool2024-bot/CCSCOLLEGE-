import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileText,
  GraduationCap,
  Loader2,
  MapPin,
  Printer,
  Receipt,
  RotateCcw,
  Save,
  School,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  admissionRecordToPdfInput,
  buildAdmissionPdfFilename,
  downloadAdmissionFormPdf,
  renderAdmissionFormA4,
  type AdmissionFormPdfInput,
  type RenderedAdmissionFormA4,
} from '../../lib/admissionFormPdf';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasAddressData,
} from '../../lib/bdLocations';
import {
  renderFeeReceiptToPdfDataUrl,
  renderFeeReceiptToPngDataUrl,
} from '../../lib/documentExport';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import { downloadUniversalDataUrl } from '../../lib/universalDownload';
import {
  extractEducationYear,
  formatTimestamp,
  formatTitleCaseName,
  getEducationYearOptions,
  getOfficialPrintableMeta,
  isImageFileCandidate,
  normalizeBdPhone,
  optimizeProfilePhotoFile,
  parseSmartPhoneInput,
  PROFILE_PHOTO_HELPER_NOTE_BN,
  PROFILE_PHOTO_HELPER_NOTE_EN,
  resolveClassFeeStructure,
} from '../../lib/utils';
import {
  CLASS_LIST,
  COUNTRY_CODES,
  type AdmissionFieldMismatch,
  type AdmissionRecord,
  type FeeReceiptRecord,
  type IdentityDocType,
  type StructuredAddress,
  type UploadedDocumentFile,
} from '../../types';
import { AddressFieldsGroup } from '../AddressFieldsGroup';
import {
  AdmissionApprovalModal,
  type AdmissionApprovalPayload,
} from '../AdmissionApprovalModal';
import { ConfirmModal } from '../ConfirmModal';
import { DocumentPreviewModal, DocumentUploadSection } from '../DocumentUploadSection';
import { UniversalDocumentPreviewModal } from '../UniversalDocumentPreviewModal';
import { SiblingBadge, SiblingsInSchoolCard } from '../SiblingsInfoCard';
import { findExistingSiblingsByPhone } from '../../lib/siblings';
import { buildAdmissionPrintUrl, buildFeeReceiptPrintUrl } from '../../lib/printDocRoute';

interface VerifyDocumentsResponse {
  ok?: boolean;
  status?: 'verified' | 'mismatch' | 'unverified';
  mismatches?: AdmissionFieldMismatch[];
  summary?: string;
  ocrRan?: boolean;
  ocrError?: string;
  checkedAt?: string;
}

function formatCountryPhoneDisplay(code?: string, num?: string, normalized?: string): string {
  const matched =
    COUNTRY_CODES.find((c) => c.code === (code || '+880')) ||
    (normalized
      ? [...COUNTRY_CODES]
          .sort((a, b) => b.code.length - a.code.length)
          .find((c) => normalized.startsWith(c.code))
      : undefined);
  if (num && num.trim()) {
    return `${matched ? matched.label : code || '+880'} ${num.trim()}`;
  }
  if (normalized && normalized.trim()) {
    if (matched && normalized.startsWith(matched.code)) {
      return `${matched.label} ${normalized.slice(matched.code.length)}`;
    }
    return normalized;
  }
  return '—';
}

export const AdmissionPage: React.FC = () => {
  const {
    authUser,
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    students,
    admissions,
    fees,
    submitAdmission,
    updateAdmission,
    approveAdmission,
    rejectAndDeleteAdmission,
    openEntityProfile,
    pushToast,
  } = useSchool();

  const defaultAdmissionYear = useMemo(
    () => extractEducationYear(settings.academicSession) || '2026',
    [settings.academicSession]
  );

  const admissionYearOptions = useMemo(
    () =>
      getEducationYearOptions(settings.academicSession, settings.feeStructure, [
        ...admissions.map((a) => a.admissionYear),
        ...students.map((s) => s.session || s.admissionYear),
      ]),
    [admissions, settings.academicSession, settings.feeStructure, students]
  );

  const [form, setForm] = useState(() => ({
    applicantName: '',
    applicantNameBn: '',
    fatherName: '',
    fatherNameBn: '',
    motherName: '',
    motherNameBn: '',
    birthCertificateNo: '',
    fatherNidNo: '',
    motherNidNo: '',
    studentPhotoUrl: '',
    appliedClass: CLASS_LIST[0] as string,
    admissionYear: extractEducationYear(settings.academicSession) || '2026',
    previousSchool: '',
    hasOtherGuardian: false,
    guardianName: '',
    guardianPhoneCode: '+880',
    guardianPhoneNumber: '',
    phoneCode: '+880',
    phoneNumber: '',
    dateOfBirth: '',
    gender: 'Male',
    address: '',
    presentAddress: createEmptyAddress() as StructuredAddress,
    permanentAddress: createEmptyAddress() as StructuredAddress,
    sameAsPresentAddress: false,
    identityDocType: 'birth_certificate' as IdentityDocType,
    identityDoc: null as UploadedDocumentFile | null,
    fatherNidDoc: null as UploadedDocumentFile | null,
    motherNidDoc: null as UploadedDocumentFile | null,
    nidDocuments: [] as UploadedDocumentFile[],
  }));

  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [lastMismatchAlert, setLastMismatchAlert] = useState<{
    applicantName: string;
    mismatches: AdmissionFieldMismatch[];
    summary: string;
  } | null>(null);

  // Post-Submission Confirmation & Auto-Filled A4 Form Screen
  const [submittedConfirmation, setSubmittedConfirmation] = useState<{
    pdfData: AdmissionFormPdfInput;
    rendered: RenderedAdmissionFormA4 | null;
    rendering: boolean;
    filename: string;
  } | null>(null);

  const [rejectTarget, setRejectTarget] = useState<AdmissionRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);

  // Universal Modal Preview for Draft / Queue Cards
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [pdfPreviewLoading, setPdfPreviewLoading] = useState(false);
  const [pdfRendered, setPdfRendered] = useState<RenderedAdmissionFormA4 | null>(null);
  const [pdfFilename, setPdfFilename] = useState('Admission_Form_Student.pdf');
  const [pdfSubtitle, setPdfSubtitle] = useState('');
  const [pdfExternalPrintUrl, setPdfExternalPrintUrl] = useState<string | undefined>(undefined);
  const [downloadingCardId, setDownloadingCardId] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const confirmationTopRef = useRef<HTMLDivElement | null>(null);

  // Admin/Headteacher Review & Fix Red-Marked Errors modal
  const [reviewTarget, setReviewTarget] = useState<AdmissionRecord | null>(null);
  const [reviewForm, setReviewForm] = useState({
    applicantNameBn: '',
    applicantName: '',
    fatherNameBn: '',
    fatherName: '',
    motherNameBn: '',
    motherName: '',
    birthCertificateNo: '',
    fatherNidNo: '',
    motherNidNo: '',
    appliedClass: CLASS_LIST[0] as string,
    admissionYear: extractEducationYear(settings.academicSession) || '2026',
    guardianName: '',
    guardianPhoneCode: '+880',
    guardianPhoneNumber: '',
    dateOfBirth: '',
    gender: 'Male',
    previousSchool: '',
    address: '',
  });
  const [savingReview, setSavingReview] = useState(false);

  // Headteacher/Admin Approval modal to assign Roll Number, Section, Session & Collect Admission Fee
  const [approveTarget, setApproveTarget] = useState<AdmissionRecord | null>(null);
  const [approveBusy, setApproveBusy] = useState(false);

  // Generated Admission Fee Receipt Preview Modal
  const [receiptPreview, setReceiptPreview] = useState<{
    open: boolean;
    receipt: FeeReceiptRecord | null;
    imageDataUrl: string | null;
    loading: boolean;
  }>({ open: false, receipt: null, imageDataUrl: null, loading: false });

  const canReviewAdmissions = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const visibleAdmissions = admissions.filter(
    (a) => a.status === 'pending' && (effectiveRole !== 'student' || a.submittedBy === authUser?.uid)
  );

  const isPlayClass = form.appliedClass.trim().toLowerCase() === 'play';

  const clearFieldError = (field: string) => {
    setValidationErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleClassChange = (nextClass: string) => {
    const nextIsPlay = nextClass.trim().toLowerCase() === 'play';
    setForm((prev) => ({
      ...prev,
      appliedClass: nextClass,
      ...(nextIsPlay ? { previousSchool: '' } : {}),
    }));
    clearFieldError('appliedClass');
  };

  const handleToggleOtherGuardian = (checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      hasOtherGuardian: checked,
      ...(!checked ? { guardianName: '', guardianPhoneNumber: '' } : {}),
    }));
    clearFieldError('guardianName');
    clearFieldError('guardianPhoneNumber');
  };

  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoSuccess, setPhotoSuccess] = useState('');

  const handleStudentPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    setPhotoSuccess('');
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
      const compressed = await optimizeProfilePhotoFile(file);
      setForm((prev) => ({ ...prev, studentPhotoUrl: compressed }));
      const okMsg = tx(
        language,
        'Student photo ready (300×300 px, under 100 KB).',
        'শিক্ষার্থীর ছবি প্রস্তুত হয়েছে (৩০০×৩০০ পিক্সেল, ১০০ KB-এর নিচে)।'
      );
      setPhotoSuccess(okMsg);
      pushToast('success', okMsg);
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

  const buildPdfInputFromForm = (overrideId?: string): AdmissionFormPdfInput => ({
    id: overrideId,
    status: 'pending',
    applicantName: form.applicantName.trim(),
    applicantNameBn: form.applicantNameBn.trim(),
    fatherName: form.fatherName.trim(),
    fatherNameBn: form.fatherNameBn.trim(),
    motherName: form.motherName.trim(),
    motherNameBn: form.motherNameBn.trim(),
    birthCertificateNo: form.birthCertificateNo.trim(),
    fatherNidNo: form.fatherNidNo.trim(),
    motherNidNo: form.motherNidNo.trim(),
    studentPhotoUrl: form.studentPhotoUrl || undefined,
    dateOfBirth: form.dateOfBirth,
    gender: form.gender,
    appliedClass: form.appliedClass,
    admissionYear: extractEducationYear(form.admissionYear || defaultAdmissionYear),
    phoneCode: form.phoneCode,
    phoneNumber: form.phoneNumber.trim(),
    guardianType: form.hasOtherGuardian ? 'other' : '',
    guardianName: form.hasOtherGuardian ? form.guardianName.trim() : form.fatherName.trim(),
    guardianRelation: form.hasOtherGuardian ? 'Other Guardian' : '',
    guardianPhoneCode: form.guardianPhoneCode,
    guardianPhoneNumber: form.hasOtherGuardian ? form.guardianPhoneNumber.trim() : '',
    previousSchool: isPlayClass ? '' : form.previousSchool.trim(),
    presentAddress: form.presentAddress,
    permanentAddress: form.sameAsPresentAddress ? form.presentAddress : form.permanentAddress,
    sameAsPresentAddress: form.sameAsPresentAddress,
    address: formatStructuredAddress(form.presentAddress) || form.address.trim(),
    createdAt: new Date().toISOString(),
  });

  const openA4FormPreview = async (pdfInput: AdmissionFormPdfInput) => {
    setPdfFilename(buildAdmissionPdfFilename(pdfInput.applicantName));
    setPdfSubtitle(
      `${pdfInput.applicantName || tx(language, 'Draft Application', 'খসড়া আবেদন')} · ${tx(language, 'Class', 'শ্রেণি')} ${localizeClassName(pdfInput.appliedClass, language)} · ${tx(language, 'Session', 'সেশন')} ${fmtDigits(pdfInput.admissionYear || defaultAdmissionYear, language)}`
    );
    setPdfExternalPrintUrl(buildAdmissionPrintUrl(pdfInput, settings));
    setPdfPreviewOpen(true);
    setPdfPreviewLoading(true);
    setPdfRendered(null);
    try {
      const rendered = await renderAdmissionFormA4(pdfInput, settings);
      setPdfRendered(rendered);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to render A4 Admission Form', 'A4 ভর্তি ফরম তৈরি করা যায়নি')
      );
      setPdfPreviewOpen(false);
    } finally {
      setPdfPreviewLoading(false);
    }
  };

  const handleDirectDownloadPdf = async (pdfInput: AdmissionFormPdfInput, cardId?: string) => {
    if (cardId) setDownloadingCardId(cardId);
    try {
      const rendered = await renderAdmissionFormA4(pdfInput, settings);
      const externalPrintUrl = buildAdmissionPrintUrl(pdfInput, settings);
      const outcome = await downloadAdmissionFormPdf(
        rendered,
        buildAdmissionPdfFilename(pdfInput.applicantName),
        externalPrintUrl
      );
      if (outcome !== 'cancelled') {
        pushToast(
          'success',
          outcome === 'shared'
            ? tx(
                language,
                'Admission Form PDF ready to open or save!',
                'ভর্তি ফরম PDF সংরক্ষণ বা শেয়ারের জন্য প্রস্তুত!'
              )
            : tx(
                language,
                'Official A4 Admission Form PDF downloaded!',
                'অফিসিয়াল A4 ভর্তি ফরম PDF ডাউনলোড হয়েছে!'
              )
        );
      }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : String(err || 'Unknown error');
      pushToast('error', `Download error: ${msg}`);
    } finally {
      if (cardId) setDownloadingCardId(null);
    }
  };

  const getUnresolvedMismatches = (adm: AdmissionRecord): AdmissionFieldMismatch[] =>
    (adm.verificationMismatches || []).filter((m) => !m.resolved);

  const hasUnresolvedMismatches = (adm: AdmissionRecord): boolean => {
    if (adm.status !== 'pending') return false;
    const unresolved = getUnresolvedMismatches(adm);
    return adm.verificationStatus === 'mismatch' || unresolved.length > 0;
  };

  const openReviewModal = (adm: AdmissionRecord) => {
    setReviewTarget(adm);
    setReviewForm({
      applicantNameBn: adm.applicantNameBn || '',
      applicantName: adm.applicantName || '',
      fatherNameBn: adm.fatherNameBn || '',
      fatherName: adm.fatherName || '',
      motherNameBn: adm.motherNameBn || '',
      motherName: adm.motherName || '',
      birthCertificateNo: adm.birthCertificateNo || '',
      fatherNidNo: adm.fatherNidNo || '',
      motherNidNo: adm.motherNidNo || '',
      appliedClass: adm.appliedClass || CLASS_LIST[0],
      admissionYear: extractEducationYear(adm.admissionYear || defaultAdmissionYear),
      guardianName: adm.guardianName || '',
      guardianPhoneCode: adm.guardianPhoneCode || '+880',
      guardianPhoneNumber: adm.guardianPhoneNumber || '',
      dateOfBirth: adm.dateOfBirth || '',
      gender: adm.gender || 'Male',
      previousSchool: adm.previousSchool || '',
      address: formatStructuredAddress(adm.presentAddress) || adm.address || '',
    });
  };

  const handleSaveResolved = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setSavingReview(true);
    try {
      await updateAdmission(reviewTarget.id, {
        applicantNameBn: reviewForm.applicantNameBn.trim(),
        applicantName: reviewForm.applicantName.trim(),
        fatherNameBn: reviewForm.fatherNameBn.trim(),
        fatherName: reviewForm.fatherName.trim(),
        motherNameBn: reviewForm.motherNameBn.trim(),
        motherName: reviewForm.motherName.trim(),
        birthCertificateNo: reviewForm.birthCertificateNo.trim(),
        fatherNidNo: reviewForm.fatherNidNo.trim(),
        motherNidNo: reviewForm.motherNidNo.trim(),
        appliedClass: reviewForm.appliedClass,
        admissionYear: extractEducationYear(reviewForm.admissionYear || defaultAdmissionYear),
        guardianName: reviewForm.guardianName.trim(),
        guardianPhoneCode: reviewForm.guardianPhoneCode,
        guardianPhoneNumber: reviewForm.guardianPhoneNumber.trim(),
        dateOfBirth: reviewForm.dateOfBirth.trim(),
        gender: reviewForm.gender,
        previousSchool:
          reviewForm.appliedClass.toLowerCase() === 'play' ? '' : reviewForm.previousSchool.trim(),
        address: reviewForm.address.trim(),
        markResolved: true,
      });
      setReviewTarget(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to save corrections', 'সংশোধন সংরক্ষণ করা যায়নি')
      );
    } finally {
      setSavingReview(false);
    }
  };

  const openAdmissionReceiptPreview = async (receipt: FeeReceiptRecord) => {
    setReceiptPreview({ open: true, receipt, imageDataUrl: null, loading: true });
    try {
      const imageDataUrl = await renderFeeReceiptToPngDataUrl({
        receipt,
        settings,
        schoolLogoUrl,
        language,
        localizedFeeType: tx(language, 'Admission Fee', 'ভর্তি ফি'),
        localizedPaymentMethod: receipt.paymentMethod,
      });
      setReceiptPreview((prev) => ({ ...prev, imageDataUrl, loading: false }));
    } catch {
      setReceiptPreview((prev) => ({ ...prev, loading: false }));
      pushToast(
        'error',
        tx(language, 'Could not render receipt preview', 'রসিদের প্রিভিউ তৈরি করা যায়নি')
      );
    }
  };

  const handleDownloadAdmissionReceiptPdf = async (receipt: FeeReceiptRecord) => {
    try {
      const { pdfDataUrl } = await renderFeeReceiptToPdfDataUrl({
        receipt,
        settings,
        schoolLogoUrl,
        language,
        localizedFeeType: tx(language, 'Admission Fee', 'ভর্তি ফি'),
        localizedPaymentMethod: receipt.paymentMethod,
      });
      const safeSlug = receipt.studentName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 32) || 'Student';
      await downloadUniversalDataUrl(
        pdfDataUrl,
        `Admission_Fee_Receipt_${receipt.receiptNo}_${safeSlug}.pdf`,
        'application/pdf'
      );
      pushToast(
        'success',
        tx(language, 'Admission Fee Receipt PDF downloaded!', 'ভর্তি ফি রসিদ PDF ডাউনলোড হয়েছে!')
      );
    } catch {
      pushToast(
        'error',
        tx(language, 'Could not generate receipt PDF', 'রসিদ PDF তৈরি করা যায়নি')
      );
    }
  };

  const handleConfirmApprove = async (payload: AdmissionApprovalPayload) => {
    if (!approveTarget) return;
    setApproveBusy(true);
    try {
      const result = await approveAdmission(approveTarget, payload);
      setApproveTarget(null);
      if (result?.receipt) {
        void openAdmissionReceiptPreview(result.receipt);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to approve admission', 'ভর্তি অনুমোদন করা যায়নি')
      );
    } finally {
      setApproveBusy(false);
    }
  };

  const validateBeforeSubmit = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (!form.applicantNameBn.trim()) {
      errs.applicantNameBn = tx(
        language,
        "Student's Full Name (Bangla) is required.",
        'শিক্ষার্থীর পূর্ণ নাম (বাংলায়) আবশ্যক।'
      );
    }
    if (!form.applicantName.trim()) {
      errs.applicantName = tx(
        language,
        "Student's Full Name (English) is required.",
        'শিক্ষার্থীর পূর্ণ নাম (ইংরেজিতে) আবশ্যক।'
      );
    }
    if (!form.dateOfBirth.trim()) {
      errs.dateOfBirth = tx(language, 'Date of Birth is required.', 'জন্ম তারিখ আবশ্যক।');
    }
    if (!form.gender.trim()) {
      errs.gender = tx(language, 'Gender is required.', 'লিঙ্গ নির্বাচন আবশ্যক।');
    }
    if (!form.appliedClass.trim()) {
      errs.appliedClass = tx(language, 'Applying Class is required.', 'ভর্তির শ্রেণি নির্বাচন আবশ্যক।');
    }
    if (!form.admissionYear.trim()) {
      errs.admissionYear = tx(
        language,
        'Education Year / Session is required.',
        'শিক্ষাবর্ষ / সেশন নির্বাচন আবশ্যক।'
      );
    }
    if (!form.fatherNameBn.trim()) {
      errs.fatherNameBn = tx(
        language,
        "Father's Name (Bangla) is required.",
        'পিতার নাম (বাংলায়) আবশ্যক।'
      );
    }
    if (!form.fatherName.trim()) {
      errs.fatherName = tx(
        language,
        "Father's Name (English) is required.",
        'পিতার নাম (ইংরেজিতে) আবশ্যক।'
      );
    }
    if (!form.motherNameBn.trim()) {
      errs.motherNameBn = tx(
        language,
        "Mother's Name (Bangla) is required.",
        'মাতার নাম (বাংলায়) আবশ্যক।'
      );
    }
    if (!form.motherName.trim()) {
      errs.motherName = tx(
        language,
        "Mother's Name (English) is required.",
        'মাতার নাম (ইংরেজিতে) আবশ্যক।'
      );
    }
    const cleanPhoneDigits = normalizeBdPhone(form.phoneNumber).replace(/\D/g, '');
    if (cleanPhoneDigits.length < 7) {
      errs.phoneNumber = tx(
        language,
        "Please enter a valid Parents' Mobile Number.",
        'অনুগ্রহ করে সঠিক পিতা-মাতার মোবাইল নম্বর দিন।'
      );
    }

    // Checkbox-triggered Other Guardian strict validation
    if (form.hasOtherGuardian) {
      if (!form.guardianName.trim()) {
        errs.guardianName = tx(
          language,
          'Guardian Name is mandatory when Other Guardian is checked.',
          'অন্যান্য অভিভাবক নির্বাচন করলে অভিভাবকের নাম দেওয়া বাধ্যতামূলক।'
        );
      }
      const gDigits = normalizeBdPhone(form.guardianPhoneNumber).replace(/\D/g, '');
      if (gDigits.length < 7) {
        errs.guardianPhoneNumber = tx(
          language,
          'Guardian Mobile Number is mandatory when Other Guardian is checked.',
          'অন্যান্য অভিভাবক নির্বাচন করলে অভিভাবকের মোবাইল নম্বর দেওয়া বাধ্যতামূলক।'
        );
      }
    }

    return errs;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateBeforeSubmit();
    setValidationErrors(errs);
    if (Object.keys(errs).length > 0) {
      pushToast('error', Object.values(errs)[0]);
      return;
    }

    setBusy(true);
    setLastMismatchAlert(null);
    try {
      const formattedPresent = formatStructuredAddress(form.presentAddress);
      const effectivePermanent = form.sameAsPresentAddress
        ? form.presentAddress
        : form.permanentAddress;

      // Automatic document cross-verification & typing check
      let verificationStatus: AdmissionRecord['verificationStatus'] = 'unverified';
      let verificationMismatches: AdmissionFieldMismatch[] = [];
      let verificationSummary = '';
      let verificationCheckedAt = new Date().toISOString();

      setVerifying(true);
      try {
        const res = await fetch('/api/admissions/verify-documents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            applicantName: form.applicantName.trim(),
            applicantNameBn: form.applicantNameBn.trim(),
            fatherName: form.fatherName.trim(),
            fatherNameBn: form.fatherNameBn.trim(),
            motherName: form.motherName.trim(),
            motherNameBn: form.motherNameBn.trim(),
            dateOfBirth: form.dateOfBirth.trim(),
            gender: form.gender,
            identityDoc: form.identityDoc,
            fatherNidDoc: form.fatherNidDoc,
            motherNidDoc: form.motherNidDoc,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as VerifyDocumentsResponse;
          if (data.status) verificationStatus = data.status;
          if (Array.isArray(data.mismatches)) verificationMismatches = data.mismatches;
          if (data.summary) verificationSummary = data.summary;
          if (data.checkedAt) verificationCheckedAt = data.checkedAt;
        }
      } catch {
        // Non-blocking fallback if offline
      } finally {
        setVerifying(false);
      }

      const resolvedGuardianName = form.hasOtherGuardian
        ? form.guardianName.trim()
        : form.fatherName.trim();

      const pdfSnapshot = buildPdfInputFromForm();

      const created = await submitAdmission({
        applicantName: form.applicantName.trim(),
        applicantNameBn: form.applicantNameBn.trim(),
        fatherName: form.fatherName.trim(),
        fatherNameBn: form.fatherNameBn.trim(),
        motherName: form.motherName.trim(),
        motherNameBn: form.motherNameBn.trim(),
        birthCertificateNo: form.birthCertificateNo.trim(),
        fatherNidNo: form.fatherNidNo.trim(),
        motherNidNo: form.motherNidNo.trim(),
        ...(form.studentPhotoUrl ? { studentPhotoUrl: form.studentPhotoUrl } : {}),
        appliedClass: form.appliedClass,
        admissionYear: extractEducationYear(form.admissionYear || defaultAdmissionYear),
        guardianName: resolvedGuardianName,
        guardianType: form.hasOtherGuardian ? 'other' : '',
        guardianRelation: form.hasOtherGuardian ? 'Other Guardian' : '',
        guardianPhoneCode: form.guardianPhoneCode,
        guardianPhoneNumber: form.hasOtherGuardian ? form.guardianPhoneNumber.trim() : '',
        phoneCode: form.phoneCode,
        phoneNumber: form.phoneNumber.trim(),
        previousSchool: isPlayClass ? '' : form.previousSchool.trim(),
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        address: formattedPresent || form.address.trim(),
        presentAddress: hasAddressData(form.presentAddress) ? form.presentAddress : undefined,
        permanentAddress: hasAddressData(effectivePermanent) ? effectivePermanent : undefined,
        sameAsPresentAddress: form.sameAsPresentAddress,
        identityDocType: form.identityDocType,
        identityDoc: form.identityDoc,
        fatherNidDoc: form.fatherNidDoc,
        motherNidDoc: form.motherNidDoc,
        nidDocuments: form.nidDocuments,
        admissionFeeStatus: 'unpaid',
        admissionFeePaidAmount: 0,
        verificationStatus,
        verificationMismatches,
        verificationSummary,
        verificationCheckedAt,
      });

      const finalPdfData: AdmissionFormPdfInput =
        created && typeof created === 'object' && 'id' in created
          ? {
              ...admissionRecordToPdfInput(created),
              phoneCode: form.phoneCode,
              phoneNumber: form.phoneNumber.trim(),
              guardianPhoneCode: form.guardianPhoneCode,
              guardianPhoneNumber: form.hasOtherGuardian ? form.guardianPhoneNumber.trim() : '',
            }
          : pdfSnapshot;

      const filename = buildAdmissionPdfFilename(finalPdfData.applicantName);
      setSubmittedConfirmation({
        pdfData: finalPdfData,
        rendered: null,
        rendering: true,
        filename,
      });

      // Immediately render the filled A4 Admission Form for the post-submission screen
      void renderAdmissionFormA4(finalPdfData, settings)
        .then((rendered) => {
          setSubmittedConfirmation((prev) =>
            prev && prev.filename === filename ? { ...prev, rendered, rendering: false } : prev
          );
        })
        .catch(() => {
          setSubmittedConfirmation((prev) =>
            prev && prev.filename === filename ? { ...prev, rendering: false } : prev
          );
        });

      window.setTimeout(() => {
        confirmationTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);

      if (verificationMismatches.length > 0) {
        setLastMismatchAlert({
          applicantName: form.applicantName.trim(),
          mismatches: verificationMismatches,
          summary:
            verificationSummary ||
            `${verificationMismatches.length} mismatch/typing issue(s) detected and sent to Admin & Headteacher.`,
        });
      }

      setValidationErrors({});
      setForm({
        applicantName: '',
        applicantNameBn: '',
        fatherName: '',
        fatherNameBn: '',
        motherName: '',
        motherNameBn: '',
        birthCertificateNo: '',
        fatherNidNo: '',
        motherNidNo: '',
        studentPhotoUrl: '',
        appliedClass: CLASS_LIST[0],
        admissionYear: defaultAdmissionYear,
        previousSchool: '',
        hasOtherGuardian: false,
        guardianName: '',
        guardianPhoneCode: '+880',
        guardianPhoneNumber: '',
        phoneCode: '+880',
        phoneNumber: '',
        dateOfBirth: '',
        gender: 'Male',
        address: '',
        presentAddress: createEmptyAddress(),
        permanentAddress: createEmptyAddress(),
        sameAsPresentAddress: false,
        identityDocType: 'birth_certificate',
        identityDoc: null,
        fatherNidDoc: null,
        motherNidDoc: null,
        nidDocuments: [],
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to submit admission', 'ভর্তি আবেদন জমা দেওয়া যায়নি')
      );
    } finally {
      setVerifying(false);
      setBusy(false);
    }
  };

  const isReviewFieldFlagged = (field: string): boolean =>
    Boolean(reviewTarget && getUnresolvedMismatches(reviewTarget).some((m) => m.field === field));

  const getReviewFieldIssue = (field: string): AdmissionFieldMismatch | undefined =>
    reviewTarget ? getUnresolvedMismatches(reviewTarget).find((m) => m.field === field) : undefined;

  const inputBase = (field?: string) =>
    `w-full h-11 px-3.5 rounded-xl text-sm transition-colors focus:outline-none ${
      field && validationErrors[field]
        ? 'bg-rose-50 border-2 border-rose-500 text-rose-950'
        : 'bg-[#F0F2F5] border border-transparent focus:border-[#1877F2] focus:bg-white text-[#050505]'
    }`;

  return (
    <div className="space-y-4 pb-28" ref={confirmationTopRef}>
      {/* ================================================================== */}
      {/* POST-SUBMISSION CONFIRMATION & FILLED A4 ADMISSION FORM SCREEN     */}
      {/* ================================================================== */}
      {submittedConfirmation ? (
        <div className="bg-white rounded-2xl border-2 border-emerald-200 shadow-sm overflow-hidden">
          {/* Confirmation Top Banner */}
          <div className="bg-emerald-600 text-white px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold leading-tight">
                  {tx(
                    language,
                    'Admission Application Submitted Successfully!',
                    'ভর্তি আবেদন সফলভাবে জমা হয়েছে!'
                  )}
                </h2>
                <p className="text-xs text-emerald-50 mt-0.5">
                  {submittedConfirmation.pdfData.applicantName}
                  {submittedConfirmation.pdfData.applicantNameBn
                    ? ` (${submittedConfirmation.pdfData.applicantNameBn})`
                    : ''}{' '}
                  · {tx(language, 'Class', 'শ্রেণি')}{' '}
                  {localizeClassName(submittedConfirmation.pdfData.appliedClass, language)} ·{' '}
                  {tx(language, 'Education Year / Session', 'শিক্ষাবর্ষ / সেশন')}{' '}
                  <span className="font-mono-num font-bold">
                    {fmtDigits(
                      submittedConfirmation.pdfData.admissionYear || defaultAdmissionYear,
                      language
                    )}
                  </span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSubmittedConfirmation(null)}
              className="self-start sm:self-center min-h-[38px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {tx(language, 'Submit Another Application', 'নতুন আবেদন করুন')}
            </button>
          </div>

          {(() => {
            const confirmedSibs = findExistingSiblingsByPhone(
              {
                phoneCode: submittedConfirmation.pdfData.phoneCode,
                phoneNumber: submittedConfirmation.pdfData.phoneNumber,
                fatherName: submittedConfirmation.pdfData.fatherName,
                motherName: submittedConfirmation.pdfData.motherName,
              },
              students
            );
            if (confirmedSibs.length === 0) return null;
            return (
              <div className="px-4 sm:px-6 pt-4">
                <SiblingsInSchoolCard
                  siblings={confirmedSibs}
                  language={language}
                  compact
                  onOpenSibling={
                    effectiveRole !== 'student'
                      ? (sib) => openEntityProfile({ kind: 'student', studentId: sib.id })
                      : undefined
                  }
                />
              </div>
            );
          })()}

          {/* Primary PDF Download Bar */}
          <div className="px-4 sm:px-6 py-4 bg-emerald-50/70 border-b border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs sm:text-sm font-extrabold text-emerald-950">
                {tx(
                  language,
                  'Your Official Filled A4 Admission Form is Ready',
                  'আপনার পূরণকৃত অফিসিয়াল A4 ভর্তি ফরম প্রস্তুত'
                )}
              </p>
              <p className="text-[11px] text-emerald-800 mt-0.5 font-mono-num">
                {submittedConfirmation.filename}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={submittedConfirmation.rendering}
                onClick={async () => {
                  try {
                    if (submittedConfirmation.rendered) {
                      const outcome = await downloadAdmissionFormPdf(
                        submittedConfirmation.rendered,
                        submittedConfirmation.filename
                      );
                      if (outcome !== 'cancelled') {
                        pushToast(
                          'success',
                          tx(
                            language,
                            'Downloaded successfully!',
                            'সফলভাবে ডাউনলোড হয়েছে!'
                          )
                        );
                      }
                    } else {
                      await handleDirectDownloadPdf(submittedConfirmation.pdfData);
                    }
                  } catch {
                    pushToast(
                      'error',
                      tx(
                        language,
                        'Could not download Admission Form PDF.',
                        'ভর্তি ফরম PDF ডাউনলোড করা যায়নি।'
                      )
                    );
                  }
                }}
                className="min-h-[44px] px-5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
              >
                {submittedConfirmation.rendering ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {submittedConfirmation.rendering
                  ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                  : tx(
                      language,
                      'Download Filled Admission Form (PDF)',
                      'পূরণকৃত ভর্তি ফরম ডাউনলোড করুন (PDF)'
                    )}
              </button>
            </div>
          </div>

          {/* Embedded Auto-Filled A4 Admission Form Preview */}
          <div className="p-4 sm:p-6 bg-slate-100 flex flex-col items-center justify-center">
            {submittedConfirmation.rendering ? (
              <div className="py-16 flex flex-col items-center gap-3 text-slate-600">
                <Loader2 className="w-8 h-8 animate-spin text-[#0B3B8C]" />
                <p className="text-xs font-bold">
                  {tx(
                    language,
                    'Generating your auto-filled A4 Admission Form...',
                    'আপনার পূরণকৃত A4 ভর্তি ফরম তৈরি হচ্ছে...'
                  )}
                </p>
              </div>
            ) : submittedConfirmation.rendered ? (
              <img
                src={submittedConfirmation.rendered.pngDataUrl}
                alt="Filled Official A4 Admission Form"
                className="w-full max-w-[760px] rounded-xl shadow-lg border border-slate-300 bg-white"
              />
            ) : (
              <p className="text-xs font-semibold text-slate-600 py-8">
                {tx(
                  language,
                  'Click the Download PDF button above to save your official A4 Admission Form.',
                  'উপরের PDF ডাউনলোড বাটনে ক্লিক করে আপনার অফিসিয়াল A4 ভর্তি ফরম সংরক্ষণ করুন।'
                )}
              </p>
            )}
          </div>

          {/* Post-submit Document Verification Mismatch Alert if any */}
          {lastMismatchAlert && (
            <div className="m-4 rounded-xl bg-rose-50 border-2 border-rose-300 p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-rose-800 font-extrabold text-sm">
                  <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
                  <span>
                    {tx(
                      language,
                      `Document Verification Alert for ${lastMismatchAlert.applicantName}`,
                      `${lastMismatchAlert.applicantName}-এর নথিপত্র যাচাই সতর্কতা`
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLastMismatchAlert(null)}
                  className="text-rose-500 hover:text-rose-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-rose-800">{lastMismatchAlert.summary}</p>
            </div>
          )}
        </div>
      ) : (
        /* ================================================================ */
        /* MAIN ADMISSION APPLICATION FORM CARD                             */
        /* ================================================================ */
        <div className="bg-white rounded-2xl border border-[#E4E6EB] shadow-xs p-4 sm:p-5">
          {/* Top Header */}
          <div className="flex items-start justify-between gap-3 flex-wrap mb-4 pb-3 border-b border-[#E4E6EB]">
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-full bg-white p-0.5 border border-[#D4A017] overflow-hidden flex items-center justify-center shrink-0">
                <img
                  src={schoolLogoUrl}
                  alt={settings.schoolName || 'Council Collegiate School and College'}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-contain"
                />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-[#050505]">
                  {tx(language, 'Student Admission Application', 'শিক্ষার্থী ভর্তি আবেদন ফরম')}
                </h2>
                <p className="text-[11px] font-semibold text-[#0B3B8C] leading-snug mt-0.5">
                  {getOfficialPrintableMeta(settings).primaryName} · {getOfficialPrintableMeta(settings).locationLine}
                </p>
                <p className="text-[11px] font-medium text-[#475569] font-mono-num leading-snug">
                  {getOfficialPrintableMeta(settings).codesLine}
                </p>
                <p className="text-xs text-[#65676B] mt-1">
                  {tx(
                    language,
                    'Fields marked with red asterisk (*) are mandatory. Your filled A4 PDF form opens right after submission.',
                    'লাল তারকা (*) চিহ্নিত ঘরগুলো পূরণ করা বাধ্যতামূলক। সাবমিট করার সাথে সাথে পূরণকৃত A4 PDF ফরম ডাউনলোড করা যাবে।'
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openA4FormPreview(buildPdfInputFromForm())}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#0B3B8C] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Eye className="w-4 h-4" />
              {tx(language, 'Preview A4 PDF', 'A4 PDF প্রিভিউ')}
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {/* ============================================================ */}
            {/* SECTION 1: STUDENT INFORMATION (MANDATORY BANGLA & ENGLISH)  */}
            {/* ============================================================ */}
            <div className="rounded-2xl border border-[#E4E6EB] bg-[#F7F8FA]/60 p-3.5 sm:p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-xs sm:text-sm font-extrabold text-[#0B3B8C] inline-flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-[#1877F2]" />
                  {tx(
                    language,
                    '1. Student Information (Mandatory)',
                    '১. শিক্ষার্থীর তথ্য (বাধ্যতামূলক)'
                  )}
                </h3>

                {/* Student Passport Photo Upload (Web + Android WebView compatible) */}
                <div className="flex flex-col items-end gap-1.5">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    {form.studentPhotoUrl ? (
                      <div className="flex items-center gap-2.5 bg-white border border-[#CED0D4] rounded-xl p-1.5 pr-2.5">
                        <img
                          src={form.studentPhotoUrl}
                          alt="Student preview"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg object-cover border border-[#E4E6EB] shrink-0"
                        />
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="relative min-h-[34px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[11px] font-bold text-[#1877F2] inline-flex items-center gap-1 cursor-pointer transition-colors">
                            {processingPhoto ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Camera className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {processingPhoto
                                ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ...')
                                : tx(language, 'Change Photo', 'ছবি পরিবর্তন')}
                            </span>
                            <input
                              ref={photoInputRef}
                              type="file"
                              accept="image/*"
                              onChange={handleStudentPhotoUpload}
                              className="sr-only"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setForm((p) => ({ ...p, studentPhotoUrl: '' }));
                              setPhotoSuccess('');
                              setPhotoError('');
                            }}
                            className="min-h-[34px] px-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-bold inline-flex items-center gap-1"
                            aria-label={tx(language, 'Remove photo', 'ছবি মুছুন')}
                          >
                            <X className="w-3.5 h-3.5" />
                            {tx(language, 'Remove', 'মুছুন')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 flex-wrap">
                        <label className="relative min-h-[38px] px-3 rounded-xl bg-white border border-[#CED0D4] hover:border-[#1877F2] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                          {processingPhoto ? (
                            <Loader2 className="w-3.5 h-3.5 text-[#1877F2] animate-spin" />
                          ) : (
                            <Camera className="w-3.5 h-3.5 text-[#1877F2]" />
                          )}
                          <span>
                            {processingPhoto
                              ? tx(language, 'Compressing Photo...', 'ছবি প্রস্তুত হচ্ছে...')
                              : tx(language, 'Upload Photo', 'ছবি আপলোড')}
                          </span>
                          <input
                            ref={photoInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleStudentPhotoUpload}
                            className="sr-only"
                          />
                        </label>
                        <label className="relative min-h-[38px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                          <Camera className="w-3.5 h-3.5 text-[#65676B]" />
                          <span>{tx(language, 'Camera', 'ক্যামেরা')}</span>
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={handleStudentPhotoUpload}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] font-semibold text-[#65676B] mt-1">
                    {tx(language, PROFILE_PHOTO_HELPER_NOTE_EN, PROFILE_PHOTO_HELPER_NOTE_BN)}
                  </p>
                  {photoSuccess && !photoError && (
                    <p className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      {photoSuccess}
                    </p>
                  )}
                  {photoError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-50 border border-rose-200 text-[#E41E3F] px-3 py-2 text-xs font-semibold flex items-start gap-2 mt-1"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{photoError}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Student Full Name (Bangla) * */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Student's Full Name (Bangla)", 'শিক্ষার্থীর পূর্ণ নাম (বাংলায়)')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.applicantNameBn}
                    onChange={(e) => {
                      setForm((p) => ({ ...p, applicantNameBn: e.target.value }));
                      clearFieldError('applicantNameBn');
                    }}
                    placeholder=""
                    className={inputBase('applicantNameBn')}
                  />
                  {validationErrors.applicantNameBn && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.applicantNameBn}
                    </p>
                  )}
                </div>

                {/* Student Full Name (English) * */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Student's Full Name (English)", 'শিক্ষার্থীর পূর্ণ নাম (ইংরেজিতে)')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.applicantName}
                    onChange={(e) => {
                      setForm((p) => ({
                        ...p,
                        applicantName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                      }));
                      clearFieldError('applicantName');
                    }}
                    onBlur={() =>
                      setForm((p) => ({ ...p, applicantName: formatTitleCaseName(p.applicantName) }))
                    }
                    placeholder=""
                    className={inputBase('applicantName')}
                  />
                  {validationErrors.applicantName && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.applicantName}
                    </p>
                  )}
                </div>

                {/* Date of Birth * */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, 'Date of Birth', 'জন্ম তারিখ')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={form.dateOfBirth}
                    onChange={(e) => {
                      setForm((p) => ({ ...p, dateOfBirth: e.target.value }));
                      clearFieldError('dateOfBirth');
                    }}
                    className={`${inputBase('dateOfBirth')} font-mono-num`}
                  />
                  {validationErrors.dateOfBirth && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.dateOfBirth}
                    </p>
                  )}
                </div>

                {/* Gender * */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, 'Gender', 'লিঙ্গ')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <select
                    required
                    value={form.gender}
                    onChange={(e) => {
                      setForm((p) => ({ ...p, gender: e.target.value }));
                      clearFieldError('gender');
                    }}
                    className={`${inputBase('gender')} font-semibold`}
                  >
                    <option value="Male">{tx(language, 'Male (ছেলে)', 'ছেলে (Male)')}</option>
                    <option value="Female">{tx(language, 'Female (মেয়ে)', 'মেয়ে (Female)')}</option>
                  </select>
                  {validationErrors.gender && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.gender}
                    </p>
                  )}
                </div>

                {/* Student Birth Certificate Number */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(
                      language,
                      "Student's Birth Certificate Number",
                      'শিক্ষার্থীর জন্ম নিবন্ধন নম্বর'
                    )}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={30}
                    value={form.birthCertificateNo}
                    onChange={(e) => setForm((p) => ({ ...p, birthCertificateNo: e.target.value }))}
                    placeholder=""
                    className={`${inputBase()} font-mono-num`}
                  />
                </div>

                {/* Applying Class * + Education Year / Session * side-by-side + Conditional Previous School */}
                <div className="sm:col-span-2 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#050505] mb-1">
                        {tx(language, 'Applying Class', 'ভর্তির শ্রেণি')}{' '}
                        <span className="text-rose-600 font-extrabold">*</span>
                      </label>
                      <select
                        required
                        value={form.appliedClass}
                        onChange={(e) => handleClassChange(e.target.value)}
                        className={`${inputBase('appliedClass')} font-bold`}
                      >
                        {CLASS_LIST.map((c) => (
                          <option key={c} value={c}>
                            {localizeClassName(c, language)}
                          </option>
                        ))}
                      </select>
                      {validationErrors.appliedClass && (
                        <p className="text-[11px] font-bold text-rose-600 mt-1">
                          {validationErrors.appliedClass}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="text-xs font-bold text-[#050505] mb-1 inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-[#1877F2]" />
                        {tx(language, 'Education Year / Session', 'শিক্ষাবর্ষ / সেশন')}{' '}
                        <span className="text-rose-600 font-extrabold">*</span>
                      </label>
                      <select
                        required
                        value={form.admissionYear}
                        onChange={(e) => {
                          setForm((p) => ({ ...p, admissionYear: e.target.value }));
                          clearFieldError('admissionYear');
                        }}
                        className={`${inputBase('admissionYear')} font-bold font-mono-num`}
                      >
                        {admissionYearOptions.map((yr) => (
                          <option key={yr} value={yr}>
                            {fmtDigits(yr, language)}
                          </option>
                        ))}
                      </select>
                      {validationErrors.admissionYear && (
                        <p className="text-[11px] font-bold text-rose-600 mt-1">
                          {validationErrors.admissionYear}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Immediately Revealed Single Previous School Name Input for Any Class Other Than "Play" */}
                  {!isPlayClass && (
                    <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 p-3">
                      <label className="block text-xs font-bold text-indigo-950 mb-1 inline-flex items-center gap-1.5">
                        <School className="w-3.5 h-3.5 text-indigo-600" />
                        {tx(
                          language,
                          'Previous School Name (পূর্ববর্তী বিদ্যালয়ের নাম)',
                          'পূর্ববর্তী বিদ্যালয়ের নাম (Previous School Name)'
                        )}
                      </label>
                      <input
                        type="text"
                        value={form.previousSchool}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, previousSchool: e.target.value }))
                        }
                        placeholder=""
                        className="w-full h-11 px-3.5 rounded-xl bg-white border border-indigo-200 focus:border-[#1877F2] text-sm text-[#050505] focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* ============================================================ */}
            {/* SECTION 2: PARENTS INFORMATION (MANDATORY BANGLA & ENGLISH)  */}
            {/* ============================================================ */}
            <div className="rounded-2xl border border-[#E4E6EB] bg-[#F7F8FA]/60 p-3.5 sm:p-4 space-y-3.5">
              <h3 className="text-xs sm:text-sm font-extrabold text-[#0B3B8C] inline-flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#1877F2]" />
                {tx(
                  language,
                  '2. Parents Information (Mandatory)',
                  '২. পিতা-মাতার তথ্য (বাধ্যতামূলক)'
                )}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Father's Name (Bangla) * */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Father's Name (Bangla)", 'পিতার নাম (বাংলায়)')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.fatherNameBn}
                    onChange={(e) => {
                      setForm((p) => ({ ...p, fatherNameBn: e.target.value }));
                      clearFieldError('fatherNameBn');
                    }}
                    placeholder=""
                    className={inputBase('fatherNameBn')}
                  />
                  {validationErrors.fatherNameBn && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.fatherNameBn}
                    </p>
                  )}
                </div>

                {/* Father's Name (English) * */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Father's Name (English)", 'পিতার নাম (ইংরেজিতে)')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.fatherName}
                    onChange={(e) => {
                      setForm((p) => ({
                        ...p,
                        fatherName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                      }));
                      clearFieldError('fatherName');
                    }}
                    onBlur={() =>
                      setForm((p) => ({ ...p, fatherName: formatTitleCaseName(p.fatherName) }))
                    }
                    placeholder=""
                    className={inputBase('fatherName')}
                  />
                  {validationErrors.fatherName && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.fatherName}
                    </p>
                  )}
                </div>

                {/* Mother's Name (Bangla) * */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Mother's Name (Bangla)", 'মাতার নাম (বাংলায়)')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.motherNameBn}
                    onChange={(e) => {
                      setForm((p) => ({ ...p, motherNameBn: e.target.value }));
                      clearFieldError('motherNameBn');
                    }}
                    placeholder=""
                    className={inputBase('motherNameBn')}
                  />
                  {validationErrors.motherNameBn && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.motherNameBn}
                    </p>
                  )}
                </div>

                {/* Mother's Name (English) * */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Mother's Name (English)", 'মাতার নাম (ইংরেজিতে)')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.motherName}
                    onChange={(e) => {
                      setForm((p) => ({
                        ...p,
                        motherName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                      }));
                      clearFieldError('motherName');
                    }}
                    onBlur={() =>
                      setForm((p) => ({ ...p, motherName: formatTitleCaseName(p.motherName) }))
                    }
                    placeholder=""
                    className={inputBase('motherName')}
                  />
                  {validationErrors.motherName && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.motherName}
                    </p>
                  )}
                </div>

                {/* Father's NID Number */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Father's NID Number", 'পিতার এনআইডি নম্বর')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={30}
                    value={form.fatherNidNo}
                    onChange={(e) => setForm((p) => ({ ...p, fatherNidNo: e.target.value }))}
                    placeholder=""
                    className={`${inputBase()} font-mono-num`}
                  />
                </div>

                {/* Mother's NID Number */}
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Mother's NID Number", 'মাতার এনআইডি নম্বর')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={30}
                    value={form.motherNidNo}
                    onChange={(e) => setForm((p) => ({ ...p, motherNidNo: e.target.value }))}
                    placeholder=""
                    className={`${inputBase()} font-mono-num`}
                  />
                </div>

                {/* Parents' Mobile Number * with Country Short Name + Dial Code (BD +880) */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, "Parents' Mobile Number", 'পিতা-মাতার মোবাইল নম্বর')}{' '}
                    <span className="text-rose-600 font-extrabold">*</span>
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={form.phoneCode}
                      onChange={(e) => setForm((p) => ({ ...p, phoneCode: e.target.value }))}
                      aria-label={tx(language, 'Country Code', 'কান্ট্রি কোড')}
                      className="h-11 px-2.5 rounded-xl bg-[#F0F2F5] border border-slate-200 text-xs font-extrabold font-mono-num text-[#050505] shrink-0 focus:outline-none focus:bg-white focus:border-[#1877F2]"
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
                      onChange={(e) => {
                        const parsed = parseSmartPhoneInput(e.target.value, form.phoneCode);
                        setForm((p) => ({
                          ...p,
                          phoneCode: parsed.phoneCode,
                          phoneNumber: parsed.phoneNumber,
                        }));
                        clearFieldError('phoneNumber');
                      }}
                      placeholder=""
                      className={`flex-1 ${inputBase('phoneNumber')} font-mono-num`}
                    />
                  </div>
                  {validationErrors.phoneNumber && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      {validationErrors.phoneNumber}
                    </p>
                  )}
                  <p className="text-[11px] text-[#65676B] mt-1">
                    {tx(
                      language,
                      'Multiple siblings (brothers/sisters) can use the same guardian mobile number — each child gets a separate Student ID & profile.',
                      'একাধিক আপন ভাই-বোন একই অভিভাবকের মোবাইল নম্বর ব্যবহার করতে পারবে — প্রতিটি শিক্ষার্থীর জন্য সম্পূর্ণ আলাদা আইডি ও প্রোফাইল থাকবে।'
                    )}
                  </p>
                  {(() => {
                    if (form.phoneNumber.replace(/\D/g, '').length < 7) return null;
                    const liveFormSiblings = findExistingSiblingsByPhone(
                      {
                        phoneCode: form.phoneCode,
                        phoneNumber: form.phoneNumber,
                        fatherName: form.fatherName,
                        motherName: form.motherName,
                      },
                      students
                    );
                    if (liveFormSiblings.length === 0) return null;
                    return (
                      <div className="mt-2">
                        <SiblingsInSchoolCard
                          siblings={liveFormSiblings}
                          language={language}
                          compact
                          titleOverride={tx(
                            language,
                            'Siblings Already Studying Here (বিদ্যালয়ে আপন ভাই-বোন)',
                            'এই নম্বরে বিদ্যালয়ে অধ্যয়নরত ভাই-বোন'
                          )}
                          onOpenSibling={
                            effectiveRole !== 'student'
                              ? (sib) => openEntityProfile({ kind: 'student', studentId: sib.id })
                              : undefined
                          }
                        />
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* ============================================================ */}
            {/* SECTION 3: SIDE-BY-SIDE PRESENT & PERMANENT ADDRESS          */}
            {/* ============================================================ */}
            <div className="space-y-2">
              <h3 className="text-xs sm:text-sm font-extrabold text-[#0B3B8C] inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#1877F2]" />
                {tx(language, '3. Present & Permanent Address', '৩. বর্তমান ও স্থায়ী ঠিকানা')}
              </h3>
              <AddressFieldsGroup
                presentAddress={form.presentAddress}
                permanentAddress={form.permanentAddress}
                sameAsPresent={form.sameAsPresentAddress}
                onChangePresent={(presentAddress) => setForm((p) => ({ ...p, presentAddress }))}
                onChangePermanent={(permanentAddress) =>
                  setForm((p) => ({ ...p, permanentAddress }))
                }
                onToggleSameAsPresent={(sameAsPresentAddress) =>
                  setForm((p) => ({ ...p, sameAsPresentAddress }))
                }
                sideBySide
              />
            </div>

            {/* ============================================================ */}
            {/* SECTION 4: CHECKBOX-TRIGGERED OTHER GUARDIAN SECTION         */}
            {/* ============================================================ */}
            <div className="rounded-2xl border border-[#E4E6EB] bg-[#F7F8FA]/60 p-3.5 sm:p-4 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.hasOtherGuardian}
                  onChange={(e) => handleToggleOtherGuardian(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-400 text-[#1877F2] focus:ring-[#1877F2]"
                />
                <span className="text-xs sm:text-sm font-extrabold text-[#0B3B8C] inline-flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-[#1877F2] shrink-0" />
                  {tx(
                    language,
                    'Other Guardian (অন্যান্য অভিভাবক — পিতা/মাতা ব্যতীত)',
                    'অন্যান্য অভিভাবক — পিতা/মাতা ব্যতীত (Other Guardian)'
                  )}
                </span>
              </label>

              {form.hasOtherGuardian && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                  {/* 1. Guardian Name * */}
                  <div>
                    <label className="block text-xs font-bold text-[#050505] mb-1">
                      {tx(language, 'Guardian Name (অভিভাবকের নাম)', 'অভিভাবকের নাম (Guardian Name)')}{' '}
                      <span className="text-rose-600 font-extrabold">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={form.guardianName}
                      onChange={(e) => {
                        setForm((p) => ({
                          ...p,
                          guardianName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                        }));
                        clearFieldError('guardianName');
                      }}
                      onBlur={() =>
                        setForm((p) => ({ ...p, guardianName: formatTitleCaseName(p.guardianName) }))
                      }
                      placeholder=""
                      className={`w-full h-11 px-3.5 rounded-xl text-sm focus:outline-none ${
                        validationErrors.guardianName
                          ? 'bg-rose-50 border-2 border-rose-500 text-rose-950'
                          : 'bg-white border border-slate-300 focus:border-[#1877F2] text-[#050505]'
                      }`}
                    />
                    {validationErrors.guardianName && (
                      <p className="text-[11px] font-bold text-rose-600 mt-1">
                        {validationErrors.guardianName}
                      </p>
                    )}
                  </div>

                  {/* 2. Guardian Mobile Number * with Country Short Name + Dial Code (BD +880) */}
                  <div>
                    <label className="block text-xs font-bold text-[#050505] mb-1">
                      {tx(
                        language,
                        'Guardian Mobile Number (অভিভাবকের মোবাইল নম্বর)',
                        'অভিভাবকের মোবাইল নম্বর (Guardian Mobile)'
                      )}{' '}
                      <span className="text-rose-600 font-extrabold">*</span>
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={form.guardianPhoneCode}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, guardianPhoneCode: e.target.value }))
                        }
                        aria-label={tx(language, 'Guardian Country Code', 'অভিভাবকের কান্ট্রি কোড')}
                        className="h-11 px-2.5 rounded-xl bg-white border border-slate-300 text-xs font-extrabold font-mono-num text-[#050505] shrink-0 focus:outline-none focus:border-[#1877F2]"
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
                        value={form.guardianPhoneNumber}
                        onChange={(e) => {
                          const parsed = parseSmartPhoneInput(e.target.value, form.guardianPhoneCode);
                          setForm((p) => ({
                            ...p,
                            guardianPhoneCode: parsed.phoneCode,
                            guardianPhoneNumber: parsed.phoneNumber,
                          }));
                          clearFieldError('guardianPhoneNumber');
                        }}
                        placeholder=""
                        className={`flex-1 h-11 px-3.5 rounded-xl text-sm font-mono-num focus:outline-none ${
                          validationErrors.guardianPhoneNumber
                            ? 'bg-rose-50 border-2 border-rose-500 text-rose-950'
                            : 'bg-white border border-slate-300 focus:border-[#1877F2] text-[#050505]'
                        }`}
                      />
                    </div>
                    {validationErrors.guardianPhoneNumber && (
                      <p className="text-[11px] font-bold text-rose-600 mt-1">
                        {validationErrors.guardianPhoneNumber}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* ============================================================ */}
            {/* SUPPORTING DOCUMENTS (BIRTH CERT & PARENTS NID UPLOAD)       */}
            {/* ============================================================ */}
            <DocumentUploadSection
              mode="student"
              identityDocType={form.identityDocType}
              identityDoc={form.identityDoc}
              fatherNidDoc={form.fatherNidDoc}
              motherNidDoc={form.motherNidDoc}
              nidDocuments={form.nidDocuments}
              onChangeIdentityDocType={(identityDocType) =>
                setForm((p) => ({ ...p, identityDocType }))
              }
              onChangeIdentityDoc={(identityDoc) => setForm((p) => ({ ...p, identityDoc }))}
              onChangeFatherNidDoc={(fatherNidDoc) => setForm((p) => ({ ...p, fatherNidDoc }))}
              onChangeMotherNidDoc={(motherNidDoc) => setForm((p) => ({ ...p, motherNidDoc }))}
              onChangeNidDocuments={(nidDocuments) => setForm((p) => ({ ...p, nidDocuments }))}
            />

            {/* Submit Button */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold text-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {verifying
                      ? tx(
                          language,
                          'Verifying Documents & Checking Spelling...',
                          'নথিপত্র ও বানান যাচাই করা হচ্ছে...'
                        )
                      : tx(language, 'Submitting Application...', 'আবেদন জমা হচ্ছে...')}
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    {tx(language, 'Submit Admission Application', 'ভর্তি আবেদন জমা দিন')}
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================== */}
      {/* APPLICATIONS QUEUE WITH A4 PDF DOWNLOAD, VERIFICATION & APPROVAL   */}
      {/* ================================================================== */}
      <div className="bg-white rounded-2xl border border-[#E4E6EB] shadow-xs p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 className="text-base font-extrabold text-[#050505]">
              {tx(language, 'Pending Admission Applications', 'অপেক্ষমাণ ভর্তি আবেদন তালিকা')} (
              {fmtDigits(visibleAdmissions.length, language)})
            </h3>
            <p className="text-[11px] text-[#65676B] mt-0.5">
              {tx(
                language,
                'Only pending applications appear here. Approved students move automatically to Students -> Student Profile (Admission & Academic History).',
                'শুধুমাত্র অপেক্ষমাণ আবেদনগুলো এখানে দেখানো হয়। অনুমোদিত শিক্ষার্থীদের ভর্তি ফরম ও কাগজপত্র Students -> Student Profile-এ সংরক্ষিত থাকে।'
              )}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
            {fmtDigits(visibleAdmissions.length, language)}{' '}
            {tx(language, 'pending', 'অপেক্ষমাণ')}
          </span>
        </div>

        {visibleAdmissions.length === 0 ? (
          <div className="text-center py-8 space-y-1">
            <p className="text-sm font-bold text-[#050505]">
              {tx(language, 'No pending admission applications.', 'কোনো অপেক্ষমাণ ভর্তি আবেদন নেই।')}
            </p>
            <p className="text-xs text-[#65676B]">
              {tx(
                language,
                'Approved applications are preserved inside each enrolled student\'s Profile under Students.',
                'অনুমোদিত ভর্তি আবেদন, ফরম ও কাগজপত্র Students তালিকায় সংশ্লিষ্ট শিক্ষার্থীর প্রোফাইলে সংরক্ষিত আছে।'
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleAdmissions.map((adm) => {
              const unresolved = getUnresolvedMismatches(adm);
              const flagged = hasUnresolvedMismatches(adm);
              const feeAmt = adm.admissionFeeAmount ?? 0;
              const feeStatus = adm.admissionFeeStatus || 'unpaid';
              const feePaid = adm.admissionFeePaidAmount ?? 0;
              const isCardDownloading = downloadingCardId === adm.id;
              const admSiblings = findExistingSiblingsByPhone(
                {
                  normalizedPhone: adm.normalizedPhone,
                  phoneCode: adm.phoneCode,
                  phoneNumber: adm.phoneNumber,
                  fatherName: adm.fatherName,
                  motherName: adm.motherName,
                },
                students
              ).filter(
                (sib) =>
                  !(
                    adm.status === 'approved' &&
                    sib.fullName.trim().toLowerCase() === adm.applicantName.trim().toLowerCase() &&
                    sib.className === adm.appliedClass
                  )
              );

              return (
                <div
                  key={adm.id}
                  className={`p-3.5 rounded-xl border space-y-2.5 ${
                    flagged
                      ? 'bg-rose-50/70 border-rose-300 ring-1 ring-rose-200'
                      : 'bg-[#F7F8FA] border-[#E4E6EB]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {adm.studentPhotoUrl && (
                        <img
                          src={adm.studentPhotoUrl}
                          alt={adm.applicantName}
                          loading="lazy"
                          decoding="async"
                          className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-[#050505]">
                            {adm.applicantName}
                            {adm.applicantNameBn ? ` (${adm.applicantNameBn})` : ''}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[#E7F3FF] text-[#1877F2] text-[11px] font-bold">
                            {tx(language, 'Class', 'শ্রেণি')}:{' '}
                            {localizeClassName(adm.appliedClass, language)}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[11px] font-bold font-mono-num">
                            {tx(language, 'Session', 'শিক্ষাবর্ষ')}:{' '}
                            {fmtDigits(
                              extractEducationYear(adm.admissionYear || defaultAdmissionYear),
                              language
                            )}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              adm.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {adm.status === 'approved'
                              ? tx(language, 'Approved & Enrolled', 'অনুমোদিত ও ভর্তি সম্পন্ন')
                              : tx(language, 'Pending Approval', 'অনুমোদনের অপেক্ষায়')}
                          </span>
                          {flagged && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-extrabold inline-flex items-center gap-1">
                              <ShieldAlert className="w-3 h-3" />
                              {tx(
                                language,
                                `${unresolved.length || 1} Mismatch Alert`,
                                `${fmtDigits(unresolved.length || 1, 'bn')}টি অমিল সতর্কতা`
                              )}
                            </span>
                          )}
                          {!flagged && adm.verificationStatus === 'verified' && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" />
                              {tx(language, 'Docs Verified', 'নথি যাচাইকৃত')}
                            </span>
                          )}
                          <SiblingBadge count={admSiblings.length} language={language} compact />
                        </div>

                        <p className="text-xs text-[#65676B] mt-1">
                          {tx(language, 'Father:', 'পিতা:')}{' '}
                          {adm.fatherName || adm.fatherNameBn || '—'} ·{' '}
                          {tx(language, 'Mother:', 'মাতা:')}{' '}
                          {adm.motherName || adm.motherNameBn || '—'}
                        </p>
                        <p className="text-xs text-[#65676B] mt-0.5">
                          {tx(language, 'Mobile:', 'মোবাইল:')}{' '}
                          <span className="font-mono-num font-semibold text-[#050505]">
                            {formatCountryPhoneDisplay(
                              adm.phoneCode,
                              adm.phoneNumber,
                              adm.normalizedPhone
                            )}
                          </span>
                          {(adm.guardianPhoneNumber || adm.guardianNormalizedPhone) && (
                            <>
                              {' '}
                              · {tx(language, 'Other Guardian', 'অন্যান্য অভিভাবক')} (
                              {adm.guardianName}):{' '}
                              <span className="font-mono-num font-semibold text-[#050505]">
                                {formatCountryPhoneDisplay(
                                  adm.guardianPhoneCode,
                                  adm.guardianPhoneNumber,
                                  adm.guardianNormalizedPhone
                                )}
                              </span>
                            </>
                          )}
                        </p>
                        {(adm.birthCertificateNo || adm.fatherNidNo || adm.motherNidNo) && (
                          <p className="text-[11px] text-[#65676B] mt-0.5 font-mono-num">
                            {adm.birthCertificateNo && (
                              <span>
                                {tx(language, 'Birth Reg:', 'জন্ম নিবন্ধন:')}{' '}
                                {adm.birthCertificateNo}
                              </span>
                            )}
                            {adm.fatherNidNo && (
                              <span>
                                {adm.birthCertificateNo ? ' · ' : ''}
                                {tx(language, 'Father NID:', 'পিতার এনআইডি:')} {adm.fatherNidNo}
                              </span>
                            )}
                            {adm.motherNidNo && (
                              <span>
                                {adm.birthCertificateNo || adm.fatherNidNo ? ' · ' : ''}
                                {tx(language, 'Mother NID:', 'মাতার এনআইডি:')} {adm.motherNidNo}
                              </span>
                            )}
                          </p>
                        )}
                        {adm.previousSchool && (
                          <p className="text-[11px] text-indigo-800 font-semibold mt-0.5">
                            {tx(language, 'Previous School:', 'পূর্ববর্তী বিদ্যালয়:')}{' '}
                            {adm.previousSchool}
                          </p>
                        )}
                        {(formatStructuredAddress(adm.presentAddress) || adm.address) && (
                          <p className="text-[11px] text-[#65676B] mt-0.5 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#1877F2] shrink-0" />
                            <span>
                              {tx(language, 'Present:', 'বর্তমান:')}{' '}
                              {formatStructuredAddress(adm.presentAddress) || adm.address}
                            </span>
                          </p>
                        )}

                        {canReviewAdmissions && adm.status === 'approved' && (feeAmt > 0 || feePaid > 0) && (
                          <div className="flex items-center gap-2 flex-wrap mt-1">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold font-mono-num ${
                                feeStatus === 'paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : feeStatus === 'partial'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {tx(language, 'Admission Fee:', 'ভর্তি ফি:')} ৳
                              {fmtDigits(
                                Math.max(0, feeAmt - (adm.admissionFeeDiscount ?? 0)),
                                language
                              )}{' '}
                              ·{' '}
                              {feeStatus === 'paid'
                                ? tx(language, 'Paid', 'পরিশোধিত')
                                : feeStatus === 'partial'
                                  ? tx(
                                      language,
                                      `Partial (৳${feePaid} paid)`,
                                      `আংশিক (৳${fmtDigits(feePaid, 'bn')} জমা)`
                                    )
                                  : tx(language, 'Unpaid', 'অপরিশোধিত')}
                              {adm.admissionFeePaymentMethod && feePaid > 0
                                ? ` · ${adm.admissionFeePaymentMethod}`
                                : ''}
                            </span>
                            {adm.admissionFeeReceiptNo && (() => {
                              const matchedReceipt = fees.find(
                                (f) => f.receiptNo === adm.admissionFeeReceiptNo
                              );
                              return matchedReceipt ? (
                                <button
                                  type="button"
                                  onClick={() => void openAdmissionReceiptPreview(matchedReceipt)}
                                  className="px-2 py-0.5 rounded-md bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-50 text-[11px] font-bold inline-flex items-center gap-1"
                                >
                                  <Receipt className="w-3 h-3" />
                                  {adm.admissionFeeReceiptNo}
                                </button>
                              ) : null;
                            })()}
                          </div>
                        )}

                        <p className="text-[11px] text-[#65676B] mt-1">
                          {tx(language, 'Applied', 'আবেদনের সময়')}: {formatTimestamp(adm.createdAt)}
                        </p>
                        {admSiblings.length > 0 && (
                          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[11px]">
                            <span className="font-bold text-indigo-800">
                              {tx(language, 'Siblings in School (ভাই-বোন):', 'বিদ্যালয়ে ভাই-বোন:')}
                            </span>
                            {admSiblings.map((sib) => (
                              <button
                                key={sib.id}
                                type="button"
                                onClick={() => {
                                  if (effectiveRole !== 'student') {
                                    openEntityProfile({ kind: 'student', studentId: sib.id });
                                  }
                                }}
                                className={`px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold ${
                                  effectiveRole !== 'student' ? 'hover:bg-indigo-100 cursor-pointer' : 'cursor-default'
                                }`}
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

                    {/* Action Buttons */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => openA4FormPreview(admissionRecordToPdfInput(adm))}
                        className="min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-300 hover:border-[#1877F2] text-slate-700 hover:text-[#1877F2] text-xs font-bold inline-flex items-center gap-1"
                        title={tx(language, 'Preview A4 Admission Form', 'A4 ভর্তি ফরম দেখুন')}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {tx(language, 'Form', 'ফরম')}
                      </button>
                      <button
                        type="button"
                        disabled={isCardDownloading}
                        onClick={() =>
                          handleDirectDownloadPdf(admissionRecordToPdfInput(adm), adm.id)
                        }
                        className="min-h-[34px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1"
                        title={tx(language, 'Download Filled A4 PDF', 'পূরণকৃত A4 PDF ডাউনলোড')}
                      >
                        {isCardDownloading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {tx(language, 'A4 PDF', 'A4 PDF')}
                      </button>

                      {adm.status === 'pending' && canReviewAdmissions && (
                        <>
                          <button
                            type="button"
                            onClick={() => openReviewModal(adm)}
                            className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 ${
                              flagged
                                ? 'bg-amber-500 hover:bg-amber-600 text-white'
                                : 'bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2]'
                            }`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            {flagged
                              ? tx(language, 'Review & Fix', 'পর্যালোচনা ও সংশোধন')
                              : tx(language, 'Edit', 'সম্পাদনা')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setApproveTarget(adm)}
                            className="min-h-[34px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {tx(language, 'Approve', 'অনুমোদন')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectTarget(adm)}
                            className="min-h-[34px] px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {tx(language, 'Reject', 'বাতিল')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Uploaded Document Quick Preview Pills */}
                  {(adm.identityDoc ||
                    adm.fatherNidDoc ||
                    adm.motherNidDoc ||
                    (adm.nidDocuments && adm.nidDocuments.length > 0)) && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {adm.identityDoc && (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(adm.identityDoc!)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-[#E4E6EB] hover:border-[#1877F2] text-[11px] font-bold text-[#050505] inline-flex items-center gap-1"
                        >
                          <FileText className="w-3 h-3 text-[#1877F2]" />
                          {adm.identityDocType === 'nid'
                            ? tx(language, 'Student NID', 'শিক্ষার্থীর এনআইডি')
                            : tx(language, 'Birth Certificate', 'জন্ম নিবন্ধন')}
                        </button>
                      )}
                      {adm.fatherNidDoc && (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(adm.fatherNidDoc!)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-[#E4E6EB] hover:border-emerald-500 text-[11px] font-bold text-[#050505] inline-flex items-center gap-1"
                        >
                          <FileText className="w-3 h-3 text-emerald-600" />
                          {tx(language, "Father's NID", 'পিতার এনআইডি')}
                        </button>
                      )}
                      {adm.motherNidDoc && (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(adm.motherNidDoc!)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-[#E4E6EB] hover:border-violet-500 text-[11px] font-bold text-[#050505] inline-flex items-center gap-1"
                        >
                          <FileText className="w-3 h-3 text-violet-600" />
                          {tx(language, "Mother's NID", 'মাতার এনআইডি')}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Red-Marked Mismatch Details Panel */}
                  {flagged && unresolved.length > 0 && (
                    <div className="rounded-xl bg-white border-2 border-rose-300 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-700">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>
                          {tx(
                            language,
                            'Red-Marked Verification Errors (Review Required Before Approval)',
                            'লাল চিহ্নিত যাচাই ত্রুটি (অনুমোদনের আগে সংশোধন প্রয়োজন)'
                          )}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {unresolved.map((m, idx) => (
                          <div
                            key={`${m.field}-${idx}`}
                            className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-extrabold text-rose-800">
                                {language === 'bn' ? m.labelBn || m.labelEn : m.labelEn}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold uppercase">
                                {m.documentSource}
                              </span>
                            </div>
                            <p className="text-rose-900 font-semibold mt-1">
                              {language === 'bn' ? m.issueBn || m.issueEn : m.issueEn}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Override Audit Note if approved with override */}
                  {adm.approvalOverrideReason && (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                      <span className="font-bold">
                        {tx(language, 'Override Approval Note:', 'বিশেষ অনুমোদনের কারণ:')}
                      </span>{' '}
                      {adm.approvalOverrideReason}
                      {adm.approvalOverrideBy ? ` — ${adm.approvalOverrideBy}` : ''}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ================================================================== */}
      {/* ADMIN / HEADTEACHER REVIEW & FIX RED-MARKED ERRORS MODAL           */}
      {/* ================================================================== */}
      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/65 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-contain"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[100dvh] sm:max-h-[92dvh] flex flex-col my-auto">
            <div className="px-5 py-4 border-b border-[#E4E6EB] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base font-extrabold text-[#050505]">
                  {tx(
                    language,
                    'Review & Edit Admission Application',
                    'ভর্তি আবেদন পর্যালোচনা ও সংশোধন'
                  )}
                </h3>
                <p className="text-xs text-[#65676B]">
                  {tx(
                    language,
                    'Fields highlighted in red had mismatches or typing issues against uploaded documents.',
                    'লাল চিহ্নিত ঘরগুলোতে আপলোডকৃত নথির সাথে অমিল পাওয়া গেছে।'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="w-8 h-8 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#050505]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveResolved}
              className="flex-1 min-h-0 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain p-5 pb-[120px] space-y-4"
            >
              {(reviewTarget.identityDoc ||
                reviewTarget.fatherNidDoc ||
                reviewTarget.motherNidDoc) && (
                <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#E4E6EB]">
                  <span className="text-xs font-bold text-[#65676B]">
                    {tx(language, 'Compare Documents:', 'নথি দেখুন:')}
                  </span>
                  {reviewTarget.identityDoc && (
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(reviewTarget.identityDoc!)}
                      className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-xs font-bold text-[#1877F2] inline-flex items-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      {reviewTarget.identityDocType === 'nid'
                        ? tx(language, 'Student NID', 'শিক্ষার্থীর এনআইডি')
                        : tx(language, 'Birth Certificate', 'জন্ম নিবন্ধন')}
                    </button>
                  )}
                  {reviewTarget.fatherNidDoc && (
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(reviewTarget.fatherNidDoc!)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 inline-flex items-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      {tx(language, "Father's NID", 'পিতার এনআইডি')}
                    </button>
                  )}
                  {reviewTarget.motherNidDoc && (
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(reviewTarget.motherNidDoc!)}
                      className="px-2.5 py-1 rounded-lg bg-violet-50 border border-violet-200 text-xs font-bold text-violet-800 inline-flex items-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      {tx(language, "Mother's NID", 'মাতার এনআইডি')}
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('applicantNameBn') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, 'Student Full Name (Bangla)', 'শিক্ষার্থীর পূর্ণ নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.applicantNameBn}
                    onChange={(e) =>
                      setReviewForm((p) => ({ ...p, applicantNameBn: e.target.value }))
                    }
                    className={`w-full h-10 px-3 rounded-xl text-sm ${
                      isReviewFieldFlagged('applicantNameBn')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                  {getReviewFieldIssue('applicantNameBn') && (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1">
                      {language === 'bn'
                        ? getReviewFieldIssue('applicantNameBn')!.issueBn
                        : getReviewFieldIssue('applicantNameBn')!.issueEn}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('applicantName') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(
                      language,
                      'Student Full Name (English) *',
                      'শিক্ষার্থীর পূর্ণ নাম (ইংরেজিতে) *'
                    )}
                  </label>
                  <input
                    type="text"
                    required
                    value={reviewForm.applicantName}
                    onChange={(e) =>
                      setReviewForm((p) => ({
                        ...p,
                        applicantName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                      }))
                    }
                    onBlur={() =>
                      setReviewForm((p) => ({ ...p, applicantName: formatTitleCaseName(p.applicantName) }))
                    }
                    className={`w-full h-10 px-3 rounded-xl text-sm ${
                      isReviewFieldFlagged('applicantName')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                  {getReviewFieldIssue('applicantName') && (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1">
                      {language === 'bn'
                        ? getReviewFieldIssue('applicantName')!.issueBn
                        : getReviewFieldIssue('applicantName')!.issueEn}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('fatherNameBn') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, "Father's Name (Bangla)", 'পিতার নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.fatherNameBn}
                    onChange={(e) => setReviewForm((p) => ({ ...p, fatherNameBn: e.target.value }))}
                    className={`w-full h-10 px-3 rounded-xl text-sm ${
                      isReviewFieldFlagged('fatherNameBn')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('fatherName') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, "Father's Name (English)", 'পিতার নাম (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.fatherName}
                    onChange={(e) =>
                      setReviewForm((p) => ({
                        ...p,
                        fatherName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                      }))
                    }
                    onBlur={() =>
                      setReviewForm((p) => ({ ...p, fatherName: formatTitleCaseName(p.fatherName) }))
                    }
                    className={`w-full h-10 px-3 rounded-xl text-sm ${
                      isReviewFieldFlagged('fatherName')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('motherNameBn') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, "Mother's Name (Bangla)", 'মাতার নাম (বাংলায়)')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.motherNameBn}
                    onChange={(e) => setReviewForm((p) => ({ ...p, motherNameBn: e.target.value }))}
                    className={`w-full h-10 px-3 rounded-xl text-sm ${
                      isReviewFieldFlagged('motherNameBn')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('motherName') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, "Mother's Name (English)", 'মাতার নাম (ইংরেজিতে)')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.motherName}
                    onChange={(e) =>
                      setReviewForm((p) => ({
                        ...p,
                        motherName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                      }))
                    }
                    onBlur={() =>
                      setReviewForm((p) => ({ ...p, motherName: formatTitleCaseName(p.motherName) }))
                    }
                    className={`w-full h-10 px-3 rounded-xl text-sm ${
                      isReviewFieldFlagged('motherName')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, 'Birth Certificate No.', 'জন্ম নিবন্ধন নম্বর')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.birthCertificateNo}
                    onChange={(e) =>
                      setReviewForm((p) => ({ ...p, birthCertificateNo: e.target.value }))
                    }
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, "Father's NID No.", 'পিতার এনআইডি নম্বর')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.fatherNidNo}
                    onChange={(e) => setReviewForm((p) => ({ ...p, fatherNidNo: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, "Mother's NID No.", 'মাতার এনআইডি নম্বর')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.motherNidNo}
                    onChange={(e) => setReviewForm((p) => ({ ...p, motherNidNo: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                  />
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('dateOfBirth') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, 'Date of Birth', 'জন্ম তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={reviewForm.dateOfBirth}
                    onChange={(e) => setReviewForm((p) => ({ ...p, dateOfBirth: e.target.value }))}
                    className={`w-full h-10 px-3 rounded-xl text-sm font-mono-num ${
                      isReviewFieldFlagged('dateOfBirth')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, 'Applied Class', 'ভর্তির শ্রেণি')}
                  </label>
                  <select
                    value={reviewForm.appliedClass}
                    onChange={(e) => setReviewForm((p) => ({ ...p, appliedClass: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                  >
                    {CLASS_LIST.map((c) => (
                      <option key={c} value={c}>
                        {localizeClassName(c, language)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, 'Education Year / Session', 'শিক্ষাবর্ষ / সেশন')}
                  </label>
                  <select
                    value={reviewForm.admissionYear}
                    onChange={(e) =>
                      setReviewForm((p) => ({ ...p, admissionYear: e.target.value }))
                    }
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold font-mono-num"
                  >
                    {admissionYearOptions.map((yr) => (
                      <option key={yr} value={yr}>
                        {fmtDigits(yr, language)}
                      </option>
                    ))}
                  </select>
                </div>

                {reviewForm.appliedClass.toLowerCase() !== 'play' && (
                  <div>
                    <label className="block text-xs font-bold text-[#65676B] mb-1">
                      {tx(language, 'Previous School Name', 'পূর্ববর্তী বিদ্যালয়ের নাম')}
                    </label>
                    <input
                      type="text"
                      value={reviewForm.previousSchool}
                      onChange={(e) =>
                        setReviewForm((p) => ({ ...p, previousSchool: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, 'Guardian Name', 'অভিভাবকের নাম')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.guardianName}
                    onChange={(e) =>
                      setReviewForm((p) => ({
                        ...p,
                        guardianName: formatTitleCaseName(e.target.value, { preserveTrailingSpace: true }),
                      }))
                    }
                    onBlur={() =>
                      setReviewForm((p) => ({ ...p, guardianName: formatTitleCaseName(p.guardianName) }))
                    }
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, 'Guardian Mobile', 'অভিভাবকের মোবাইল')}
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={reviewForm.guardianPhoneCode}
                      onChange={(e) =>
                        setReviewForm((p) => ({ ...p, guardianPhoneCode: e.target.value }))
                      }
                      className="h-10 px-2 rounded-xl bg-[#F0F2F5] text-xs font-bold font-mono-num shrink-0"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      value={reviewForm.guardianPhoneNumber}
                      onChange={(e) =>
                        setReviewForm((p) => ({ ...p, guardianPhoneNumber: e.target.value }))
                      }
                      className="flex-1 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, 'Address', 'ঠিকানা')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.address}
                    onChange={(e) => setReviewForm((p) => ({ ...p, address: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E4E6EB]">
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={() => setReviewTarget(null)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505]"
                >
                  {tx(language, 'Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  disabled={savingReview}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  {savingReview
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Save & Mark Resolved', 'সংশোধন ও সমাধান সংরক্ষণ করুন')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Headteacher / Admin Approval Modal */}
      {approveTarget && (
        <AdmissionApprovalModal
          admission={approveTarget}
          students={students}
          defaultSession={extractEducationYear(approveTarget.admissionYear || defaultAdmissionYear)}
          defaultAdmissionFee={
            resolveClassFeeStructure(
              settings,
              extractEducationYear(approveTarget.admissionYear || defaultAdmissionYear),
              approveTarget.appliedClass
            ).admissionFee
          }
          language={language}
          busy={approveBusy}
          onCancel={() => setApproveTarget(null)}
          onFixFirst={() => {
            const target = approveTarget;
            setApproveTarget(null);
            openReviewModal(target);
          }}
          onConfirmApprove={handleConfirmApprove}
        />
      )}

      {/* Official Auto-Filled A4 Admission Form Preview + PDF Download Modal (Mounted On Demand) */}
      {pdfPreviewOpen && (
        <UniversalDocumentPreviewModal
          open={pdfPreviewOpen}
          title={tx(language, 'Official A4 Admission Form', 'অফিসিয়াল A4 ভর্তি ফরম')}
          subtitle={pdfSubtitle}
          orientationBadge="A4 PORTRAIT PDF"
          imageDataUrl={pdfRendered?.pngDataUrl || null}
          filename={pdfFilename.replace(/\.pdf$/i, '.png')}
          loading={pdfPreviewLoading}
          externalPrintUrl={pdfExternalPrintUrl}
          onDownloadPdf={async () => {
            if (!pdfRendered) return;
            const outcome = await downloadAdmissionFormPdf(
              pdfRendered,
              pdfFilename,
              pdfExternalPrintUrl
            );
            if (outcome !== 'cancelled') {
              pushToast(
                'success',
                tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
              );
            }
          }}
          downloadPdfLabel={tx(
            language,
            'Download Filled Admission Form (PDF)',
            'পূরণকৃত ভর্তি ফরম ডাউনলোড করুন (PDF)'
          )}
          onClose={() => setPdfPreviewOpen(false)}
        />
      )}

      {/* Generated Admission Fee Payment Receipt Preview & PDF Download Modal (Mounted On Demand) */}
      {receiptPreview.open && (
        <UniversalDocumentPreviewModal
          open={receiptPreview.open}
          title={tx(language, 'Admission Fee Payment Receipt', 'ভর্তি ফি পরিশোধের রসিদ')}
          subtitle={
            receiptPreview.receipt
              ? `${receiptPreview.receipt.receiptNo} · ${receiptPreview.receipt.studentName} · ৳${fmtDigits(receiptPreview.receipt.amount, language)} (${receiptPreview.receipt.paymentMethod})`
              : ''
          }
          orientationBadge="OFFICIAL RECEIPT"
          imageDataUrl={receiptPreview.imageDataUrl}
          filename={
            receiptPreview.receipt
              ? `Admission_Fee_Receipt_${receiptPreview.receipt.receiptNo}.png`
              : 'Admission_Fee_Receipt.png'
          }
          loading={receiptPreview.loading}
          externalPrintUrl={
            receiptPreview.receipt
              ? buildFeeReceiptPrintUrl({
                  receipt: receiptPreview.receipt,
                  settings,
                  language,
                  localizedFeeType: tx(language, 'Admission Fee', 'ভর্তি ফি'),
                  localizedPaymentMethod: receiptPreview.receipt.paymentMethod || 'Cash',
                })
              : undefined
          }
          onDownloadPdf={async () => {
            if (receiptPreview.receipt) {
              await handleDownloadAdmissionReceiptPdf(receiptPreview.receipt);
            }
          }}
          downloadPdfLabel={tx(
            language,
            'Download Admission Fee Receipt (PDF)',
            'ভর্তি ফি রসিদ ডাউনলোড করুন (PDF)'
          )}
          onClose={() =>
            setReceiptPreview({ open: false, receipt: null, imageDataUrl: null, loading: false })
          }
        />
      )}

      {previewDoc && <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}

      {/* Confirmation Alert + Permanent Deletion on Reject */}
      <ConfirmModal
        open={Boolean(rejectTarget)}
        title={tx(
          language,
          'Reject & Permanently Delete Application?',
          'ভর্তি আবেদন বাতিল ও স্থায়ীভাবে মুছে ফেলবেন?'
        )}
        message={tx(
          language,
          `Are you sure you want to reject the admission application for "${rejectTarget?.applicantName}"? Rejecting will permanently delete this application record and release its mobile number.`,
          `আপনি কি নিশ্চিত যে "${rejectTarget?.applicantNameBn || rejectTarget?.applicantName}"-এর ভর্তি আবেদন বাতিল করতে চান? বাতিল করলে আবেদনটি স্থায়ীভাবে মুছে যাবে।`
        )}
        confirmLabel={tx(language, 'Reject & Delete Permanently', 'বাতিল ও স্থায়ীভাবে মুছুন')}
        onCancel={() => setRejectTarget(null)}
        onConfirm={async () => {
          if (rejectTarget) {
            await rejectAndDeleteAdmission(rejectTarget);
            setRejectTarget(null);
          }
        }}
      />
    </div>
  );
};
