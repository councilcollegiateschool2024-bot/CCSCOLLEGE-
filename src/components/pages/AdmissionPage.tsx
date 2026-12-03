import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileText,
  Loader2,
  MapPin,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasAddressData,
} from '../../lib/bdLocations';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import { extractEducationYear, formatTimestamp, resolveClassFeeStructure } from '../../lib/utils';
import {
  CLASS_LIST,
  COUNTRY_CODES,
  type AdmissionFieldMismatch,
  type AdmissionRecord,
  type IdentityDocType,
  type StructuredAddress,
  type UploadedDocumentFile,
} from '../../types';
import { AddressFieldsGroup } from '../AddressFieldsGroup';
import { AdmissionOverrideModal } from '../AdmissionOverrideModal';
import { ConfirmModal } from '../ConfirmModal';
import { DocumentPreviewModal, DocumentUploadSection } from '../DocumentUploadSection';

interface VerifyDocumentsResponse {
  ok?: boolean;
  status?: 'verified' | 'mismatch' | 'unverified';
  mismatches?: AdmissionFieldMismatch[];
  summary?: string;
  ocrRan?: boolean;
  ocrError?: string;
  checkedAt?: string;
}

export const AdmissionPage: React.FC = () => {
  const {
    authUser,
    effectiveRole,
    language,
    settings,
    admissions,
    submitAdmission,
    updateAdmission,
    approveAdmission,
    rejectAndDeleteAdmission,
    pushToast,
  } = useSchool();

  const activeEduYear = extractEducationYear(settings.academicSession);

  const [form, setForm] = useState({
    applicantName: '',
    applicantNameBn: '',
    fatherName: '',
    fatherNameBn: '',
    motherName: '',
    motherNameBn: '',
    appliedClass: CLASS_LIST[0] as string,
    admissionYear: activeEduYear,
    dafEnabled: false,
    customAdmissionFee: '',
    dmfEnabled: false,
    customMonthlyFee: '',
    guardianName: '',
    phoneCode: '+880',
    phoneNumber: '',
    previousSchool: '',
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
  });
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [lastMismatchAlert, setLastMismatchAlert] = useState<{
    applicantName: string;
    mismatches: AdmissionFieldMismatch[];
    summary: string;
  } | null>(null);
  const [rejectTarget, setRejectTarget] = useState<AdmissionRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);

  // Admin/Headteacher Review & Fix Red-Marked Errors modal
  const [reviewTarget, setReviewTarget] = useState<AdmissionRecord | null>(null);
  const [reviewForm, setReviewForm] = useState({
    applicantNameBn: '',
    applicantName: '',
    fatherNameBn: '',
    fatherName: '',
    motherNameBn: '',
    motherName: '',
    appliedClass: CLASS_LIST[0] as string,
    guardianName: '',
    dateOfBirth: '',
    gender: 'Male',
    previousSchool: '',
    address: '',
  });
  const [savingReview, setSavingReview] = useState(false);

  // Override safeguard modal when Admin/Headteacher tries to approve with unresolved red-marked errors
  const [overrideTarget, setOverrideTarget] = useState<AdmissionRecord | null>(null);
  const [overrideBusy, setOverrideBusy] = useState(false);

  const canReviewAdmissions = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const visibleAdmissions =
    effectiveRole === 'student'
      ? admissions.filter((a) => a.submittedBy === authUser?.uid)
      : admissions;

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
      appliedClass: adm.appliedClass || CLASS_LIST[0],
      guardianName: adm.guardianName || '',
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
        appliedClass: reviewForm.appliedClass,
        guardianName: reviewForm.guardianName.trim(),
        dateOfBirth: reviewForm.dateOfBirth.trim(),
        gender: reviewForm.gender,
        previousSchool: reviewForm.previousSchool.trim(),
        address: reviewForm.address.trim(),
        markResolved: true,
      });
      setReviewTarget(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to save corrections', 'সংশোধন সংরক্ষণ করা যায়নি')
      );
    } finally {
      setSavingReview(false);
    }
  };

  const handleRequestApprove = async (adm: AdmissionRecord) => {
    if (hasUnresolvedMismatches(adm)) {
      setOverrideTarget(adm);
      return;
    }
    try {
      await approveAdmission(adm);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to approve admission', 'ভর্তি অনুমোদন করা যায়নি')
      );
    }
  };

  const handleConfirmOverrideApprove = async (overrideReason: string) => {
    if (!overrideTarget) return;
    setOverrideBusy(true);
    try {
      await approveAdmission(overrideTarget, { overrideReason });
      setOverrideTarget(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to approve admission', 'ভর্তি অনুমোদন করা যায়নি')
      );
    } finally {
      setOverrideBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setVerifying(true);
    setLastMismatchAlert(null);

    const resolvedPermanent = form.sameAsPresentAddress
      ? form.presentAddress
      : form.permanentAddress;
    const formattedAddress = formatStructuredAddress(form.presentAddress) || form.address;

    let verificationStatus: AdmissionRecord['verificationStatus'] = 'unverified';
    let verificationMismatches: AdmissionFieldMismatch[] = [];
    let verificationSummary = '';
    let verificationCheckedAt = new Date().toISOString();

    try {
      // Cross-check typed fields against uploaded Birth Certificate / NID & Parents' NID
      try {
        const res = await fetch('/api/admissions/verify-documents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            applicantName: form.applicantName,
            applicantNameBn: form.applicantNameBn,
            fatherName: form.fatherName,
            fatherNameBn: form.fatherNameBn,
            motherName: form.motherName,
            motherNameBn: form.motherNameBn,
            dateOfBirth: form.dateOfBirth,
            phoneNumber: form.phoneNumber,
            identityDocType: form.identityDocType,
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
        // Proceed gracefully if document verification endpoint is temporarily unavailable
      } finally {
        setVerifying(false);
      }

      const submittedName = form.applicantNameBn.trim() || form.applicantName.trim();

      const parsedDaf =
        form.dafEnabled && form.customAdmissionFee.trim() !== ''
          ? Math.max(0, Math.min(1000000, Math.round(Number(form.customAdmissionFee) || 0)))
          : null;
      const parsedDmf =
        form.dmfEnabled && form.customMonthlyFee.trim() !== ''
          ? Math.max(0, Math.min(1000000, Math.round(Number(form.customMonthlyFee) || 0)))
          : null;

      await submitAdmission({
        applicantName: form.applicantName,
        applicantNameBn: form.applicantNameBn,
        fatherName: form.fatherName,
        fatherNameBn: form.fatherNameBn,
        motherName: form.motherName,
        motherNameBn: form.motherNameBn,
        appliedClass: form.appliedClass,
        admissionType: 'new_admission',
        admissionYear: extractEducationYear(form.admissionYear || activeEduYear),
        dafEnabled: form.dafEnabled && parsedDaf !== null,
        customAdmissionFee: form.dafEnabled ? parsedDaf : null,
        dmfEnabled: form.dmfEnabled && parsedDmf !== null,
        customMonthlyFee: form.dmfEnabled ? parsedDmf : null,
        guardianName: form.guardianName.trim() || form.fatherName.trim(),
        phoneCode: form.phoneCode,
        phoneNumber: form.phoneNumber,
        previousSchool: form.previousSchool,
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        address: formattedAddress,
        presentAddress: hasAddressData(form.presentAddress) ? form.presentAddress : undefined,
        permanentAddress: hasAddressData(resolvedPermanent) ? resolvedPermanent : undefined,
        sameAsPresentAddress: form.sameAsPresentAddress,
        identityDocType: form.identityDocType,
        identityDoc: form.identityDoc,
        fatherNidDoc: form.fatherNidDoc,
        motherNidDoc: form.motherNidDoc,
        nidDocuments: form.nidDocuments,
        verificationStatus,
        verificationMismatches,
        verificationSummary,
        verificationCheckedAt,
      });

      if (verificationMismatches.length > 0) {
        setLastMismatchAlert({
          applicantName: submittedName,
          mismatches: verificationMismatches,
          summary: verificationSummary,
        });
      }

      setForm({
        applicantName: '',
        applicantNameBn: '',
        fatherName: '',
        fatherNameBn: '',
        motherName: '',
        motherNameBn: '',
        appliedClass: CLASS_LIST[0] as string,
        admissionYear: activeEduYear,
        dafEnabled: false,
        customAdmissionFee: '',
        dmfEnabled: false,
        customMonthlyFee: '',
        guardianName: '',
        phoneCode: '+880',
        phoneNumber: '',
        previousSchool: '',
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
          : tx(language, 'Unable to submit admission', 'ভর্তি আবেদন জমা দেওয়া যায়নি')
      );
    } finally {
      setVerifying(false);
      setBusy(false);
    }
  };

  const reviewMismatches = reviewTarget ? getUnresolvedMismatches(reviewTarget) : [];
  const isReviewFieldFlagged = (fieldKey: string) =>
    reviewMismatches.some((m) => m.field === fieldKey);
  const getReviewFieldIssue = (fieldKey: string) =>
    reviewMismatches.find((m) => m.field === fieldKey);

  return (
    <div className="space-y-4 pb-6">
      {/* Admission Application Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-rose-600" />
          <div>
            <h2 className="text-base font-bold text-[#050505]">
              {tx(language, 'Admission Application', 'ভর্তি আবেদন')}
            </h2>
            <p className="text-xs text-[#65676B]">
              {tx(
                language,
                'Typed details are automatically verified against uploaded Birth Certificate & Parents NID. Any mismatch alerts Admin & Headteacher.',
                'টাইপ করা তথ্য স্বয়ংক্রিয়ভাবে সংযুক্ত জন্ম নিবন্ধন ও পিতা-মাতার এনআইডি-এর সাথে যাচাই করা হয়। কোনো অমিল থাকলে অ্যাডমিন ও প্রধান শিক্ষককে সতর্কবার্তা পাঠানো হয়।'
              )}
            </p>
          </div>
        </div>

        {/* Bilingual Student Name — Bangla FIRST, English immediately below */}
        <div className="space-y-2.5">
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, 'Student Full Name (in Bangla)', 'শিক্ষার্থীর পূর্ণ নাম (বাংলায়)')}
            </label>
            <input
              type="text"
              placeholder={tx(
                language,
                'Enter student name in Bangla',
                'বাংলায় শিক্ষার্থীর পূর্ণ নাম লিখুন'
              )}
              value={form.applicantNameBn}
              onChange={(e) => setForm((p) => ({ ...p, applicantNameBn: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, 'Student Full Name (in English) *', 'শিক্ষার্থীর পূর্ণ নাম (ইংরেজিতে) *')}
            </label>
            <input
              type="text"
              required
              placeholder={tx(
                language,
                'Enter student name in English *',
                'ইংরেজিতে শিক্ষার্থীর পূর্ণ নাম লিখুন *'
              )}
              value={form.applicantName}
              onChange={(e) => setForm((p) => ({ ...p, applicantName: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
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
              placeholder={tx(language, "Father's Name in Bangla", 'বাংলায় পিতার নাম')}
              value={form.fatherNameBn}
              onChange={(e) => setForm((p) => ({ ...p, fatherNameBn: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, "Father's Name (in English)", 'পিতার নাম (ইংরেজিতে)')}
            </label>
            <input
              type="text"
              placeholder={tx(language, "Father's Name in English", 'ইংরেজিতে পিতার নাম')}
              value={form.fatherName}
              onChange={(e) => setForm((p) => ({ ...p, fatherName: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, "Mother's Name (in Bangla)", 'মাতার নাম (বাংলায়)')}
            </label>
            <input
              type="text"
              placeholder={tx(language, "Mother's Name in Bangla", 'বাংলায় মাতার নাম')}
              value={form.motherNameBn}
              onChange={(e) => setForm((p) => ({ ...p, motherNameBn: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, "Mother's Name (in English)", 'মাতার নাম (ইংরেজিতে)')}
            </label>
            <input
              type="text"
              placeholder={tx(language, "Mother's Name in English", 'ইংরেজিতে মাতার নাম')}
              value={form.motherName}
              onChange={(e) => setForm((p) => ({ ...p, motherName: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, 'Applying For Class', 'আবেদনকৃত শ্রেণি')}
            </label>
            <select
              value={form.appliedClass}
              onChange={(e) => setForm((p) => ({ ...p, appliedClass: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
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
              {tx(language, 'Guardian Full Name *', 'অভিভাবকের পূর্ণ নাম *')}
            </label>
            <input
              type="text"
              required
              placeholder={tx(language, 'Guardian Full Name *', 'অভিভাবকের নাম লিখুন *')}
              value={form.guardianName}
              onChange={(e) => setForm((p) => ({ ...p, guardianName: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, 'Guardian Unique Mobile *', 'অভিভাবকের মোবাইল নম্বর *')}
            </label>
            <div className="flex gap-2">
              <select
                value={form.phoneCode}
                onChange={(e) => setForm((p) => ({ ...p, phoneCode: e.target.value }))}
                className="h-11 px-2.5 rounded-xl bg-[#F0F2F5] text-xs font-semibold shrink-0"
              >
                {COUNTRY_CODES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
              <input
                type="tel"
                required
                placeholder={tx(language, 'Mobile number *', 'মোবাইল নম্বর *')}
                value={form.phoneNumber}
                onChange={(e) => setForm((p) => ({ ...p, phoneNumber: e.target.value }))}
                className="flex-1 h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, 'Previous School Name', 'পূর্ববর্তী বিদ্যালয়ের নাম')}
            </label>
            <input
              type="text"
              placeholder={tx(language, 'Previous School Name', 'পূর্ববর্তী বিদ্যালয়ের নাম')}
              value={form.previousSchool}
              onChange={(e) => setForm((p) => ({ ...p, previousSchool: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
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
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] mb-1">
              {tx(language, 'Gender', 'লিঙ্গ')}
            </label>
            <select
              value={form.gender}
              onChange={(e) => setForm((p) => ({ ...p, gender: e.target.value }))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
            >
              <option value="Male">{tx(language, 'Male', 'ছাত্র')}</option>
              <option value="Female">{tx(language, 'Female', 'ছাত্রী')}</option>
            </select>
          </div>
        </div>

        {/* Direct Class Fee Structure with DAF & DMF Discount Checkboxes */}
        {(() => {
          const clsFee = resolveClassFeeStructure(settings, activeEduYear, form.appliedClass);
          const totalExamFee =
            clsFee.examFees.first_terminal +
            clsFee.examFees.second_terminal +
            clsFee.examFees.pre_test +
            clsFee.examFees.annual;
          const activeAdmissionFee =
            form.dafEnabled && form.customAdmissionFee.trim() !== ''
              ? Math.max(0, Math.round(Number(form.customAdmissionFee) || 0))
              : clsFee.admissionFee;
          const activeMonthlyFee =
            form.dmfEnabled && form.customMonthlyFee.trim() !== ''
              ? Math.max(0, Math.round(Number(form.customMonthlyFee) || 0))
              : clsFee.monthlyFee;
          const yearlyMonthlyTotal = 12 * activeMonthlyFee;
          const estimatedYearlyTotal =
            activeAdmissionFee +
            yearlyMonthlyTotal +
            clsFee.sessionFee +
            totalExamFee +
            clsFee.othersFee;
          const fmtTk = (v: number) => `৳${fmtDigits(v.toLocaleString(), language)}`;

          return (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-xs font-extrabold text-[#050505]">
                    {tx(
                      language,
                      `Class ${form.appliedClass} Fee Structure (${activeEduYear})`,
                      `শ্রেণি ${localizeClassName(form.appliedClass, 'bn')}-এর ফি কাঠামো (${fmtDigits(activeEduYear, 'bn')})`
                    )}
                  </h3>
                  <p className="text-[11px] text-[#65676B]">
                    {tx(
                      language,
                      'Default class fees are applied automatically. Check DAF or DMF below to set discounted fees for this student.',
                      'শ্রেণির নির্ধারিত ফি স্বয়ংক্রিয়ভাবে প্রযোজ্য হবে। ছাড় দিতে নিচে DAF বা DMF টিক দিন।'
                    )}
                  </p>
                </div>
                <span className="text-xs font-extrabold font-mono-num text-[#1877F2]">
                  {tx(language, 'Yearly Total:', 'বার্ষিক মোট:')} {fmtTk(estimatedYearlyTotal)}
                </span>
              </div>

              {/* 4 Direct Fee Fields */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-[#65676B]">
                    {tx(language, 'Admission Fee', 'ভর্তি ফি')}
                  </span>
                  <p className="text-sm font-extrabold font-mono-num text-[#050505] mt-0.5">
                    {fmtTk(activeAdmissionFee)}
                  </p>
                  {form.dafEnabled && form.customAdmissionFee.trim() !== '' && (
                    <span className="text-[10px] font-semibold text-emerald-700">
                      DAF ({tx(language, 'Default', 'ডিফল্ট')} {fmtTk(clsFee.admissionFee)})
                    </span>
                  )}
                </div>
                <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-[#65676B]">
                    {tx(language, 'Monthly Fee', 'মাসিক বেতন')}
                  </span>
                  <p className="text-sm font-extrabold font-mono-num text-[#050505] mt-0.5">
                    {fmtTk(activeMonthlyFee)}
                  </p>
                  <span className="text-[10px] text-[#65676B] font-mono-num">
                    {tx(
                      language,
                      `12 × ${fmtTk(activeMonthlyFee)} = ${fmtTk(yearlyMonthlyTotal)}`,
                      `১২ × ${fmtTk(activeMonthlyFee)} = ${fmtTk(yearlyMonthlyTotal)}`
                    )}
                  </span>
                </div>
                <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-[#65676B]">
                    {tx(language, 'Session Fee', 'সেশন ফি')}
                  </span>
                  <p className="text-sm font-extrabold font-mono-num text-[#050505] mt-0.5">
                    {fmtTk(clsFee.sessionFee)}
                  </p>
                </div>
                <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-[#65676B]">
                    {tx(language, 'Exam Fee (Total)', 'পরীক্ষার ফি (মোট)')}
                  </span>
                  <p className="text-sm font-extrabold font-mono-num text-[#050505] mt-0.5">
                    {fmtTk(totalExamFee)}
                  </p>
                </div>
              </div>

              {/* DAF & DMF Discount Checkboxes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.dafEnabled}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          dafEnabled: e.target.checked,
                          customAdmissionFee: e.target.checked
                            ? p.customAdmissionFee || String(clsFee.admissionFee)
                            : '',
                        }))
                      }
                      className="w-4 h-4 rounded accent-[#1877F2]"
                    />
                    <span className="text-xs font-extrabold text-[#050505]">
                      DAF — {tx(language, 'Discount Admission Fee', 'ছাড়কৃত ভর্তি ফি')}
                    </span>
                  </label>
                  {form.dafEnabled && (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#65676B] mb-1">
                        {tx(
                          language,
                          'Discounted Admission Fee (৳)',
                          'ছাড়কৃত ভর্তি ফি-এর পরিমাণ (৳)'
                        )}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        required
                        placeholder={String(clsFee.admissionFee)}
                        value={form.customAdmissionFee}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, customAdmissionFee: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-lg bg-[#F0F2F5] border border-slate-300 text-sm font-bold font-mono-num text-[#050505]"
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.dmfEnabled}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          dmfEnabled: e.target.checked,
                          customMonthlyFee: e.target.checked
                            ? p.customMonthlyFee || String(clsFee.monthlyFee)
                            : '',
                        }))
                      }
                      className="w-4 h-4 rounded accent-[#1877F2]"
                    />
                    <span className="text-xs font-extrabold text-[#050505]">
                      DMF — {tx(language, 'Discount Monthly Fee', 'ছাড়কৃত মাসিক বেতন')}
                    </span>
                  </label>
                  {form.dmfEnabled && (
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[#65676B]">
                        {tx(
                          language,
                          'Discounted Monthly Fee (৳) — Applied to all 12 months',
                          'ছাড়কৃত মাসিক বেতন (৳) — ১২ মাসের জন্য প্রযোজ্য'
                        )}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        required
                        placeholder={String(clsFee.monthlyFee)}
                        value={form.customMonthlyFee}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, customMonthlyFee: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-lg bg-[#F0F2F5] border border-slate-300 text-sm font-bold font-mono-num text-[#050505]"
                      />
                      <p className="text-[11px] font-bold text-emerald-700 font-mono-num">
                        {tx(
                          language,
                          `Yearly Tuition: 12 × ${fmtTk(activeMonthlyFee)} = ${fmtTk(yearlyMonthlyTotal)}`,
                          `বার্ষিক বেতন: ১২ × ${fmtTk(activeMonthlyFee)} = ${fmtTk(yearlyMonthlyTotal)}`
                        )}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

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

        {/* Student Birth Certificate & Parents NID Upload */}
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

        <button
          type="submit"
          disabled={busy}
          className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {verifying
            ? tx(
                language,
                'Verifying documents & form fields...',
                'নথিপত্র ও তথ্য যাচাই করা হচ্ছে...'
              )
            : busy
              ? tx(language, 'Submitting...', 'জমা দেওয়া হচ্ছে...')
              : tx(language, 'Submit Admission Application', 'ভর্তি আবেদন জমা দিন')}
        </button>

        {/* Immediate Post-Submit Mismatch Alert Banner */}
        {lastMismatchAlert && (
          <div className="rounded-xl border-2 border-rose-500 bg-rose-50 p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-extrabold text-rose-800">
                    {tx(
                      language,
                      `Document / Typing Mismatch Detected for ${lastMismatchAlert.applicantName}`,
                      `${lastMismatchAlert.applicantName}-এর তথ্য ও নথিপত্রে অমিল শনাক্ত হয়েছে`
                    )}
                  </p>
                  <p className="text-xs text-rose-700 mt-0.5">
                    {tx(
                      language,
                      'The application was submitted and an automatic red-marked alert has been sent to the Admin & Headteacher to review and resolve these fields before approval.',
                      'আবেদনটি জমা হয়েছে এবং অনুমোদনের আগে এই লাল চিহ্নিত ত্রুটিগুলো যাচাই ও সমাধানের জন্য অ্যাডমিন ও প্রধান শিক্ষকের কাছে স্বয়ংক্রিয় সতর্কবার্তা পাঠানো হয়েছে।'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLastMismatchAlert(null)}
                className="text-rose-600 hover:text-rose-800"
                aria-label={tx(language, 'Dismiss', 'বন্ধ করুন')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-1.5">
              {lastMismatchAlert.mismatches.map((m, idx) => (
                <li
                  key={`${m.field}-${idx}`}
                  className="text-xs rounded-lg bg-white border border-rose-300 px-3 py-2 text-rose-900"
                >
                  <span className="font-bold">
                    {language === 'bn' ? m.labelBn : m.labelEn}:
                  </span>{' '}
                  {language === 'bn' ? m.issueBn : m.issueEn}
                  {m.documentValue && (
                    <span className="block text-[11px] text-rose-700 mt-0.5">
                      {tx(language, 'Typed:', 'টাইপকৃত:')} "{m.typedValue || '—'}" ·{' '}
                      {tx(language, 'Document:', 'নথি অনুযায়ী:')} "{m.documentValue}"
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>

      {/* Applications Queue */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-bold text-[#050505]">
            {effectiveRole === 'student'
              ? tx(language, 'My Submitted Admission Applications', 'আমার জমাকৃত ভর্তি আবেদনসমূহ')
              : tx(language, 'Admission Applications', 'ভর্তি আবেদন তালিকা')}{' '}
            ({fmtDigits(visibleAdmissions.length, language)})
          </h3>
          {!canReviewAdmissions && (
            <span className="text-xs text-[#65676B]">
              {tx(
                language,
                'Approval handled by Headteacher or Admin',
                'অনুমোদন প্রধান শিক্ষক বা অ্যাডমিন কর্তৃক সম্পন্ন হবে'
              )}
            </span>
          )}
        </div>

        {visibleAdmissions.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#65676B]">
            {tx(language, 'No admission applications in queue.', 'কোনো ভর্তি আবেদন জমা নেই।')}
          </div>
        ) : (
          <div className="divide-y divide-[#E4E6EB]">
            {visibleAdmissions.map((adm) => {
              const addrSummary = formatStructuredAddress(adm.presentAddress) || adm.address || '';
              const displayName =
                language === 'bn'
                  ? adm.applicantNameBn || adm.applicantName
                  : adm.applicantName || adm.applicantNameBn || '';
              const fatherLabel =
                language === 'bn' ? adm.fatherNameBn || adm.fatherName : adm.fatherName || adm.fatherNameBn;
              const motherLabel =
                language === 'bn' ? adm.motherNameBn || adm.motherName : adm.motherName || adm.motherNameBn;
              const unresolved = getUnresolvedMismatches(adm);
              const flagged = hasUnresolvedMismatches(adm);

              return (
                <div
                  key={adm.id}
                  className={`p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                    flagged ? 'bg-rose-50/45 border-l-4 border-l-rose-600' : ''
                  }`}
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-[#050505]">{displayName}</p>
                      <span className="text-xs font-semibold text-[#1877F2]">
                        {tx(language, 'Applying:', 'আবেদনকৃত শ্রেণি:')}{' '}
                        {localizeClassName(adm.appliedClass, language)}
                      </span>
                      {adm.dafEnabled && adm.customAdmissionFee !== undefined && adm.customAdmissionFee !== null && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold font-mono-num">
                          DAF: ৳{fmtDigits(adm.customAdmissionFee.toLocaleString(), language)}
                        </span>
                      )}
                      {adm.dmfEnabled && adm.customMonthlyFee !== undefined && adm.customMonthlyFee !== null && (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-bold font-mono-num">
                          DMF: ৳{fmtDigits(adm.customMonthlyFee.toLocaleString(), language)}/mo
                        </span>
                      )}
                      <span className="text-xs text-[#65676B]">
                        ·{' '}
                        <span
                          className={
                            adm.status === 'approved'
                              ? 'font-semibold text-emerald-700'
                              : 'font-semibold text-amber-700'
                          }
                        >
                          {adm.status === 'approved'
                            ? tx(language, 'Approved & Enrolled', 'অনুমোদিত ও ভর্তি সম্পন্ন')
                            : tx(language, 'Pending Review', 'পর্যালোচনার অপেক্ষায়')}
                        </span>
                      </span>

                      {flagged && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold">
                          <AlertTriangle className="w-3 h-3" />
                          {tx(
                            language,
                            `${unresolved.length || 1} Mismatch — Fix First`,
                            `${fmtDigits(unresolved.length || 1, 'bn')}টি অমিল — আগে সমাধান করুন`
                          )}
                        </span>
                      )}

                      {!flagged && adm.verificationStatus === 'verified' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                          <ShieldCheck className="w-3 h-3" />
                          {adm.verificationResolvedAt
                            ? tx(language, 'Errors Resolved', 'ত্রুটি সমাধানকৃত')
                            : tx(language, 'Docs Verified', 'নথি যাচাইকৃত')}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#65676B]">
                      {tx(language, 'Guardian', 'অভিভাবক')}: {adm.guardianName} ·{' '}
                      <span className="font-mono-num">{adm.normalizedPhone}</span>
                      {adm.previousSchool
                        ? ` · ${tx(language, 'Prev', 'পূর্ববর্তী')}: ${adm.previousSchool}`
                        : ''}
                    </p>
                    {(fatherLabel || motherLabel) && (
                      <p className="text-[11px] text-[#65676B]">
                        {fatherLabel ? `${tx(language, 'Father', 'পিতা')}: ${fatherLabel}` : ''}
                        {fatherLabel && motherLabel ? ' · ' : ''}
                        {motherLabel ? `${tx(language, 'Mother', 'মাতা')}: ${motherLabel}` : ''}
                      </p>
                    )}
                    {addrSummary && (
                      <p className="text-[11px] text-[#65676B] flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-[#1877F2] shrink-0" />
                        <span>{addrSummary}</span>
                      </p>
                    )}
                    <p className="text-[11px] text-[#65676B]">
                      {tx(language, 'Submitted', 'জমা হয়েছে')} {formatTimestamp(adm.createdAt, language)}
                    </p>

                    {/* Red-Marked Mismatch Summary Box */}
                    {flagged && unresolved.length > 0 && (
                      <div className="mt-2 rounded-xl border-2 border-rose-400 bg-rose-50 p-2.5 space-y-1.5">
                        <p className="text-[11px] font-extrabold text-rose-800 flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          {tx(
                            language,
                            'Fix / Resolve these red-marked errors first before approving:',
                            'অনুমোদনের আগে এই লাল চিহ্নিত ত্রুটিগুলো সমাধান করুন:'
                          )}
                        </p>
                        <div className="space-y-1">
                          {unresolved.map((m, idx) => (
                            <div
                              key={`${m.field}-${idx}`}
                              className="text-[11px] rounded-lg bg-white border border-rose-300 px-2.5 py-1.5 text-rose-900"
                            >
                              <span className="font-bold text-rose-700">
                                {language === 'bn' ? m.labelBn : m.labelEn}:
                              </span>{' '}
                              <span>{language === 'bn' ? m.issueBn : m.issueEn}</span>
                              {m.documentValue && (
                                <span className="block text-[10px] text-rose-700/90 mt-0.5">
                                  {tx(language, 'Typed:', 'টাইপকৃত:')} "{m.typedValue || '—'}" →{' '}
                                  {tx(language, 'Document:', 'নথি:')} "{m.documentValue}" ({m.documentSource})
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Approved Override Reason Audit Trail */}
                    {adm.status === 'approved' && adm.approvalOverrideReason && (
                      <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                        <span className="font-bold">
                          {tx(language, 'Approval Override Reason:', 'অনুমোদনের বিশেষ কারণ:')}
                        </span>{' '}
                        {adm.approvalOverrideReason}
                        {adm.approvalOverrideBy && (
                          <span className="text-amber-800/80"> ({adm.approvalOverrideBy})</span>
                        )}
                      </div>
                    )}

                    {(adm.identityDoc || adm.fatherNidDoc || adm.motherNidDoc) && (
                      <div className="flex items-center gap-1.5 flex-wrap pt-1">
                        {adm.identityDoc && (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(adm.identityDoc!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-bold text-[#1877F2]"
                          >
                            <FileText className="w-3 h-3" />
                            {adm.identityDocType === 'nid'
                              ? tx(language, 'NID', 'এনআইডি')
                              : tx(language, 'Birth Certificate', 'জন্ম নিবন্ধন')}
                          </button>
                        )}
                        {adm.fatherNidDoc && (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(adm.fatherNidDoc!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800"
                          >
                            <FileText className="w-3 h-3" />
                            {tx(language, "Father's NID", 'পিতার এনআইডি')}
                          </button>
                        )}
                        {adm.motherNidDoc && (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(adm.motherNidDoc!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 text-[11px] font-bold text-violet-800"
                          >
                            <FileText className="w-3 h-3" />
                            {tx(language, "Mother's NID", 'মাতার এনআইডি')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {canReviewAdmissions && adm.status === 'pending' && (
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <button
                        type="button"
                        onClick={() => openReviewModal(adm)}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                          flagged
                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                            : 'bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2]'
                        }`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        {flagged
                          ? tx(language, 'Fix Red Errors', 'ত্রুটি সংশোধন')
                          : tx(language, 'Edit', 'সম্পাদনা')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRequestApprove(adm)}
                        className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {tx(language, 'Approve', 'অনুমোদন')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectTarget(adm)}
                        className="min-h-[38px] px-3.5 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-4 h-4" />
                        {tx(language, 'Reject', 'বাতিল')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Review & Fix Red-Marked Errors Modal (Admin / Headteacher) */}
      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !savingReview && setReviewTarget(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-[#E4E6EB]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E4E6EB] flex items-center justify-between gap-3 bg-[#FAFBFD]">
              <div className="flex items-center gap-2.5">
                <Edit3 className="w-5 h-5 text-rose-600" />
                <div>
                  <h3 className="text-base font-extrabold text-[#050505]">
                    {tx(language, 'Review & Fix Admission Details', 'ভর্তি তথ্য পর্যালোচনা ও সংশোধন')}
                  </h3>
                  <p className="text-xs text-[#65676B]">
                    {tx(
                      language,
                      'Fields marked in red mismatched uploaded documents. Correct them and save to mark resolved.',
                      'লাল চিহ্নিত ঘরগুলোতে সংযুক্ত নথির সাথে অমিল রয়েছে। সঠিক তথ্য লিখে সংরক্ষণ করুন।'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingReview}
                onClick={() => setReviewTarget(null)}
                className="w-8 h-8 rounded-full hover:bg-[#E4E6EB] flex items-center justify-center text-[#65676B]"
                aria-label={tx(language, 'Close', 'বন্ধ করুন')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveResolved} className="p-5 overflow-y-auto space-y-4">
              {reviewMismatches.length > 0 && (
                <div className="rounded-xl border-2 border-rose-500 bg-rose-50 p-3.5 space-y-2">
                  <p className="text-xs font-extrabold text-rose-800 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    {tx(
                      language,
                      'Fix / Resolve these errors first:',
                      'আগে এই লাল চিহ্নিত ত্রুটিগুলো সমাধান করুন:'
                    )}
                  </p>
                  <ul className="space-y-1.5">
                    {reviewMismatches.map((m, idx) => (
                      <li
                        key={`${m.field}-${idx}`}
                        className="text-xs rounded-lg bg-white border border-rose-300 px-3 py-1.5 text-rose-900"
                      >
                        <span className="font-bold text-rose-700">
                          {language === 'bn' ? m.labelBn : m.labelEn}:
                        </span>{' '}
                        {language === 'bn' ? m.issueBn : m.issueEn}
                        {m.documentValue && (
                          <span className="block text-[11px] text-rose-700 mt-0.5">
                            {tx(language, 'Document says:', 'নথিতে আছে:')} "{m.documentValue}" ({m.documentSource})
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Quick Document Preview Buttons */}
              {(reviewTarget.identityDoc || reviewTarget.fatherNidDoc || reviewTarget.motherNidDoc) && (
                <div className="flex items-center gap-2 flex-wrap">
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

              {/* Editable Form Fields — Bangla Name FIRST, English immediately below; Red Highlight on Mismatched Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('applicantNameBn') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, 'Student Full Name (in Bangla)', 'শিক্ষার্থীর পূর্ণ নাম (বাংলায়)')}
                    {isReviewFieldFlagged('applicantNameBn') && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                        {tx(language, 'MISMATCH', 'অমিল')}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.applicantNameBn}
                    onChange={(e) => setReviewForm((p) => ({ ...p, applicantNameBn: e.target.value }))}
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

                <div className="sm:col-span-2">
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('applicantName') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, 'Student Full Name (in English) *', 'শিক্ষার্থীর পূর্ণ নাম (ইংরেজিতে) *')}
                    {isReviewFieldFlagged('applicantName') && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                        {tx(language, 'MISMATCH', 'অমিল')}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    required
                    value={reviewForm.applicantName}
                    onChange={(e) => setReviewForm((p) => ({ ...p, applicantName: e.target.value }))}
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
                    {tx(language, "Father's Name (in Bangla)", 'পিতার নাম (বাংলায়)')}
                    {isReviewFieldFlagged('fatherNameBn') && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                        {tx(language, 'MISMATCH', 'অমিল')}
                      </span>
                    )}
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
                  {getReviewFieldIssue('fatherNameBn') && (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1">
                      {language === 'bn'
                        ? getReviewFieldIssue('fatherNameBn')!.issueBn
                        : getReviewFieldIssue('fatherNameBn')!.issueEn}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('fatherName') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, "Father's Name (in English)", 'পিতার নাম (ইংরেজিতে)')}
                    {isReviewFieldFlagged('fatherName') && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                        {tx(language, 'MISMATCH', 'অমিল')}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.fatherName}
                    onChange={(e) => setReviewForm((p) => ({ ...p, fatherName: e.target.value }))}
                    className={`w-full h-10 px-3 rounded-xl text-sm ${
                      isReviewFieldFlagged('fatherName')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                  {getReviewFieldIssue('fatherName') && (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1">
                      {language === 'bn'
                        ? getReviewFieldIssue('fatherName')!.issueBn
                        : getReviewFieldIssue('fatherName')!.issueEn}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('motherNameBn') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, "Mother's Name (in Bangla)", 'মাতার নাম (বাংলায়)')}
                    {isReviewFieldFlagged('motherNameBn') && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                        {tx(language, 'MISMATCH', 'অমিল')}
                      </span>
                    )}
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
                  {getReviewFieldIssue('motherNameBn') && (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1">
                      {language === 'bn'
                        ? getReviewFieldIssue('motherNameBn')!.issueBn
                        : getReviewFieldIssue('motherNameBn')!.issueEn}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('motherName') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, "Mother's Name (in English)", 'মাতার নাম (ইংরেজিতে)')}
                    {isReviewFieldFlagged('motherName') && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                        {tx(language, 'MISMATCH', 'অমিল')}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.motherName}
                    onChange={(e) => setReviewForm((p) => ({ ...p, motherName: e.target.value }))}
                    className={`w-full h-10 px-3 rounded-xl text-sm ${
                      isReviewFieldFlagged('motherName')
                        ? 'border-2 border-rose-500 bg-rose-50 text-rose-950 font-semibold'
                        : 'bg-[#F0F2F5]'
                    }`}
                  />
                  {getReviewFieldIssue('motherName') && (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1">
                      {language === 'bn'
                        ? getReviewFieldIssue('motherName')!.issueBn
                        : getReviewFieldIssue('motherName')!.issueEn}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    className={`block text-xs font-bold mb-1 ${
                      isReviewFieldFlagged('dateOfBirth') ? 'text-rose-700' : 'text-[#65676B]'
                    }`}
                  >
                    {tx(language, 'Date of Birth', 'জন্ম তারিখ')}
                    {isReviewFieldFlagged('dateOfBirth') && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                        {tx(language, 'MISMATCH', 'অমিল')}
                      </span>
                    )}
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
                  {getReviewFieldIssue('dateOfBirth') && (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1">
                      {language === 'bn'
                        ? getReviewFieldIssue('dateOfBirth')!.issueBn
                        : getReviewFieldIssue('dateOfBirth')!.issueEn}
                    </p>
                  )}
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
                    {tx(language, 'Guardian Name', 'অভিভাবকের নাম')}
                  </label>
                  <input
                    type="text"
                    value={reviewForm.guardianName}
                    onChange={(e) => setReviewForm((p) => ({ ...p, guardianName: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                </div>

                <div>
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

      {/* Mandatory Override Reason Modal when approving without resolving red-marked errors */}
      {overrideTarget && (
        <AdmissionOverrideModal
          admission={overrideTarget}
          language={language}
          busy={overrideBusy}
          onCancel={() => setOverrideTarget(null)}
          onFixFirst={() => {
            const target = overrideTarget;
            setOverrideTarget(null);
            openReviewModal(target);
          }}
          onConfirmOverride={handleConfirmOverrideApprove}
        />
      )}

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />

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
