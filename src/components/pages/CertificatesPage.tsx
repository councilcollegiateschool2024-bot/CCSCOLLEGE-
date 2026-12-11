import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Loader2,
  Lock,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { UniversalDocumentPreviewModal } from '../UniversalDocumentPreviewModal';
import { useSchool } from '../../context/SchoolContext';
import {
  applyGenderPronounsToText,
  buildCertificateBodyContent,
  buildDefaultCertificateRemarks,
  computeNextCertificateRefNumber,
  downloadLandscapeCertificatePdf,
  findExistingCertificateForStudent,
  formatCertificateIssueDateEn,
  formatCertificateRefDisplay,
  getCertificateEnglishHeader,
  getCertificateFixedIssueDateISO,
  getCertificateHeading,
  getCertificateShortLabel,
  normalizeEducationalYear,
  renderLandscapeCertificateAssets,
  resolveCertificatePronouns,
  type RenderedLandscapeCertificate,
} from '../../lib/documentExport';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  exportDocumentToPDF,
} from '../../lib/universalDownload';
import { buildCertificatePrintUrl } from '../../lib/printDocRoute';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import { formatDisplayMobile, getLeftStudentUnpaidDueBlock } from '../../lib/utils';
import { CLASS_LIST, type CertificateRecord, type StudentRecord } from '../../types';

