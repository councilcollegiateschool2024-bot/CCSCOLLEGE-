import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Download,
  Eye,
  Printer,
  Save,
  Sparkles,
} from 'lucide-react';
import { UniversalDocumentPreviewModal } from '../UniversalDocumentPreviewModal';
import { useSchool } from '../../context/SchoolContext';
import {
  applyGenderPronounsToText,
  buildCertificateBodyContent,
  buildDefaultCertificateRemarks,
  downloadDataUrl,
  getCertificateHeaderMetadata,
  getCertificateHeading,
  getCertificateShortLabel,
  renderLandscapeCertificateToPngDataUrl,
  resolveCertificatePronouns,
} from '../../lib/documentExport';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import {
  formatDateDMY,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
  getTodayISO,
} from '../../lib/utils';
import type { CertificateRecord } from '../../types';

export const CertificatesPage: React.FC = () => {
  const {
    language,
    settings,
    schoolLogoUrl,
    students,
    certificates,
    issueCertificate,
    pushToast,
  } = useSchool();

  const [certType, setCertType] = useState<CertificateRecord['certType']>('testimonial');
  const [studentId, setStudentId] = useState('');
  const [issueDate, setIssueDate] = useState(getTodayISO());
  const [remarks, setRemarks] = useState(() =>
    buildDefaultCertificateRemarks('testimonial', 'Male', language)
  );
  const [remarksTouched, setRemarksTouched] = useState(false);

  // Optional "Add Result" checkbox + GPA input + Save button (unchecked by default)
  const [addResultEnabled, setAddResultEnabled] = useState(false);
  const [gpaDraft, setGpaDraft] = useState('');
  const [examNameDraft, setExamNameDraft] = useState(
    `Annual Examination ${settings.academicSession || '2026'}`
  );
  const [savedGpa, setSavedGpa] = useState('');
  const [savedExamName, setSavedExamName] = useState('');

  const [selectedIssuedCert, setSelectedIssuedCert] = useState<CertificateRecord | null>(
    certificates[0] || null
  );
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  // Universal Preview Modal state
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    imageDataUrl: string | null;
    filename: string;
    loading: boolean;
  }>({
    open: false,
    title: '',
    subtitle: '',
    imageDataUrl: null,
    filename: 'certificate.png',
    loading: false,
  });

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === studentId) || null,
    [studentId, students]
  );

  const detectedPronouns = useMemo(
    () => resolveCertificatePronouns(selectedStudent?.gender),
    [selectedStudent?.gender]
  );

  // Immediately keep certificate remarks synchronized whenever selected student, gender, cert type, or language changes
  useEffect(() => {
    if (!selectedStudent) return;
    if (!remarksTouched) {
      setRemarks(buildDefaultCertificateRemarks(certType, selectedStudent.gender, language));
    } else {
      setRemarks((prev) => applyGenderPronounsToText(prev, selectedStudent.gender));
    }
  }, [certType, language, remarksTouched, selectedStudent]);

  const handleCertTypeChange = (nextType: CertificateRecord['certType']) => {
    setCertType(nextType);
    if (!remarksTouched) {
      setRemarks(buildDefaultCertificateRemarks(nextType, selectedStudent?.gender, language));
    }
  };

  const handleStudentChange = (nextStudentId: string) => {
    setStudentId(nextStudentId);
    const stu = students.find((s) => s.id === nextStudentId);
    if (stu) {
      setSelectedIssuedCert(null); // switch live canvas to selected student draft
      if (!remarksTouched) {
        setRemarks(buildDefaultCertificateRemarks(certType, stu.gender, language));
      } else {
        setRemarks((prev) => applyGenderPronounsToText(prev, stu.gender));
      }
    }
  };

  const handleToggleAddResult = (checked: boolean) => {
    setAddResultEnabled(checked);
    if (!checked) {
      setSavedGpa('');
      setSavedExamName('');
    }
  };

  const handleSaveGpa = () => {
    const cleaned = gpaDraft.trim();
    if (!cleaned) {
      pushToast(
        'error',
        tx(language, 'Please enter a valid GPA (e.g. 5.00)', 'অনুগ্রহ করে সঠিক জিপিএ লিখুন (যেমন ৫.০০)')
      );
      return;
    }
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0 || num > 5) {
      pushToast(
        'error',
        tx(language, 'GPA must be a number between 0.00 and 5.00', 'জিপিএ ০.০০ থেকে ৫.০০ এর মধ্যে হতে হবে')
      );
      return;
    }
    const formatted = num.toFixed(2);
    setGpaDraft(formatted);
    setSavedGpa(formatted);
    setSavedExamName(examNameDraft.trim());
    pushToast(
      'success',
      tx(
        language,
        `GPA ${formatted} saved and added to the certificate`,
        `জিপিএ ${fmtDigits(formatted, 'bn')} সংরক্ষিত হয়ে সনদপত্রে যুক্ত হয়েছে`
      )
    );
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    setBusy(true);
    try {
      const normalizedGender: 'Male' | 'Female' =
        resolveCertificatePronouns(selectedStudent.gender).gender;
      const finalRemarks = applyGenderPronounsToText(
        remarks.trim() || buildDefaultCertificateRemarks(certType, selectedStudent.gender, language),
        selectedStudent.gender
      );
      const effectiveGpa = addResultEnabled ? (savedGpa || gpaDraft.trim()) : '';
      const includeResultFinal = Boolean(addResultEnabled && effectiveGpa);

      const issued = await issueCertificate({
        certType,
        student: selectedStudent,
        issueDate,
        remarks: finalRemarks,
        includeResult: includeResultFinal,
        gpa: includeResultFinal ? effectiveGpa : undefined,
        examName: includeResultFinal ? (savedExamName || examNameDraft.trim()) : undefined,
      });

      setSelectedIssuedCert({
        ...issued,
        studentGender: issued.studentGender || normalizedGender,
        fatherName: issued.fatherName || selectedStudent.fatherName,
        motherName: issued.motherName || selectedStudent.motherName,
        studentNameBn: issued.studentNameBn || selectedStudent.fullNameBn,
        includeResult: includeResultFinal,
        gpa: includeResultFinal ? effectiveGpa : undefined,
        examName: includeResultFinal ? (savedExamName || examNameDraft.trim()) : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  // Active certificate displayed on the Landscape A4 canvas (either saved issued record or live student draft)
  const displayCert: CertificateRecord | null = useMemo(() => {
    if (selectedIssuedCert) {
      // Always prefer the live student's registered gender so Female -> She/her/her never stays stale
      const matchedStu = students.find((s) => s.id === selectedIssuedCert.studentId);
      const resolvedGender = matchedStu?.gender
        ? resolveCertificatePronouns(matchedStu.gender).gender
        : selectedIssuedCert.studentGender
          ? resolveCertificatePronouns(selectedIssuedCert.studentGender).gender
          : undefined;
      return {
        ...selectedIssuedCert,
        studentGender: resolvedGender,
        remarks: applyGenderPronounsToText(selectedIssuedCert.remarks || '', resolvedGender),
        fatherName: selectedIssuedCert.fatherName || matchedStu?.fatherName,
        motherName: selectedIssuedCert.motherName || matchedStu?.motherName,
        studentNameBn: selectedIssuedCert.studentNameBn || matchedStu?.fullNameBn,
      };
    }

    if (selectedStudent) {
      const prefixMap: Record<CertificateRecord['certType'], string> = {
        transfer: 'TC',
        character: 'CC',
        testimonial: 'TM',
        study: 'SC',
      };
      return {
        id: 'draft_preview',
        certificateNo: `CCS-${prefixMap[certType]}-DRAFT`,
        certType,
        studentId: selectedStudent.id,
        studentName: selectedStudent.fullName,
        studentNameBn: selectedStudent.fullNameBn,
        fatherName: selectedStudent.fatherName,
        motherName: selectedStudent.motherName,
        guardianName: selectedStudent.guardianName,
        studentGender: resolveCertificatePronouns(selectedStudent.gender).gender,
        className: selectedStudent.className,
        rollNumber: selectedStudent.rollNumber,
        session: selectedStudent.session || settings.academicSession,
        issueDate,
        includeResult: Boolean(addResultEnabled && savedGpa),
        gpa: addResultEnabled && savedGpa ? savedGpa : undefined,
        examName: addResultEnabled && savedGpa ? savedExamName : undefined,
        remarks: applyGenderPronounsToText(remarks, selectedStudent.gender),
        issuedBy: '',
        schoolId: settings.schoolId,
      };
    }

    return null;
  }, [
    addResultEnabled,
    certType,
    issueDate,
    remarks,
    savedExamName,
    savedGpa,
    selectedIssuedCert,
    selectedStudent,
    settings.academicSession,
    settings.schoolId,
    students,
  ]);

  const headerMeta = useMemo(() => getCertificateHeaderMetadata(settings), [settings]);
  const printableMeta = useMemo(() => getOfficialPrintableMeta(settings), [settings]);

  const buildCertFilename = (cert: CertificateRecord) =>
    `CCS_${cert.certType}_${cert.studentName}_${cert.certificateNo}.png`.replace(
      /[^a-zA-Z0-9._-]+/g,
      '_'
    );

  const openCertificatePreviewModal = async (cert: CertificateRecord) => {
    const matchedStu = students.find((s) => s.id === cert.studentId);
    const resolvedGender = matchedStu?.gender
      ? resolveCertificatePronouns(matchedStu.gender).gender
      : cert.studentGender
        ? resolveCertificatePronouns(cert.studentGender).gender
        : undefined;
    const enriched: CertificateRecord = {
      ...cert,
      studentGender: resolvedGender,
      remarks: applyGenderPronounsToText(cert.remarks || '', resolvedGender),
      fatherName: cert.fatherName || matchedStu?.fatherName,
      motherName: cert.motherName || matchedStu?.motherName,
      studentNameBn: cert.studentNameBn || matchedStu?.fullNameBn,
    };

    const heading = getCertificateHeading(enriched.certType, language);
    const filename = buildCertFilename(enriched);

    setPreviewState({
      open: true,
      title: `${heading} — ${enriched.studentName}`,
      subtitle: `${fmtDigits(enriched.certificateNo, language)} · ${localizeClassName(
        enriched.className,
        language
      )} · ${formatDateDMY(enriched.issueDate, language)}`,
      imageDataUrl: null,
      filename,
      loading: true,
    });

    try {
      const dataUrl = await renderLandscapeCertificateToPngDataUrl({
        cert: enriched,
        settings,
        schoolLogoUrl,
        language,
      });
      setPreviewState((prev) => ({ ...prev, imageDataUrl: dataUrl, loading: false }));
    } catch {
      setPreviewState((prev) => ({ ...prev, loading: false }));
      pushToast(
        'error',
        tx(language, 'Could not render certificate preview', 'সনদপত্রের প্রিভিউ তৈরি করা যায়নি')
      );
    }
  };

  const handleDirectDownloadCertificate = async (cert: CertificateRecord) => {
    const matchedStu = students.find((s) => s.id === cert.studentId);
    const resolvedGender = matchedStu?.gender
      ? resolveCertificatePronouns(matchedStu.gender).gender
      : cert.studentGender
        ? resolveCertificatePronouns(cert.studentGender).gender
        : undefined;
    const enriched: CertificateRecord = {
      ...cert,
      studentGender: resolvedGender,
      remarks: applyGenderPronounsToText(cert.remarks || '', resolvedGender),
      fatherName: cert.fatherName || matchedStu?.fatherName,
      motherName: cert.motherName || matchedStu?.motherName,
      studentNameBn: cert.studentNameBn || matchedStu?.fullNameBn,
    };

    setExportBusy(true);
    try {
      const dataUrl = await renderLandscapeCertificateToPngDataUrl({
        cert: enriched,
        settings,
        schoolLogoUrl,
        language,
      });
      if (dataUrl) {
        downloadDataUrl(dataUrl, buildCertFilename(enriched));
        pushToast(
          'success',
          tx(
            language,
            'A4 Landscape Certificate downloaded',
            'A4 ল্যান্ডস্কেপ সনদপত্র ডাউনলোড হয়েছে'
          )
        );
      }
    } finally {
      setExportBusy(false);
    }
  };

  const displayBody = useMemo(
    () => (displayCert ? buildCertificateBodyContent(displayCert, settings, language) : null),
    [displayCert, language, settings]
  );

  return (
    <div className="space-y-4 pb-6">
      {/* Generator Form */}
      <form
        onSubmit={handleIssue}
        className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 className="text-base font-extrabold text-[#050505] flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-600" />
              {tx(
                language,
                'A4 Landscape Certificate & Testimonial Generator',
                'A4 ল্যান্ডস্কেপ সনদপত্র ও প্রশংসাপত্র জেনারেটর'
              )}
            </h3>
            <p className="text-xs text-[#65676B] mt-0.5">
              {tx(
                language,
                'Generates official A4 Landscape certificates with dual school codes (EIIN & School Code), auto gender pronouns, and optional GPA.',
                'দুটি বিদ্যালয় কোড (EIIN ও বিদ্যালয় কোড), স্বয়ংক্রিয় লিঙ্গভিত্তিক সর্বনাম এবং ঐচ্ছিক জিপিএ-সহ অফিসিয়াল A4 ল্যান্ডস্কেপ সনদপত্র তৈরি করুন।'
              )}
            </p>
          </div>

          {displayCert && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void openCertificatePreviewModal(displayCert)}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Eye className="w-4 h-4" />
                {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
              </button>
              <button
                type="button"
                disabled={exportBusy}
                onClick={() => void handleDirectDownloadCertificate(displayCert)}
                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                {exportBusy
                  ? tx(language, 'Downloading...', 'ডাউনলোড হচ্ছে...')
                  : tx(language, 'Download', 'ডাউনলোড')}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                {tx(language, 'Print (A4 Landscape)', 'প্রিন্ট (A4 ল্যান্ডস্কেপ)')}
              </button>
            </div>
          )}
        </div>

        {/* Row 1: Type, Student, Date */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-[#65676B] mb-1">
              {tx(language, 'Certificate Type', 'সনদপত্রের ধরন')}
            </label>
            <select
              value={certType}
              onChange={(e) =>
                handleCertTypeChange(e.target.value as CertificateRecord['certType'])
              }
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
            >
              <option value="testimonial">{tx(language, 'Testimonial', 'প্রশংসাপত্র')}</option>
              <option value="transfer">
                {tx(language, 'Transfer Certificate (TC)', 'ছাড়পত্র (টিসি)')}
              </option>
              <option value="character">
                {tx(language, 'Character Certificate', 'চারিত্রিক সনদপত্র')}
              </option>
              <option value="study">{tx(language, 'Study Certificate', 'অধ্যয়ন সনদপত্র')}</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#65676B] mb-1">
              {tx(language, 'Select Student *', 'শিক্ষার্থী নির্বাচন করুন *')}
            </label>
            <select
              required
              value={studentId}
              onChange={(e) => handleStudentChange(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
            >
              <option value="">
                {tx(language, 'Select Student *', 'শিক্ষার্থী নির্বাচন করুন *')}
              </option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {language === 'bn' ? s.fullNameBn || s.fullName : s.fullName} (
                  {localizeClassName(s.className, language)} · {tx(language, 'Roll', 'রোল')}{' '}
                  {fmtDigits(s.rollNumber, language)}
                  {s.gender ? ` · ${s.gender}` : ''})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#65676B] mb-1">
              {tx(language, 'Issue Date', 'ইস্যুর তারিখ')}
            </label>
            <input
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
            />
          </div>
        </div>

        {/* Auto-Detected Gender Pronoun Banner */}
        {selectedStudent && (
          <div className="flex items-center justify-between gap-2 flex-wrap rounded-xl bg-[#F0F6FF] border border-[#BFD9FF] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0B3B8C] shrink-0" />
              <span className="font-bold text-[#0B3B8C]">
                {tx(language, 'Auto Gender Pronouns Active:', 'স্বয়ংক্রিয় লিঙ্গভিত্তিক সর্বনাম সক্রিয়:')}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-[#BFD9FF] font-extrabold text-[#050505]">
                {language === 'bn' ? detectedPronouns.labelBn : detectedPronouns.labelEn} →{' '}
                <span className="font-mono-num text-[#1877F2]">
                  {detectedPronouns.subject} / {detectedPronouns.object} /{' '}
                  {detectedPronouns.possessive}
                </span>
              </span>
            </div>
            <span className="text-[11px] font-mono-num font-bold text-[#475569]">
              {headerMeta.schoolCodeText} · {headerMeta.establishedText} · {headerMeta.emisCodeText}
            </span>
          </div>
        )}

        {/* Optional "Add Result" Checkbox + GPA Input + Save Button */}
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-3">
          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={addResultEnabled}
              onChange={(e) => handleToggleAddResult(e.target.checked)}
              className="w-4 h-4 rounded accent-[#0B3B8C]"
            />
            <span className="text-xs sm:text-sm font-extrabold text-[#050505]">
              {tx(language, 'Add Result', 'ফলাফল যুক্ত করুন')}
            </span>
            <span className="text-[11px] text-[#65676B]">
              {tx(
                language,
                '(Optional — check to include exam GPA inside the certificate)',
                '(ঐচ্ছিক — সনদপত্রে পরীক্ষার জিপিএ যুক্ত করতে টিক দিন)'
              )}
            </span>
          </label>

          {addResultEnabled && (
            <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr_auto] gap-2.5 items-end pt-1">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {tx(language, 'GPA (out of 5.00) *', 'জিপিএ (৫.০০ এর মধ্যে) *')}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={gpaDraft}
                  onChange={(e) => setGpaDraft(e.target.value)}
                  placeholder="e.g. 5.00"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-amber-300 text-sm font-mono-num font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {tx(language, 'Examination Name (Optional)', 'পরীক্ষার নাম (ঐচ্ছিক)')}
                </label>
                <input
                  type="text"
                  value={examNameDraft}
                  onChange={(e) => setExamNameDraft(e.target.value)}
                  placeholder={`Annual Examination ${settings.academicSession || '2026'}`}
                  className="w-full h-10 px-3 rounded-xl bg-white border border-amber-300 text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]"
                />
              </div>

              <button
                type="button"
                onClick={handleSaveGpa}
                className="min-h-[40px] px-4 rounded-xl bg-[#0B3B8C] hover:bg-[#082d6b] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                {tx(language, 'Save', 'সংরক্ষণ')}
              </button>
            </div>
          )}

          {addResultEnabled && savedGpa && (
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {tx(
                  language,
                  `Saved Result: GPA ${savedGpa}${savedExamName ? ` (${savedExamName})` : ''} — displayed on certificate below.`,
                  `সংরক্ষিত ফলাফল: জিপিএ ${fmtDigits(savedGpa, 'bn')}${savedExamName ? ` (${fmtDigits(savedExamName, 'bn')})` : ''} — নিচের সনদপত্রে যুক্ত হয়েছে।`
                )}
              </span>
            </div>
          )}
        </div>

        {/* Remarks textarea */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-bold text-[#65676B]">
              {tx(language, 'Certificate Remarks / Character Note', 'সনদপত্রের মন্তব্য / চরিত্র বিবরণ')}
            </label>
            {remarksTouched && (
              <button
                type="button"
                onClick={() => {
                  setRemarksTouched(false);
                  setRemarks(
                    buildDefaultCertificateRemarks(certType, selectedStudent?.gender, language)
                  );
                }}
                className="text-[11px] font-bold text-[#1877F2] hover:underline"
              >
                {tx(language, 'Reset Auto-Text', 'স্বয়ংক্রিয় লেখা রিসেট')}
              </button>
            )}
          </div>
          <textarea
            rows={2}
            value={remarks}
            onChange={(e) => {
              setRemarksTouched(true);
              setRemarks(e.target.value);
            }}
            className="w-full p-3 rounded-xl bg-[#F0F2F5] text-sm"
            placeholder={tx(language, 'Official remarks...', 'অফিসিয়াল মন্তব্য লিখুন...')}
          />
        </div>

        <button
          type="submit"
          disabled={busy || !studentId}
          className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold inline-flex items-center justify-center gap-2"
        >
          <Check className="w-4 h-4" />
          {busy
            ? tx(language, 'Generating & Saving...', 'তৈরি ও সংরক্ষণ হচ্ছে...')
            : tx(
                language,
                'Generate & Save Official Landscape Certificate',
                'অফিসিয়াল ল্যান্ডস্কেপ সনদপত্র তৈরি ও সংরক্ষণ করুন'
              )}
        </button>
      </form>

      {/* Printable Formal A4 Landscape Certificate Preview */}
      {displayCert && displayBody && (
        <div className="overflow-x-auto pb-1">
          <div className="print-landscape-sheet relative bg-[#FFFDF7] rounded-2xl border-[6px] border-double border-[#0B3B8C] p-6 sm:p-9 shadow-sm min-w-[780px] aspect-[297/210] flex flex-col justify-between print:rounded-none print:shadow-none print:min-w-0">
            {/* Inner Gold Ornamental Frame */}
            <div className="pointer-events-none absolute inset-2.5 rounded-xl border-2 border-[#D4A017]" />
            <div className="pointer-events-none absolute inset-4 rounded-lg border border-[#0B3B8C]/25" />

            {/* Top Institutional Header + Exact 3-Column Metadata Row */}
            <div className="relative z-10 border-b-2 border-[#D4A017] pb-4">
              <div className="flex items-center justify-between gap-4">
                {/* School Logo */}
                <div className="w-20 h-20 rounded-full bg-white p-1 border-2 border-[#D4A017] overflow-hidden shrink-0 shadow-xs">
                  <img
                    src={schoolLogoUrl}
                    alt={printableMeta.primaryName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-contain"
                  />
                </div>

                {/* Institution Title & Location */}
                <div className="flex-1 text-center space-y-1">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B3B8C] tracking-tight font-serif">
                    {printableMeta.primaryName}
                  </h2>
                  {language === 'en' && settings.schoolNameBn && (
                    <p className="text-sm font-bold text-[#1E3A8A]">{settings.schoolNameBn}</p>
                  )}
                  <p className="text-xs text-[#475569] font-medium">
                    {printableMeta.locationLine}
                  </p>
                </div>

                {/* Right Spacer / Draft Badge (balanced layout) */}
                <div className="w-20 shrink-0 text-right hidden sm:block">
                  {displayCert.id === 'draft_preview' && (
                    <span className="no-print inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase">
                      {tx(language, 'Draft', 'খসড়া')}
                    </span>
                  )}
                </div>
              </div>

              {/* Exact 3-Column Metadata Row directly below School Header */}
              <div className="mt-3 px-4 py-1.5 rounded-lg bg-[#EFF6FF] border border-[#BFD9FF] grid grid-cols-3 items-center gap-2 text-xs font-extrabold text-[#0B3B8C]">
                <span className="text-left font-mono-num whitespace-nowrap">
                  {headerMeta.schoolCodeText}
                </span>
                <span className="text-center whitespace-nowrap">
                  {headerMeta.establishedText}
                </span>
                <span className="text-right whitespace-nowrap">
                  {headerMeta.emisCodeText}
                </span>
              </div>

              {/* Certificate Heading Ribbon — Strictly "Certificate" */}
              <div className="mt-3 text-center">
                <span className="inline-block px-10 py-1.5 rounded-lg bg-[#0B3B8C] border-2 border-[#D4A017] text-white text-base sm:text-lg font-extrabold tracking-wide font-serif shadow-xs">
                  {getCertificateHeading(displayCert.certType, language)}
                </span>
              </div>
            </div>

            {/* Ref No & Issue Date */}
            <div className="relative z-10 flex items-center justify-between text-xs font-mono-num font-bold text-[#334155] pt-3">
              <span>
                {tx(language, 'Ref No:', 'স্মারক নং:')} {fmtDigits(displayCert.certificateNo, language)}
              </span>
              <span>
                {tx(language, 'Date of Issue:', 'ইস্যুর তারিখ:')}{' '}
                {formatDateDMY(displayCert.issueDate, language)}
              </span>
            </div>

            {/* Formal Certificate Body */}
            <div className="relative z-10 space-y-3.5 text-sm sm:text-base leading-8 text-[#0F172A] py-3 px-2 font-serif">
              <p>{displayBody.introParagraph}</p>

              {/* Optional Saved GPA / Result Callout (ONLY shown when Add Result is checked & saved) */}
              {displayBody.resultLine && (
                <div className="rounded-lg bg-amber-50 border border-[#D4A017] px-4 py-2.5 text-[#0B3B8C] font-bold">
                  {displayBody.resultLine}
                </div>
              )}

              <p>{displayBody.remarksParagraph}</p>
              <p>{displayBody.closingParagraph}</p>
            </div>

            {/* Official Footer Signatures */}
            <div className="relative z-10 pt-4 flex items-end justify-between text-xs px-2">
              <div className="text-center">
                <div className="w-40 border-b-2 border-[#0F172A] h-10" />
                <p className="mt-1.5 font-bold text-[#475569]">
                  {tx(language, 'Office Seal & Date', 'অফিস সিল ও তারিখ')}
                </p>
              </div>

              <div className="hidden sm:flex w-16 h-16 rounded-full border-2 border-[#D4A017] items-center justify-center">
                <div className="w-13 h-13 rounded-full border border-dashed border-[#0B3B8C] flex flex-col items-center justify-center text-[8px] font-extrabold text-[#0B3B8C] leading-tight">
                  <span>OFFICIAL</span>
                  <span>SEAL</span>
                </div>
              </div>

              <div className="text-center">
                <div className="w-52 border-b-2 border-[#0F172A] h-12 flex items-end justify-center pb-1">
                  {settings.headteacherSignature ? (
                    <img
                      src={settings.headteacherSignature}
                      alt={tx(language, 'Headteacher Signature', 'প্রধান শিক্ষকের স্বাক্ষর')}
                      referrerPolicy="no-referrer"
                      className="max-h-11 object-contain"
                    />
                  ) : (
                    <span className="italic text-sm text-[#0B3B8C] font-serif">
                      {getLocalizedHeadteacherName(settings)}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 font-extrabold text-[#0F172A]">
                  {tx(language, 'Headteacher', 'প্রধান শিক্ষক')} ·{' '}
                  {getLocalizedHeadteacherName(settings)}
                </p>
                <p className="text-[11px] text-[#475569]">{printableMeta.primaryName}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Issued Certificates Registry with Preview & Download on Every Row */}
      {certificates.length > 0 && (
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E6EB] text-sm font-bold text-[#050505]">
            {tx(language, 'Previously Issued Certificates', 'পূর্বে ইস্যুকৃত সনদপত্রসমূহ')} (
            {fmtDigits(certificates.length, language)})
          </div>
          <div className="divide-y divide-[#E4E6EB]">
            {certificates.map((c) => (
              <div
                key={c.id}
                className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap hover:bg-[#F7F8FA]"
              >
                <button
                  type="button"
                  onClick={() => setSelectedIssuedCert(c)}
                  className="text-left min-w-0 flex-1"
                >
                  <p className="text-sm font-bold text-[#050505] truncate">
                    {c.studentName} · {getCertificateShortLabel(c.certType, language)}
                    {c.includeResult && c.gpa && (
                      <span className="ml-2 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-mono-num font-extrabold text-amber-800">
                        GPA {fmtDigits(c.gpa, language)}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[#65676B] font-mono-num mt-0.5">
                    {fmtDigits(c.certificateNo, language)} · {localizeClassName(c.className, language)}{' '}
                    · {formatDateDMY(c.issueDate, language)}
                  </p>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIssuedCert(c);
                      void openCertificatePreviewModal(c);
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleDirectDownloadCertificate(c)}
                    className="min-h-[34px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {tx(language, 'Download', 'ডাউনলোড')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Universal High-Resolution A4 Landscape Certificate Preview Modal */}
      <UniversalDocumentPreviewModal
        open={previewState.open}
        title={previewState.title}
        subtitle={previewState.subtitle}
        orientationBadge={tx(language, 'A4 Landscape', 'A4 ল্যান্ডস্কেপ')}
        imageDataUrl={previewState.imageDataUrl}
        filename={previewState.filename}
        loading={previewState.loading}
        onPrint={() => {
          setPreviewState((prev) => ({ ...prev, open: false }));
          setTimeout(() => window.print(), 150);
        }}
        onClose={() => setPreviewState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
