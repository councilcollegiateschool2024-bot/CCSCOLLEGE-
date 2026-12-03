import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Camera,
  Download,
  Eye,
  FileText,
  GraduationCap,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasAddressData,
  normalizeStructuredAddress,
} from '../../lib/bdLocations';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import { collectPersonNidDocuments, computePersonAttendanceStats } from '../../lib/performance';
import { buildStudentQrDownloadEntity, downloadEntityQrPng } from '../../lib/qrDownload';
import {
  compareRollAsc,
  extractEducationYear,
  optimizeProfilePhotoFile,
  resolveClassFeeStructure,
} from '../../lib/utils';
import {
  CLASS_LIST,
  COUNTRY_CODES,
  GRADUATED_CLASS_LABEL,
  getNextPromotionTarget,
  type IdentityDocType,
  type StructuredAddress,
  type StudentRecord,
  type UploadedDocumentFile,
} from '../../types';
import { AddressFieldsGroup } from '../AddressFieldsGroup';
import { ConfirmModal } from '../ConfirmModal';
import { DocumentPreviewModal, DocumentUploadSection } from '../DocumentUploadSection';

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
    language,
    settings,
    students,
    attendance,
    leaves,
    addStudent,
    updateStudent,
    deleteStudent,
    promoteStudents,
    pushToast,
    openEntityProfile,
  } = useSchool();

  const [tab, setTab] = useState<'directory' | 'promotion'>('directory');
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
      setTab('directory');
      setClassFilter(initialClassFilter);
    }
  }, [initialClassFilter, initialClassNonce]);

  const [searchText, setSearchText] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudentRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [downloadingQrId, setDownloadingQrId] = useState<string | null>(null);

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
    guardianName: '',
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
  });

  // Promotion controls (Sequential: Play -> Nursery -> One -> Two -> Three -> Four -> Five -> Graduated/Passed Out)
  const [fromClass, setFromClass] = useState<string>(CLASS_LIST[0]);
  const [toClass, setToClass] = useState<string>(getNextPromotionTarget(CLASS_LIST[0]));
  const [toSession, setToSession] = useState(String(Number(settings.academicSession || 2026) + 1));
  const [selectedPromoIds, setSelectedPromoIds] = useState<string[]>([]);

  const canEdit = ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(effectiveRole);
  const canDelete = ['headteacher', 'admin'].includes(effectiveRole);
  const canManageCustomFee = ['headteacher', 'admin'].includes(effectiveRole);

  const filteredStudents = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const classOrder = (cls: string) => {
      const idx = CLASS_LIST.indexOf(cls as (typeof CLASS_LIST)[number]);
      return idx >= 0 ? idx : CLASS_LIST.length + 1;
    };
    return students
      .filter((s) => (classFilter === 'All' ? true : s.className === classFilter))
      .filter((s) => {
        if (!q) return true;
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
  }, [classFilter, searchText, students]);

  const promoCandidates = useMemo(
    () =>
      students
        .filter((s) => s.className === fromClass && s.status !== 'alumni')
        .sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber)),
    [fromClass, students]
  );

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
      session: settings.academicSession,
      guardianName: '',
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
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast(
        'error',
        tx(language, 'Please select a valid image file.', 'অনুগ্রহ করে একটি সঠিক ছবি নির্বাচন করুন।')
      );
      return;
    }
    setProcessingPhoto(true);
    try {
      const optimized = await optimizeProfilePhotoFile(file);
      setForm((p) => ({ ...p, avatarUrl: optimized }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to process photo', 'ছবি প্রক্রিয়াকরণ করা যায়নি')
      );
    } finally {
      setProcessingPhoto(false);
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
    setBusy(true);
    const resolvedPermanent = form.sameAsPresentAddress
      ? form.presentAddress
      : form.permanentAddress;
    const formattedAddress = formatStructuredAddress(form.presentAddress) || form.address;
    const {
      dafEnabled,
      customAdmissionFee: customAdmRaw,
      dmfEnabled,
      customMonthlyFee: customMonthlyRaw,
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

    const existingStudent = editingId ? students.find((x) => x.id === editingId) : null;
    const targetYr = extractEducationYear(form.session || settings.academicSession);

    const payload = {
      ...restForm,
      guardianName: form.guardianName.trim() || form.fatherName.trim(),
      address: formattedAddress,
      presentAddress: hasAddressData(form.presentAddress) ? form.presentAddress : undefined,
      permanentAddress: hasAddressData(resolvedPermanent) ? resolvedPermanent : undefined,
      admissionType: existingStudent?.admissionType || 'new_admission',
      admissionYear: existingStudent?.admissionYear || targetYr,
      includeAdmissionFee: existingStudent ? existingStudent.includeAdmissionFee ?? true : true,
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
        await updateStudent(editingId, payload);
      } else {
        await addStudent({ ...payload, status: 'active' });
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

  const handleStartEdit = (s: StudentRecord) => {
    const nextPresent = normalizeStructuredAddress(s.presentAddress);
    const nextSame = Boolean(s.sameAsPresentAddress);
    const hasDaf =
      s.customAdmissionFee !== undefined && s.customAdmissionFee !== null;
    const hasDmf =
      s.customMonthlyFee !== undefined && s.customMonthlyFee !== null;
    setEditingId(s.id);
    setForm({
      fullName: s.fullName,
      fullNameBn: s.fullNameBn || '',
      fatherName: s.fatherName || '',
      fatherNameBn: s.fatherNameBn || '',
      motherName: s.motherName || '',
      motherNameBn: s.motherNameBn || '',
      className: CLASS_LIST.includes(s.className as (typeof CLASS_LIST)[number])
        ? s.className
        : CLASS_LIST[0],
      section: s.section || 'A',
      rollNumber: s.rollNumber,
      session: s.session || settings.academicSession,
      guardianName: s.guardianName,
      phoneCode: s.phoneCode || '+880',
      phoneNumber: s.phoneNumber || '',
      address: s.address || '',
      presentAddress: nextPresent,
      permanentAddress: nextSame ? nextPresent : normalizeStructuredAddress(s.permanentAddress),
      sameAsPresentAddress: nextSame,
      avatarUrl: s.avatarUrl || '',
      identityDocType: s.identityDocType || 'birth_certificate',
      identityDoc: s.identityDoc || null,
      fatherNidDoc: s.fatherNidDoc || null,
      motherNidDoc: s.motherNidDoc || null,
      nidDocuments: s.nidDocuments || [],
      bloodGroup: s.bloodGroup || '',
      dateOfBirth: s.dateOfBirth || '',
      gender: s.gender || 'Male',
      dafEnabled: hasDaf,
      customAdmissionFee: hasDaf ? String(s.customAdmissionFee) : '',
      dmfEnabled: hasDmf,
      customMonthlyFee: hasDmf ? String(s.customMonthlyFee) : '',
    });
    setShowForm(true);
  };

  const nextPromoTarget = getNextPromotionTarget(fromClass);

  return (
    <div className="space-y-4 pb-6">
      {/* Sub-mode switch */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 flex gap-1.5">
        <button
          type="button"
          onClick={() => setTab('directory')}
          className={`flex-1 min-h-[40px] rounded-xl text-sm font-semibold transition-colors ${
            tab === 'directory' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          {tx(language, 'Student Directory', 'শিক্ষার্থী তালিকা')} ({fmtDigits(students.length, language)})
        </button>
        {canEdit && (
          <button
            type="button"
            onClick={() => setTab('promotion')}
            className={`flex-1 min-h-[40px] rounded-xl text-sm font-semibold transition-colors ${
              tab === 'promotion' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
            }`}
          >
            {tx(language, 'Class Promotion', 'শ্রেণি উত্তীর্ণকরণ')}
          </button>
        )}
      </div>

      {tab === 'directory' ? (
        <>
          {/* Class Dropdown + Search + Add Bar */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              <div className="w-full sm:w-52">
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
                  placeholder={tx(
                    language,
                    'Search name, roll, guardian, mobile...',
                    'নাম, রোল, অভিভাবক বা মোবাইল দিয়ে খুঁজুন...'
                  )}
                  className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setShowForm((p) => !p);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  {tx(language, 'Add Student', 'শিক্ষার্থী যুক্ত করুন')}
                </button>
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-[#65676B]">
              <span className="font-bold text-[#050505] inline-flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-[#1877F2]" />
                {localizeClassName(classFilter, language)} ·{' '}
                {tx(language, 'Sorted by Roll Number', 'রোল ক্রমানুসারে সাজানো')} (
                {fmtDigits(filteredStudents.length, language)})
              </span>
              <span className="text-[11px]">
                {tx(language, 'Click any student to open Full Profile', 'পূর্ণ প্রোফাইল দেখতে শিক্ষার্থীর নামে ক্লিক করুন')}
              </span>
            </div>
          </div>

          {/* Add/Edit Student Form */}
          {showForm && canEdit && (
            <form
              onSubmit={handleSubmit}
              className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#050505]">
                  {editingId
                    ? tx(language, 'Edit Student Profile', 'শিক্ষার্থীর প্রোফাইল সম্পাদনা')
                    : tx(language, 'Enroll New Student', 'নতুন শিক্ষার্থী ভর্তি করুন')}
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

              {/* Optional Student Photo */}
              <div className="flex items-center gap-3 p-3 rounded-xl bg-[#F7F8FA] border border-[#E4E6EB]">
                {form.avatarUrl ? (
                  <img
                    src={form.avatarUrl}
                    alt={form.fullName || 'Student'}
                    className="w-12 h-12 rounded-full object-cover border border-[#CED0D4] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center font-bold text-lg shrink-0">
                    {(form.fullName || form.fullNameBn || 'S').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="min-h-[34px] px-3 rounded-lg bg-white border border-[#CED0D4] hover:bg-[#F0F2F5] text-xs font-semibold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer">
                    <Camera className="w-3.5 h-3.5 text-[#1877F2]" />
                    {processingPhoto
                      ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ হচ্ছে...')
                      : form.avatarUrl
                        ? tx(language, 'Change Photo', 'ছবি পরিবর্তন করুন')
                        : tx(language, 'Upload Student Photo', 'শিক্ষার্থীর ছবি আপলোড করুন')}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                  {form.avatarUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, avatarUrl: '' }))}
                      className="text-xs font-semibold text-[#E41E3F] hover:underline"
                    >
                      {tx(language, 'Remove', 'মুছুন')}
                    </button>
                  )}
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
                    placeholder={tx(
                      language,
                      'Enter student name in English *',
                      'ইংরেজিতে শিক্ষার্থীর পূর্ণ নাম লিখুন *'
                    )}
                    value={form.fullName}
                    onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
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
                    placeholder={tx(language, "Father's Name in Bangla", 'বাংলায় পিতার নাম')}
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
                    placeholder={tx(language, "Father's Name in English", 'ইংরেজিতে পিতার নাম')}
                    value={form.fatherName}
                    onChange={(e) => setForm((p) => ({ ...p, fatherName: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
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
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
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
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Class', 'শ্রেণি')}
                  </label>
                  <select
                    value={form.className}
                    onChange={(e) => setForm((p) => ({ ...p, className: e.target.value }))}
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
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Class Roll Number *', 'শ্রেণি রোল নম্বর *')}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={tx(language, 'Enter roll number *', 'রোল নম্বর লিখুন *')}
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
                    placeholder={tx(language, 'e.g. A', 'যেমন: ক বা A')}
                    value={form.section}
                    onChange={(e) => setForm((p) => ({ ...p, section: e.target.value }))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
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
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Unique Guardian Mobile *', 'অভিভাবকের মোবাইল নম্বর *')}
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={form.phoneCode}
                      onChange={(e) => setForm((p) => ({ ...p, phoneCode: e.target.value }))}
                      className="h-10 px-2 rounded-xl bg-[#F0F2F5] text-xs font-semibold shrink-0"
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
                      className="flex-1 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] mb-1">
                    {tx(language, 'Blood Group', 'রক্তের গ্রুপ')}
                  </label>
                  <input
                    type="text"
                    placeholder={tx(language, 'e.g. O+', 'যেমন: O+')}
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
                            placeholder={tx(
                              language,
                              `Default: ৳${clsFee.admissionFee}`,
                              `ডিফল্ট: ৳${fmtDigits(clsFee.admissionFee, 'bn')}`
                            )}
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
                            placeholder={tx(
                              language,
                              `Default: ৳${clsFee.monthlyFee}`,
                              `ডিফল্ট: ৳${fmtDigits(clsFee.monthlyFee, 'bn')}`
                            )}
                            value={form.customMonthlyFee}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, customMonthlyFee: e.target.value }))
                            }
                            className="w-full h-9 px-3 rounded-lg bg-[#F7F8FA] border border-purple-200 text-sm font-mono-num"
                          />
                        )}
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
              filteredStudents.map((s) => {
                const addrSummary = formatStructuredAddress(s.presentAddress) || s.address || '';
                const nidDocs = collectPersonNidDocuments(s);
                const attStats = computePersonAttendanceStats(attendance, leaves, 'student', [s.id]);
                const primaryName = s.fullNameBn || s.fullName || '';
                const secondaryName = s.fullNameBn && s.fullName ? s.fullName : '';
                const paddedRoll = /^\d+$/.test(s.rollNumber.trim())
                  ? s.rollNumber.trim().padStart(2, '0')
                  : s.rollNumber.trim();
                const telHref = s.normalizedPhone
                  ? `tel:${String(s.normalizedPhone).replace(/[^\d+]/g, '')}`
                  : '';
                return (
                  <div
                    key={s.id}
                    onClick={() => openEntityProfile({ kind: 'student', studentId: s.id })}
                    className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border border-transparent hover:border-[#CED0D4] hover:shadow-md transition-all p-4 space-y-2.5 cursor-pointer"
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
                            {s.status === 'alumni' && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                {localizeClassName(GRADUATED_CLASS_LABEL, language)}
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
                        </div>
                      </div>
                      <div
                        className="flex items-center gap-2 flex-wrap"
                        onClick={(e) => e.stopPropagation()}
                      >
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
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleStartEdit(s)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            {tx(language, 'Edit', 'সম্পাদনা')}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(s)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {tx(language, 'Delete', 'মুছুন')}
                          </button>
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
          </div>
        </>
      ) : (
        /* Class Promotion Tool */
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#1877F2]" />
            <h3 className="text-base font-bold text-[#050505]">
              {tx(language, 'Batch Student Class Promotion', 'একসাথে শ্রেণি উত্তীর্ণকরণ')}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'Current Class', 'বর্তমান শ্রেণি')}
              </label>
              <select
                value={fromClass}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setFromClass(nextFrom);
                  setToClass(getNextPromotionTarget(nextFrom));
                  setSelectedPromoIds([]);
                }}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
              >
                {CLASS_LIST.map((c) => (
                  <option key={c} value={c}>
                    {localizeClassName(c, language)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'Promote To Class', 'পরবর্তী শ্রেণি')}
              </label>
              <select
                value={toClass}
                onChange={(e) => setToClass(e.target.value)}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
              >
                <option value={nextPromoTarget}>
                  {localizeClassName(nextPromoTarget, language)}
                </option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'New Session', 'নতুন শিক্ষাবর্ষ')}
              </label>
              <input
                type="text"
                value={toSession}
                onChange={(e) => setToSession(e.target.value)}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="border border-[#E4E6EB] rounded-xl divide-y divide-[#E4E6EB]">
            {promoCandidates.length === 0 ? (
              <p className="p-4 text-sm text-[#65676B]">
                {tx(
                  language,
                  `No students in ${fromClass}.`,
                  `${localizeClassName(fromClass, 'bn')} শ্রেণিতে কোনো শিক্ষার্থী নেই।`
                )}
              </p>
            ) : (
              promoCandidates.map((s) => {
                const checked = selectedPromoIds.includes(s.id);
                const displayName =
                  language === 'bn' ? s.fullNameBn || s.fullName : s.fullName;
                return (
                  <label
                    key={s.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F7F8FA]"
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedPromoIds((prev) =>
                            checked ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                          )
                        }
                      />
                      <div>
                        <p className="text-sm font-bold text-[#050505]">{displayName}</p>
                        <p className="text-xs text-[#65676B]">
                          {tx(language, 'Roll', 'রোল')} {fmtDigits(s.rollNumber, language)}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs text-[#1877F2] font-semibold">
                      {localizeClassName(fromClass, language)} → {localizeClassName(toClass, language)}
                    </span>
                  </label>
                );
              })
            )}
          </div>

          <button
            type="button"
            disabled={selectedPromoIds.length === 0 || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await promoteStudents(selectedPromoIds, toClass, toSession);
                setSelectedPromoIds([]);
              } finally {
                setBusy(false);
              }
            }}
            className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold flex items-center justify-center gap-2"
          >
            <ArrowUpRight className="w-4 h-4" />
            {tx(
              language,
              `Promote ${selectedPromoIds.length} Selected Student(s) to ${toClass}`,
              `নির্বাচিত ${fmtDigits(selectedPromoIds.length, 'bn')} জন শিক্ষার্থীকে ${localizeClassName(toClass, 'bn')} শ্রেণিতে উত্তীর্ণ করুন`
            )}
          </button>
        </div>
      )}

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={tx(language, 'Permanently Delete Student?', 'শিক্ষার্থী স্থায়ীভাবে মুছে ফেলবেন?')}
        message={tx(
          language,
          `Are you sure you want to permanently delete "${deleteTarget?.fullName}" from the student directory?`,
          `আপনি কি নিশ্চিত যে "${deleteTarget?.fullNameBn || deleteTarget?.fullName}"-কে শিক্ষার্থী তালিকা থেকে স্থায়ীভাবে মুছে ফেলতে চান?`
        )}
        confirmLabel={tx(language, 'Delete Permanently', 'স্থায়ীভাবে মুছুন')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteStudent(deleteTarget);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
};