export const CertificatesPage: React.FC = () => {
  const {
    effectiveRole,
    currentProfile,
    linkedStudents,
    linkedStudent,
    language,
    settings,
    schoolLogoUrl,
    students,
    fees,
    certificates,
    issueCertificate,
    pushToast,
  } = useSchool();

  const isStudent = effectiveRole === 'student';
  const canIssue = ['admin', 'headteacher', 'assistant_headteacher'].includes(effectiveRole);

  const visibleCertificates = useMemo(() => {
    if (!isStudent) return certificates;
    const ownIds = new Set<string>(
      [linkedStudent?.id, ...linkedStudents.map((s) => s.id)].filter(Boolean) as string[]
    );
    const ownNames = new Set<string>(
      [
        currentProfile?.fullName,
        linkedStudent?.fullName,
        ...linkedStudents.map((s) => s.fullName),
      ]
        .filter(Boolean)
        .map((n) => String(n).trim().toLowerCase())
    );
    return certificates.filter((c) => {
      if (c.studentId && ownIds.has(c.studentId)) return true;
      const certName = String(c.studentName || '').trim().toLowerCase();
      if (certName && ownNames.has(certName)) {
        if (linkedStudent?.className && c.className) {
          return c.className === linkedStudent.className;
        }
        return true;
      }
      return false;
    });
  }, [certificates, currentProfile?.fullName, isStudent, linkedStudent, linkedStudents]);

  const defaultEduYear = useMemo(
    () => normalizeEducationalYear(settings.academicSession),
    [settings.academicSession]
  );

  // Class Dropdown First + Smart Search Box state
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [certType, setCertType] = useState<CertificateRecord['certType']>('testimonial');
  const [studentId, setStudentId] = useState('');
  const [educationalYear, setEducationalYear] = useState<string>(defaultEduYear);
  const [remarks, setRemarks] = useState(() =>
    buildDefaultCertificateRemarks('testimonial', 'Male')
  );
  const [remarksTouched, setRemarksTouched] = useState(false);

  // Optional "Add Result" checkbox + GPA input + Save button (unchecked by default)
  const [addResultEnabled, setAddResultEnabled] = useState(false);
  const [gpaDraft, setGpaDraft] = useState('');
  const [examNameDraft, setExamNameDraft] = useState(`Annual Examination ${defaultEduYear}`);
  const [savedGpa, setSavedGpa] = useState('');
  const [savedExamName, setSavedExamName] = useState('');

  const [selectedIssuedCert, setSelectedIssuedCert] = useState<CertificateRecord | null>(
    visibleCertificates[0] || null
  );
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  // Universal Preview Modal state (includes rendered JPEG for direct A4 Landscape PDF download)
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    imageDataUrl: string | null;
    rendered: RenderedLandscapeCertificate | null;
    pngFilename: string;
    pdfFilename: string;
    loading: boolean;
    externalPrintUrl?: string;
  }>({
    open: false,
    title: '',
    subtitle: '',
    imageDataUrl: null,
    rendered: null,
    pngFilename: 'certificate.png',
    pdfFilename: 'certificate.pdf',
    loading: false,
    externalPrintUrl: undefined,
  });

  // Dynamic filtering by Class Dropdown + Smart Search (Name EN/BN, Roll, Father, Mother, Guardian, Mobile)
  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return students
      .filter((s) => {
        if (selectedClassFilter !== 'ALL' && s.className !== selectedClassFilter) {
          return false;
        }
        if (!q) return true;
        const localPhone = formatDisplayMobile(s.normalizedPhone, s.phoneNumber);
        const guardianLocalPhone = formatDisplayMobile(
          s.guardianNormalizedPhone,
          s.guardianPhoneNumber
        );
        const haystack = [
          s.fullName,
          s.fullNameBn,
          s.rollNumber,
          fmtDigits(s.rollNumber, 'bn'),
          s.fatherName,
          s.fatherNameBn,
          s.motherName,
          s.motherNameBn,
          s.guardianName,
          s.phoneNumber,
          s.normalizedPhone,
          localPhone,
          s.guardianPhoneNumber,
          s.guardianNormalizedPhone,
          guardianLocalPhone,
          s.className,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        if (haystack.includes(q)) return true;
        if (qDigits.length >= 3) {
          const phoneDigits = [
            s.phoneNumber,
            s.normalizedPhone,
            localPhone,
            s.guardianPhoneNumber,
            s.guardianNormalizedPhone,
            guardianLocalPhone,
          ]
            .map((p) => String(p || '').replace(/\D/g, ''))
            .join(' ');
          if (phoneDigits.includes(qDigits)) return true;
        }
        return false;
      })
      .sort((a, b) => {
        const clsDiff =
          CLASS_LIST.indexOf(a.className as (typeof CLASS_LIST)[number]) -
          CLASS_LIST.indexOf(b.className as (typeof CLASS_LIST)[number]);
        if (clsDiff !== 0) return clsDiff;
        const rA = Number.parseInt(a.rollNumber, 10);
        const rB = Number.parseInt(b.rollNumber, 10);
        if (Number.isFinite(rA) && Number.isFinite(rB) && rA !== rB) return rA - rB;
        return a.fullName.localeCompare(b.fullName);
      });
  }, [searchQuery, selectedClassFilter, students]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === studentId) || null,
    [studentId, students]
  );

  const educationalYearOptions = useMemo(() => {
    const baseYear = Number.parseInt(defaultEduYear, 10) || new Date().getFullYear();
    const set = new Set<string>([
      String(baseYear - 2),
      String(baseYear - 1),
      String(baseYear),
      String(baseYear + 1),
      String(baseYear + 2),
    ]);
    if (selectedStudent?.session) {
      set.add(normalizeEducationalYear(selectedStudent.session));
    }
    if (educationalYear) {
      set.add(normalizeEducationalYear(educationalYear));
    }
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [defaultEduYear, educationalYear, selectedStudent?.session]);

  const fixedIssueDateISO = useMemo(
    () => getCertificateFixedIssueDateISO(educationalYear),
    [educationalYear]
  );
  const formattedFixedIssueDate = useMemo(
    () => formatCertificateIssueDateEn(educationalYear),
    [educationalYear]
  );

  // Live duplicate check by Student English Name + Father's Name + Mother's Name + Educational Year
  const existingCertForSelection = useMemo(() => {
    if (!selectedStudent) return null;
    return (
      findExistingCertificateForStudent(certificates, {
        studentName: selectedStudent.fullName,
        fatherName: selectedStudent.fatherName,
        guardianName: selectedStudent.guardianName,
        motherName: selectedStudent.motherName,
        educationalYear,
      }) || null
    );
  }, [certificates, educationalYear, selectedStudent]);

  // Preview next serial number when creating a brand-new certificate for the selected Educational Year
  const nextPreviewRefNo = useMemo(
    () => computeNextCertificateRefNumber(certificates, educationalYear),
    [certificates, educationalYear]
  );

  const detectedPronouns = useMemo(
    () => resolveCertificatePronouns(selectedStudent?.gender),
    [selectedStudent?.gender]
  );

  const englishHeader = useMemo(() => getCertificateEnglishHeader(settings), [settings]);

  // Keep remarks strictly English and gender-synced when student or certificate type changes
  useEffect(() => {
    if (!selectedStudent) return;
    if (!remarksTouched) {
      setRemarks(buildDefaultCertificateRemarks(certType, selectedStudent.gender));
    } else {
      setRemarks((prev) => applyGenderPronounsToText(prev, selectedStudent.gender));
    }
  }, [certType, remarksTouched, selectedStudent]);

  // Automatically surface the existing saved certificate whenever a duplicate student + year is selected
  useEffect(() => {
    if (!selectedStudent) return;
    if (existingCertForSelection) {
      setSelectedIssuedCert(existingCertForSelection);
    } else {
      setSelectedIssuedCert(null);
    }
  }, [existingCertForSelection, selectedStudent]);

  const handleCertTypeChange = (nextType: CertificateRecord['certType']) => {
    setCertType(nextType);
    if (!remarksTouched) {
      setRemarks(buildDefaultCertificateRemarks(nextType, selectedStudent?.gender));
    }
  };

  const handleSelectStudent = (stu: StudentRecord) => {
    setStudentId(stu.id);
    const stuYear = normalizeEducationalYear(stu.session || defaultEduYear);
    setEducationalYear(stuYear);
    setExamNameDraft(`Annual Examination ${stuYear}`);
    if (!remarksTouched) {
      setRemarks(buildDefaultCertificateRemarks(certType, stu.gender));
    } else {
      setRemarks((prev) => applyGenderPronounsToText(prev, stu.gender));
    }
  };

  const handleEducationalYearChange = (nextYear: string) => {
    const cleanYear = normalizeEducationalYear(nextYear);
    setEducationalYear(cleanYear);
    setExamNameDraft((prev) =>
      /^Annual Examination \d{4}$/.test(prev.trim()) ? `Annual Examination ${cleanYear}` : prev
    );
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

  const getCertDueBlock = (cert?: Pick<CertificateRecord, 'studentId' | 'studentName'> | null) => {
    if (!cert) return { blocked: false, dueAmount: 0, leftDate: '' };
    const matchedStu = students.find((s) => s.id === cert.studentId) || null;
    return getLeftStudentUnpaidDueBlock(matchedStu, fees, settings);
  };

  const selectedStudentDueBlock = useMemo(
    () => getLeftStudentUnpaidDueBlock(selectedStudent, fees, settings),
    [fees, selectedStudent, settings]
  );

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    const dueBlock = getLeftStudentUnpaidDueBlock(selectedStudent, fees, settings);
    if (dueBlock.blocked) {
      pushToast(
        'error',
        tx(
          language,
          `Certificate blocked: ${selectedStudent.fullName} left school with ৳${dueBlock.dueAmount.toLocaleString()} unpaid due. Clear dues in Economic Account -> Left / Due Archive first.`,
          `সনদপত্র বন্ধ রয়েছে: ${selectedStudent.fullNameBn || selectedStudent.fullName}-এর ৳${fmtDigits(dueBlock.dueAmount.toLocaleString(), 'bn')} বকেয়া অপরিশোধিত রয়েছে। আগে Economic Account -> Left / Due Archive থেকে বকেয়া পরিশোধ করুন।`
        )
      );
      return;
    }
    setBusy(true);
    try {
      const normalizedGender: 'Male' | 'Female' =
        resolveCertificatePronouns(selectedStudent.gender).gender;
      const trimmedRemarks = remarks.trim();
      const englishRemarks =
        trimmedRemarks && !/[\u0980-\u09FF]/.test(trimmedRemarks)
          ? applyGenderPronounsToText(trimmedRemarks, selectedStudent.gender)
          : buildDefaultCertificateRemarks(certType, selectedStudent.gender);

      const effectiveGpa = addResultEnabled ? savedGpa || gpaDraft.trim() : '';
      const includeResultFinal = Boolean(addResultEnabled && effectiveGpa);

      const issued = await issueCertificate({
        certType,
        student: selectedStudent,
        educationalYear,
        issueDate: fixedIssueDateISO,
        remarks: englishRemarks,
        includeResult: includeResultFinal,
        gpa: includeResultFinal ? effectiveGpa : undefined,
        examName: includeResultFinal ? savedExamName || examNameDraft.trim() : undefined,
      });

      setSelectedIssuedCert({
        ...issued,
        studentGender: issued.studentGender || normalizedGender,
        fatherName: issued.fatherName || selectedStudent.fatherName,
        motherName: issued.motherName || selectedStudent.motherName,
      });
    } finally {
      setBusy(false);
    }
  };

  // Active certificate displayed on the Landscape A4 canvas (either saved issued record or live student draft)
  const displayCert: CertificateRecord | null = useMemo(() => {
    if (selectedIssuedCert) {
      const matchedStu = students.find((s) => s.id === selectedIssuedCert.studentId);
      const resolvedGender = matchedStu?.gender
        ? resolveCertificatePronouns(matchedStu.gender).gender
        : selectedIssuedCert.studentGender
          ? resolveCertificatePronouns(selectedIssuedCert.studentGender).gender
          : undefined;
      const refYearMatch = String(selectedIssuedCert.certificateNo || '').match(
        /^CCSC-(\d{4})-\d+$/i
      );
      const certEduYear = normalizeEducationalYear(
        selectedIssuedCert.session || (refYearMatch ? refYearMatch[1] : settings.academicSession),
        selectedIssuedCert.issueDate
      );
      return {
        ...selectedIssuedCert,
        session: certEduYear,
        issueDate: getCertificateFixedIssueDateISO(certEduYear),
        studentGender: resolvedGender,
        remarks: applyGenderPronounsToText(selectedIssuedCert.remarks || '', resolvedGender),
        fatherName: selectedIssuedCert.fatherName || matchedStu?.fatherName,
        motherName: selectedIssuedCert.motherName || matchedStu?.motherName,
      };
    }

    if (selectedStudent) {
      return {
        id: 'draft_preview',
        certificateNo: nextPreviewRefNo,
        certType,
        studentId: selectedStudent.id,
        studentName: selectedStudent.fullName,
        fatherName: selectedStudent.fatherName,
        motherName: selectedStudent.motherName,
        guardianName: selectedStudent.guardianName,
        studentGender: resolveCertificatePronouns(selectedStudent.gender).gender,
        className: selectedStudent.className,
        rollNumber: selectedStudent.rollNumber,
        session: educationalYear,
        issueDate: fixedIssueDateISO,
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
    educationalYear,
    fixedIssueDateISO,
    nextPreviewRefNo,
    remarks,
    savedExamName,
    savedGpa,
    selectedIssuedCert,
    selectedStudent,
    settings.academicSession,
    settings.schoolId,
    students,
  ]);

  const enrichCertificateForExport = (cert: CertificateRecord): CertificateRecord => {
    const matchedStu = students.find((s) => s.id === cert.studentId);
    const resolvedGender = matchedStu?.gender
      ? resolveCertificatePronouns(matchedStu.gender).gender
      : cert.studentGender
        ? resolveCertificatePronouns(cert.studentGender).gender
        : undefined;
    const refYearMatch = String(cert.certificateNo || '').match(/^CCSC-(\d{4})-\d+$/i);
    const certEduYear = normalizeEducationalYear(
      cert.session || (refYearMatch ? refYearMatch[1] : settings.academicSession),
      cert.issueDate
    );
    return {
      ...cert,
      session: certEduYear,
      issueDate: getCertificateFixedIssueDateISO(certEduYear),
      studentGender: resolvedGender,
      remarks: applyGenderPronounsToText(cert.remarks || '', resolvedGender),
      fatherName: cert.fatherName || matchedStu?.fatherName,
      motherName: cert.motherName || matchedStu?.motherName,
    };
  };

  const buildCertFilenames = (cert: CertificateRecord) => {
    const base = `Certificate_${cert.certificateNo}_${cert.studentName}`.replace(
      /[^a-zA-Z0-9._-]+/g,
      '_'
    );
    return {
      pdfFilename: `${base}.pdf`,
      pngFilename: `${base}.png`,
    };
  };

  const openCertificatePreviewModal = async (cert: CertificateRecord) => {
    const dueBlock = getCertDueBlock(cert);
    if (dueBlock.blocked) {
      pushToast(
        'error',
        tx(
          language,
          `Certificate download blocked: ${cert.studentName} has ৳${dueBlock.dueAmount.toLocaleString()} unpaid due in Left / Due Archive.`,
          `সনদপত্র ডাউনলোড বন্ধ: ${cert.studentName}-এর ৳${fmtDigits(dueBlock.dueAmount.toLocaleString(), 'bn')} বকেয়া অপরিশোধিত রয়েছে।`
        )
      );
      return;
    }
    const enriched = enrichCertificateForExport(cert);
    const heading = getCertificateHeading(enriched.certType);
    const { pdfFilename, pngFilename } = buildCertFilenames(enriched);
    const eduYear = normalizeEducationalYear(enriched.session, enriched.issueDate);
    const externalPrintUrl = buildCertificatePrintUrl(enriched, settings);

    setPreviewState({
      open: true,
      title: `${heading} — ${enriched.studentName}`,
      subtitle: `${formatCertificateRefDisplay(enriched.certificateNo)} · Educational Year: ${eduYear} · Issue Date: ${formatCertificateIssueDateEn(eduYear)}`,
      imageDataUrl: null,
      rendered: null,
      pngFilename,
      pdfFilename,
      externalPrintUrl,
      loading: true,
    });

    try {
      const rendered = await renderLandscapeCertificateAssets({
        cert: enriched,
        settings,
        schoolLogoUrl,
      });
      setPreviewState((prev) => ({
        ...prev,
        imageDataUrl: rendered.pngDataUrl,
        rendered,
        loading: false,
      }));
    } catch (err) {
      setPreviewState((prev) => ({ ...prev, loading: false }));
      const msg = err instanceof Error && err.message ? err.message : String(err || 'Unknown error');
      pushToast('error', `Preview error: ${msg}`);
    }
  };

  const handleDirectDownloadPdf = async (cert: CertificateRecord) => {
    const dueBlock = getCertDueBlock(cert);
    if (dueBlock.blocked) {
      pushToast(
        'error',
        tx(
          language,
          `Certificate download blocked: ${cert.studentName} left school with ৳${dueBlock.dueAmount.toLocaleString()} unpaid due. Clear due to ৳0 first.`,
          `সনদপত্র ডাউনলোড বন্ধ: ${cert.studentName}-এর ৳${fmtDigits(dueBlock.dueAmount.toLocaleString(), 'bn')} বকেয়া পরিশোধ না হওয়া পর্যন্ত ডাউনলোড বন্ধ থাকবে।`
        )
      );
      return;
    }
    const enriched = enrichCertificateForExport(cert);
    const { pdfFilename } = buildCertFilenames(enriched);
    const externalPrintUrl = buildCertificatePrintUrl(enriched, settings);

    setExportBusy(true);
    try {
      let outcome: 'shared' | 'downloaded' | 'cancelled' = 'downloaded';
      try {
        const rendered = await renderLandscapeCertificateAssets({
          cert: enriched,
          settings,
          schoolLogoUrl,
        });
        outcome = await downloadLandscapeCertificatePdf(rendered, pdfFilename, externalPrintUrl);
      } catch (canvasErr) {
        // Fallback to direct off-screen DOM capture if Canvas renderer encounters any device issue
        const certDomEl = document.getElementById('certificate-print-area');
        if (!certDomEl) throw canvasErr;
        outcome = await exportDocumentToPDF(certDomEl, pdfFilename, {
          orientation: 'landscape',
          minCaptureWidth: 1122,
          marginMm: 4,
          multiPage: false,
          dialogTitle: 'Open or Save Certificate PDF',
          externalPrintUrl,
        });
      }
      if (outcome !== 'cancelled') {
        pushToast(
          'success',
          outcome === 'shared'
            ? tx(
                language,
                'Certificate PDF ready to open or save!',
                'সনদপত্র PDF সংরক্ষণ বা শেয়ারের জন্য প্রস্তুত!'
              )
            : tx(
                language,
                `Downloaded successfully! (${formatCertificateRefDisplay(enriched.certificateNo)})`,
                `সফলভাবে ডাউনলোড হয়েছে! (${formatCertificateRefDisplay(enriched.certificateNo)})`
              )
        );
      }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : String(err || 'Unknown error');
      pushToast('error', `Download error: ${msg}`);
    } finally {
      setExportBusy(false);
    }
  };

  const displayBody = useMemo(
    () => (displayCert ? buildCertificateBodyContent(displayCert, settings) : null),
    [displayCert, settings]
  );

  const displayCertDueBlock = useMemo(() => {
    if (!displayCert) return { blocked: false, dueAmount: 0, leftDate: '' };
    const matchedStu = students.find((s) => s.id === displayCert.studentId) || null;
    return getLeftStudentUnpaidDueBlock(matchedStu, fees, settings);
  }, [displayCert, fees, settings, students]);

  const hasBanglaRemarksWarning = /[\u0980-\u09FF]/.test(remarks);

  return (
    <div className="space-y-4 pb-6">
      {/* Unpaid Due Lock Banner for Left School Students */}
      {(displayCertDueBlock.blocked || selectedStudentDueBlock.blocked) && (
        <div className="no-print rounded-2xl bg-rose-50 border-2 border-rose-300 p-4 flex items-start gap-3">
          <Lock className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-extrabold text-rose-900">
              {tx(
                language,
                'Certificate Download Locked — Unpaid Left School Due',
                'সনদপত্র ডাউনলোড বন্ধ — স্কুল ত্যাগের অপরিশোধিত বকেয়া রয়েছে'
              )}
            </p>
            <p className="text-xs text-rose-800">
              {tx(
                language,
                `This student has status "Left School" with an unpaid due balance of ৳${(displayCertDueBlock.blocked ? displayCertDueBlock.dueAmount : selectedStudentDueBlock.dueAmount).toLocaleString()}. Certificate generation and PDF download are blocked until the due reaches ৳0 in Economic Account -> Left / Due Archive.`,
                `এই শিক্ষার্থী "স্কুল ত্যাগ (Left)" তালিকায় আছেন এবং ৳${fmtDigits((displayCertDueBlock.blocked ? displayCertDueBlock.dueAmount : selectedStudentDueBlock.dueAmount).toLocaleString(), 'bn')} বকেয়া অপরিশোধিত রয়েছে। Economic Account -> Left / Due Archive থেকে বকেয়া ৳০ পরিশোধ না হওয়া পর্যন্ত সনদপত্র তৈরি ও ডাউনলোড বন্ধ থাকবে।`
              )}
            </p>
          </div>
        </div>
      )}

      {/* Student Read-Only Banner */}
      {!canIssue && (
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-base font-extrabold text-[#050505] flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-600" />
              {tx(language, 'My Official Certificates', 'আমার অফিসিয়াল সনদপত্রসমূহ')}
            </h3>
            <p className="text-xs text-[#65676B] mt-0.5">
              {tx(
                language,
                'View and download official certificates issued to your student account.',
                'আপনার শিক্ষার্থী অ্যাকাউন্টে ইস্যুকৃত অফিসিয়াল সনদপত্র দেখুন এবং PDF ডাউনলোড করুন।'
              )}
            </p>
          </div>
          {displayCert && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={displayCertDueBlock.blocked}
                onClick={() => void openCertificatePreviewModal(displayCert)}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D5E9FF] disabled:opacity-50 disabled:cursor-not-allowed text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5"
              >
                {displayCertDueBlock.blocked ? <Lock className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
              </button>
              <button
                type="button"
                disabled={exportBusy || displayCertDueBlock.blocked}
                onClick={() => void handleDirectDownloadPdf(displayCert)}
                className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                {displayCertDueBlock.blocked ? (
                  <Lock className="w-4 h-4" />
                ) : exportBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {displayCertDueBlock.blocked
                  ? tx(language, 'Locked (Due)', 'বকেয়ায় বন্ধ')
                  : exportBusy
                    ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                    : tx(language, 'Download PDF', 'PDF ডাউনলোড')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Generator Form (Admin / Headteacher / Assistant Headteacher only) */}
      {canIssue && (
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
                'Select class or search student to auto-fill an official English certificate with unique Ref (CCSC-Year-Serial) and January 02 next-year issue date.',
                'শ্রেণি নির্বাচন বা শিক্ষার্থী অনুসন্ধান করে একক স্থায়ী রেফারেন্স নম্বর (CCSC-Year-Serial) এবং পরবর্তী বছরের ২ জানুয়ারি ইস্যু তারিখ-সহ ইংরেজি সনদপত্র তৈরি করুন।'
              )}
            </p>
          </div>

          {displayCert && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={displayCertDueBlock.blocked}
                onClick={() => void openCertificatePreviewModal(displayCert)}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D5E9FF] disabled:opacity-50 disabled:cursor-not-allowed text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5"
              >
                {displayCertDueBlock.blocked ? <Lock className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
              </button>
              <button
                type="button"
                disabled={exportBusy || displayCertDueBlock.blocked}
                onClick={() => void handleDirectDownloadPdf(displayCert)}
                className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                {displayCertDueBlock.blocked ? (
                  <Lock className="w-4 h-4" />
                ) : exportBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {displayCertDueBlock.blocked
                  ? tx(language, 'Locked (Unpaid Due)', 'বকেয়ায় বন্ধ')
                  : exportBusy
                    ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                    : tx(language, 'Download PDF', 'PDF ডাউনলোড')}
              </button>
            </div>
          )}
        </div>

        {/* TOP PRIORITY: Class Dropdown First + Live Smart Search Box + Dynamic Student Results */}
        <div className="rounded-2xl border border-[#DCE6F7] bg-[#F8FAFF] p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-2.5">
            {/* 1. Class Dropdown First */}
            <div>
              <label
                htmlFor="cert-class-filter"
                className="block text-[11px] font-bold text-[#0B3B8C] mb-1"
              >
                {tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
              </label>
              <select
                id="cert-class-filter"
                value={selectedClassFilter}
                onChange={(e) => setSelectedClassFilter(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-white border border-[#CBD5E1] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              >
                <option value="ALL">{tx(language, 'All Classes', 'সকল শ্রেণি')}</option>
                {CLASS_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    {localizeClassName(cls, language)}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. Live Smart Search Box */}
            <div>
              <label
                htmlFor="cert-student-search"
                className="block text-[11px] font-bold text-[#0B3B8C] mb-1"
              >
                {tx(language, 'Smart Student Search', 'স্মার্ট শিক্ষার্থী অনুসন্ধান')}
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="cert-student-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={tx(
                    language,
                    "Search by Name, Roll, Parents' Name, or Mobile...",
                    'নাম, রোল, পিতা-মাতার নাম বা মোবাইল দিয়ে খুঁজুন...'
                  )}
                  className="w-full h-11 pl-10 pr-9 rounded-xl bg-white border border-[#CBD5E1] text-sm font-medium text-[#050505] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={tx(language, 'Clear search', 'খোঁজা মুছুন')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#E2E8F0] flex items-center justify-center text-[#64748B]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Matching Students List (auto-fills certificate on tap) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[#475569]">
              <span>
                {tx(
                  language,
                  `Matching Students (${filteredStudents.length}) — tap a student to auto-fill certificate`,
                  `শিক্ষার্থী তালিকা (${fmtDigits(filteredStudents.length, 'bn')}) — সনদপত্র পূরণ করতে শিক্ষার্থীতে ট্যাপ করুন`
                )}
              </span>
              {selectedStudent && (
                <span className="inline-flex items-center gap-1 text-[#0B3B8C] font-bold">
                  <UserCheck className="w-3.5 h-3.5" />
                  {selectedStudent.fullName}
                </span>
              )}
            </div>

            {filteredStudents.length === 0 ? (
              <div className="rounded-xl bg-white border border-dashed border-[#CBD5E1] py-5 px-3 text-center text-xs font-medium text-[#64748B]">
                {tx(
                  language,
                  'No students matched your class filter or search query.',
                  'নির্বাচিত শ্রেণি বা অনুসন্ধানের সাথে কোনো শিক্ষার্থী মেলেনি।'
                )}
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white divide-y divide-[#F1F5F9]">
                {filteredStudents.map((s) => {
                  const isSelected = s.id === studentId;
                  const studentPhone = formatDisplayMobile(s.normalizedPhone, s.phoneNumber);
                  const existingMatch = findExistingCertificateForStudent(certificates, {
                    studentName: s.fullName,
                    fatherName: s.fatherName,
                    guardianName: s.guardianName,
                    motherName: s.motherName,
                    educationalYear,
                  });
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleSelectStudent(s)}
                      className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors ${
                        isSelected
                          ? 'bg-[#E7F3FF] border-l-4 border-l-[#1877F2]'
                          : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-full bg-[#EFF6FF] border border-[#BFD9FF] overflow-hidden flex items-center justify-center shrink-0 text-xs font-extrabold text-[#0B3B8C]">
                          {s.avatarUrl ? (
                            <img
                              src={s.avatarUrl}
                              alt={s.fullName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            s.fullName.charAt(0).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-sm font-bold text-[#050505] truncate">
                              {s.fullName}
                            </span>
                            {s.fullNameBn && (
                              <span className="text-[11px] font-medium text-[#64748B] truncate">
                                ({s.fullNameBn})
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#475569] truncate mt-0.5">
                            {localizeClassName(s.className, language)} ·{' '}
                            {tx(language, 'Roll', 'রোল')} {fmtDigits(s.rollNumber, language)}
                            {s.fatherName ? ` · F: ${s.fatherName}` : ''}
                            {s.motherName ? ` · M: ${s.motherName}` : ''}
                            {studentPhone ? ` · ${studentPhone}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {(() => {
                          const rowDue = getLeftStudentUnpaidDueBlock(s, fees, settings);
                          return rowDue.blocked ? (
                            <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[10px] font-extrabold text-rose-700 inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              {tx(language, `Left · Due ৳${rowDue.dueAmount.toLocaleString()}`, `বকেয়া ৳${fmtDigits(rowDue.dueAmount.toLocaleString(), 'bn')}`)}
                            </span>
                          ) : null;
                        })()}
                        {existingMatch && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-mono-num font-bold text-emerald-700">
                            {existingMatch.certificateNo}
                          </span>
                        )}
                        {isSelected && (
                          <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white flex items-center justify-center">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Certificate Type, Educational Year, Fixed Issue Date (January 02, <Next Year>) */}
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
              {tx(language, 'Educational Year *', 'শিক্ষাবর্ষ *')}
            </label>
            <select
              value={educationalYear}
              onChange={(e) => handleEducationalYearChange(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num font-bold text-[#050505]"
            >
              {educationalYearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#65676B] mb-1">
              {tx(language, 'Issue Date (Fixed Next Year)', 'ইস্যুর তারিখ (নির্ধারিত)')}
            </label>
            <div className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-sm font-bold text-[#0B3B8C] flex items-center">
              {formattedFixedIssueDate}
            </div>
          </div>
        </div>

        {/* Duplicate Prevention / Permanent Ref Status Banner */}
        {selectedStudent && existingCertForSelection && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold text-emerald-900">
                  {tx(
                    language,
                    `Certificate Already Issued for ${educationalYear} — ${formatCertificateRefDisplay(existingCertForSelection.certificateNo)}`,
                    `${educationalYear} শিক্ষাবর্ষের সনদপত্র পূর্বেই ইস্যু করা হয়েছে — ${formatCertificateRefDisplay(existingCertForSelection.certificateNo)}`
                  )}
                </p>
                <p className="text-[11px] text-emerald-800 mt-0.5">
                  {tx(
                    language,
                    'Only one certificate is created per student per educational year. Re-downloading preserves this exact original Ref number unchanged.',
                    'প্রতি শিক্ষার্থীর জন্য প্রতি শিক্ষাবর্ষে একটি মাত্র সনদপত্র সংরক্ষিত থাকে। পুনরায় ডাউনলোড করলে একই মূল রেফারেন্স নম্বর অপরিবর্তিত থাকবে।'
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={exportBusy || selectedStudentDueBlock.blocked}
              onClick={() => void handleDirectDownloadPdf(existingCertForSelection)}
              className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
            >
              {selectedStudentDueBlock.blocked ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <FileText className="w-3.5 h-3.5" />
              )}
              {selectedStudentDueBlock.blocked
                ? tx(language, 'Locked (Unpaid Due)', 'বকেয়ায় বন্ধ')
                : tx(language, 'Re-download PDF', 'পুনরায় PDF ডাউনলোড')}
            </button>
          </div>
        )}

        {/* Auto-Detected Gender Pronoun & Permanent Ref Preview Banner */}
        {selectedStudent && (
          <div className="flex items-center justify-between gap-2 flex-wrap rounded-xl bg-[#F0F6FF] border border-[#BFD9FF] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles className="w-4 h-4 text-[#0B3B8C] shrink-0" />
              <span className="font-bold text-[#0B3B8C]">
                {tx(language, 'Auto Gender Pronouns Active:', 'স্বয়ংক্রিয় সর্বনাম সক্রিয়:')}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-[#BFD9FF] font-extrabold text-[#050505]">
                {detectedPronouns.labelEn} →{' '}
                <span className="font-mono-num text-[#1877F2]">
                  {detectedPronouns.subject} / {detectedPronouns.object} /{' '}
                  {detectedPronouns.possessive}
                </span>
              </span>
            </div>
            <span className="text-[11px] font-mono-num font-bold text-[#0B3B8C]">
              {formatCertificateRefDisplay(
                existingCertForSelection ? existingCertForSelection.certificateNo : nextPreviewRefNo
              )}{' '}
              · Educational Year: {educationalYear} · Issue Date: {formattedFixedIssueDate}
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
                '(Optional — check to include exam GPA in English inside the certificate)',
                '(ঐচ্ছিক — সনদপত্রে পরীক্ষার জিপিএ ইংরেজিতে যুক্ত করতে টিক দিন)'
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
                  {tx(language, 'Examination Name (English)', 'পরীক্ষার নাম (ইংরেজি)')}
                </label>
                <input
                  type="text"
                  value={examNameDraft}
                  onChange={(e) => setExamNameDraft(e.target.value)}
                  placeholder={`Annual Examination ${educationalYear}`}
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
                  `সংরক্ষিত ফলাফল: GPA ${savedGpa}${savedExamName ? ` (${savedExamName})` : ''} — নিচের সনদপত্রে যুক্ত হয়েছে।`
                )}
              </span>
            </div>
          )}
        </div>

        {/* Remarks textarea (English-only for certificate output) */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-bold text-[#65676B]">
              {tx(
                language,
                'Certificate Remarks / Character Note (English Only)',
                'সনদপত্রের মন্তব্য / চরিত্র বিবরণ (শুধুমাত্র ইংরেজি)'
              )}
            </label>
            {remarksTouched && (
              <button
                type="button"
                onClick={() => {
                  setRemarksTouched(false);
                  setRemarks(buildDefaultCertificateRemarks(certType, selectedStudent?.gender));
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
            placeholder="Official remarks in English..."
          />
          {hasBanglaRemarksWarning && (
            <p className="text-[11px] font-semibold text-amber-700 mt-1">
              {tx(
                language,
                'Certificates are strictly English-only. Bangla text in remarks will automatically use standard English remarks.',
                'সনদপত্র সম্পূর্ণ ইংরেজিতে তৈরি হয়। বাংলা মন্তব্যের পরিবর্তে স্বয়ংক্রিয়ভাবে মানসম্মত ইংরেজি মন্তব্য ব্যবহৃত হবে।'
              )}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={busy || !studentId || selectedStudentDueBlock.blocked}
          className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold inline-flex items-center justify-center gap-2"
        >
          {selectedStudentDueBlock.blocked ? <Lock className="w-4 h-4" /> : <Check className="w-4 h-4" />}
          {selectedStudentDueBlock.blocked
            ? tx(
                language,
                `Blocked — Clear ৳${selectedStudentDueBlock.dueAmount.toLocaleString()} Due in Left / Due Archive`,
                `বন্ধ — আগে ৳${fmtDigits(selectedStudentDueBlock.dueAmount.toLocaleString(), 'bn')} বকেয়া পরিশোধ করুন`
              )
            : busy
              ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ হচ্ছে...')
              : existingCertForSelection
                ? tx(
                    language,
                    `Retrieve Existing Certificate (${formatCertificateRefDisplay(existingCertForSelection.certificateNo)})`,
                    `বিদ্যমান সনদপত্র লোড করুন (${formatCertificateRefDisplay(existingCertForSelection.certificateNo)})`
                  )
                : tx(
                    language,
                    'Generate & Save Official Landscape Certificate',
                    'অফিসিয়াল ল্যান্ডস্কেপ সনদপত্র তৈরি ও সংরক্ষণ করুন'
                  )}
        </button>
      </form>
      )}

      {/* Printable Formal A4 Landscape Certificate Preview — Strictly English */}
      {displayCert && displayBody && (
        <div className="overflow-x-auto pb-1">
          <div
            id="certificate-print-area"
            className="print-landscape-sheet relative bg-[#FFFDF7] rounded-2xl border-[6px] border-double border-[#0B3B8C] p-6 sm:p-9 shadow-sm min-w-[780px] aspect-[297/210] flex flex-col justify-between print:rounded-none print:shadow-none print:min-w-0"
          >
            {/* Inner Gold Ornamental Frame */}
            <div className="pointer-events-none absolute inset-2.5 rounded-xl border-2 border-[#D4A017]" />
            <div className="pointer-events-none absolute inset-4 rounded-lg border border-[#0B3B8C]/25" />

            {/* Exact Certificate Header Layout */}
            <div className="relative z-10 border-b-2 border-[#D4A017] pb-3.5">
              {/* Top Row: Far-Left School Code | Far-Right EMIS Code */}
              <div className="flex justify-between items-center gap-2 text-[11px] sm:text-xs font-bold text-[#0B3B8C] font-mono-num">
                <span>{englishHeader.schoolCodeLabel}</span>
                <div className="flex items-center gap-2">
                  {displayCert.id === 'draft_preview' && (
                    <span className="no-print inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase font-sans">
                      Draft
                    </span>
                  )}
                  <span>{englishHeader.emisCodeLabel}</span>
                </div>
              </div>

              {/* Center Branding Block: Logo + School Name + Council Bazar Address + ESTD-2024 */}
              <div className="mt-1.5 text-center flex flex-col items-center">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white p-1 border-2 border-[#D4A017] overflow-hidden shadow-xs">
                  <img
                    src={schoolLogoUrl || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL}
                    alt={englishHeader.schoolName}
                    data-pdf-logo="true"
                    crossOrigin="anonymous"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
                    }}
                    className="w-full h-full rounded-full object-contain"
                  />
                </div>
                <h2 className="mt-1.5 text-xl sm:text-2xl font-extrabold text-[#0B3B8C] tracking-tight font-serif leading-tight">
                  {englishHeader.schoolName}
                </h2>
                <p className="mt-0.5 text-xs sm:text-[13px] text-[#475569] font-semibold leading-snug">
                  {englishHeader.locationLine}
                </p>
                <p className="mt-0.5 text-[11px] sm:text-xs font-semibold text-[#0B3B8C] tracking-wide">
                  {englishHeader.estdLabel}
                </p>
              </div>
            </div>

            {/* Certificate Title Ribbon + Single Reference & Issue Date Row */}
            <div className="relative z-10 pt-2.5 space-y-2.5">
              <div className="text-center">
                <span className="inline-block px-10 py-1.5 rounded-lg bg-[#0B3B8C] border-2 border-[#D4A017] text-white text-base sm:text-lg font-extrabold tracking-wide font-serif shadow-xs">
                  {getCertificateHeading(displayCert.certType)}
                </span>
              </div>

              <div className="grid grid-cols-3 items-center gap-2 text-xs sm:text-[13px] font-bold text-[#1E293B] pb-2 border-b border-slate-200/80">
                <span className="text-left font-mono-num whitespace-nowrap">
                  {displayBody.formattedRefNo}
                </span>
                <span className="text-center text-[#0B3B8C] whitespace-nowrap">
                  Educational Year: {displayBody.educationalYear}
                </span>
                <span className="text-right whitespace-nowrap">
                  Issue Date: {displayBody.formattedIssueDate}
                </span>
              </div>
            </div>

            {/* Formal Strictly-English Certificate Body */}
            <div className="relative z-10 space-y-3 text-sm sm:text-[15px] leading-7 sm:leading-8 text-[#0F172A] py-2 px-2 font-serif">
              <p>{displayBody.introParagraph}</p>

              {/* Optional Saved GPA / Result Callout (ONLY shown when Add Result is checked & saved) */}
              {displayBody.resultLine && (
                <div className="rounded-lg bg-amber-50 border border-[#D4A017] px-4 py-2 text-[#0B3B8C] font-bold">
                  {displayBody.resultLine}
                </div>
              )}

              <p>{displayBody.remarksParagraph}</p>
              <p>{displayBody.closingParagraph}</p>
            </div>

            {/* Official English Footer Signatures */}
            <div className="relative z-10 pt-3 flex items-end justify-between text-xs px-2">
              <div className="text-center">
                <div className="w-40 border-b-2 border-[#0F172A] h-9" />
                <p className="mt-1.5 font-bold text-[#475569]">Office Seal & Date</p>
              </div>

              <div className="hidden sm:flex w-16 h-16 rounded-full border-2 border-[#D4A017] items-center justify-center">
                <div className="w-13 h-13 rounded-full border border-dashed border-[#0B3B8C] flex flex-col items-center justify-center text-[8px] font-extrabold text-[#0B3B8C] leading-tight">
                  <span>OFFICIAL</span>
                  <span>SEAL</span>
                </div>
              </div>

              <div className="text-center">
                <div className="w-56 border-b-2 border-[#0F172A] h-11 flex items-end justify-center pb-1">
                  {settings.headteacherSignature ? (
                    <img
                      src={settings.headteacherSignature}
                      alt="Headteacher Signature"
                      referrerPolicy="no-referrer"
                      className="max-h-10 object-contain"
                    />
                  ) : (
                    <span className="italic text-sm text-[#0B3B8C] font-serif">
                      Md Sohel Rana
                    </span>
                  )}
                </div>
                <p className="mt-1.5 font-extrabold text-[#0F172A]">Md Sohel Rana</p>
                <p className="text-[11px] font-semibold text-[#475569]">
                  Headteacher, {englishHeader.schoolName}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Issued Certificates Registry with Preview & Direct PDF Re-download on Every Row */}
      {visibleCertificates.length === 0 && isStudent ? (
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center text-sm text-[#65676B]">
          {tx(
            language,
            'No official certificates have been issued for your account yet.',
            'আপনার অ্যাকাউন্টের জন্য এখনো কোনো অফিসিয়াল সনদপত্র ইস্যু করা হয়নি।'
          )}
        </div>
      ) : visibleCertificates.length > 0 && (
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E6EB] text-sm font-bold text-[#050505]">
            {isStudent
              ? tx(language, 'My Issued Certificates', 'আমার ইস্যুকৃত সনদপত্রসমূহ')
              : tx(language, 'Previously Issued Certificates', 'পূর্বে ইস্যুকৃত সনদপত্রসমূহ')}{' '}
            ({fmtDigits(visibleCertificates.length, language)})
          </div>
          <div className="divide-y divide-[#E4E6EB]">
            {visibleCertificates.map((c) => {
              const refYearMatch = String(c.certificateNo || '').match(/^CCSC-(\d{4})-\d+$/i);
              const certYear = normalizeEducationalYear(
                c.session || (refYearMatch ? refYearMatch[1] : ''),
                c.issueDate
              );
              return (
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
                          GPA {c.gpa}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[#65676B] font-mono-num mt-0.5">
                      {formatCertificateRefDisplay(c.certificateNo)} · Class {c.className} ·
                      Educational Year: {certYear} · Issue Date:{' '}
                      {formatCertificateIssueDateEn(certYear)}
                    </p>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {(() => {
                      const certDue = getCertDueBlock(c);
                      if (certDue.blocked) {
                        return (
                          <span className="min-h-[34px] px-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-extrabold inline-flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5" />
                            {tx(
                              language,
                              `Locked (Due ৳${certDue.dueAmount.toLocaleString()})`,
                              `বন্ধ (বকেয়া ৳${fmtDigits(certDue.dueAmount.toLocaleString(), 'bn')})`
                            )}
                          </span>
                        );
                      }
                      return (
                        <>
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
                            onClick={() => void handleDirectDownloadPdf(c)}
                            className="min-h-[34px] px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {tx(language, 'PDF', 'PDF')}
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Universal High-Resolution A4 Landscape Certificate Preview Modal */}
      <UniversalDocumentPreviewModal
        open={previewState.open}
        title={previewState.title}
        subtitle={previewState.subtitle}
        orientationBadge="A4 Landscape"
        imageDataUrl={previewState.imageDataUrl}
        filename={previewState.pngFilename}
        loading={previewState.loading}
        externalPrintUrl={previewState.externalPrintUrl}
        downloadPdfLabel={tx(language, 'Download PDF', 'PDF ডাউনলোড')}
        onDownloadPdf={async () => {
          if (!previewState.rendered) return;
          const outcome = await downloadLandscapeCertificatePdf(
            previewState.rendered,
            previewState.pdfFilename,
            previewState.externalPrintUrl
          );
          if (outcome !== 'cancelled') {
            pushToast(
              'success',
              tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
            );
          }
        }}
        onClose={() => setPreviewState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
