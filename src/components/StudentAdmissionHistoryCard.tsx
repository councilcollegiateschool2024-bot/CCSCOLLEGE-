import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  GraduationCap,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  buildAdmissionPdfFilename,
  downloadAdmissionFormPdf,
  findLinkedAdmissionForStudent,
  renderAdmissionFormA4,
  studentRecordToAdmissionPdfInput,
  type RenderedAdmissionFormA4,
} from '../lib/admissionFormPdf';
import { fmtDigits, localizeClassName, tx } from '../lib/i18n';
import { collectPersonNidDocuments } from '../lib/performance';
import { buildAdmissionPrintUrl } from '../lib/printDocRoute';
import { extractEducationYear, formatDateDMY, formatTimestamp } from '../lib/utils';
import type { StudentRecord, UploadedDocumentFile, UserProfile } from '../types';
import {
  DocumentPreviewModal,
  formatFileSize,
  triggerDocumentDownload,
} from './DocumentUploadSection';
import { UniversalDocumentPreviewModal } from './UniversalDocumentPreviewModal';

interface StudentAdmissionHistoryCardProps {
  student: StudentRecord;
  linkedUser?: UserProfile | null;
  canSeeDocs: boolean;
  canSeeFinancialSummary?: boolean;
  examResultsCount?: number;
}

export const StudentAdmissionHistoryCard: React.FC<StudentAdmissionHistoryCardProps> = ({
  student,
  linkedUser,
  canSeeDocs,
  canSeeFinancialSummary = false,
  examResultsCount = 0,
}) => {
  const { language, settings, admissions, pushToast } = useSchool();

  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [pdfPreviewLoading, setPdfPreviewLoading] = useState(false);
  const [pdfRendered, setPdfRendered] = useState<RenderedAdmissionFormA4 | null>(null);
  const [pdfExternalPrintUrl, setPdfExternalPrintUrl] = useState<string | undefined>(undefined);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const linkedAdmission = useMemo(
    () => findLinkedAdmissionForStudent(student, admissions),
    [admissions, student]
  );

  const pdfInput = useMemo(
    () => studentRecordToAdmissionPdfInput(student, linkedAdmission),
    [linkedAdmission, student]
  );

  const pdfFilename = useMemo(
    () => buildAdmissionPdfFilename(pdfInput.applicantName || student.fullName),
    [pdfInput.applicantName, student.fullName]
  );

  const admissionDocs = useMemo(() => {
    const primary = collectPersonNidDocuments({
      nidDocuments:
        linkedAdmission?.nidDocuments?.length
          ? linkedAdmission.nidDocuments
          : student.nidDocuments?.length
            ? student.nidDocuments
            : linkedUser?.nidDocuments,
      identityDocType:
        linkedAdmission?.identityDocType || student.identityDocType || linkedUser?.identityDocType,
      identityDoc: linkedAdmission?.identityDoc || student.identityDoc || linkedUser?.identityDoc,
      fatherNidDoc:
        linkedAdmission?.fatherNidDoc || student.fatherNidDoc || linkedUser?.fatherNidDoc,
      motherNidDoc:
        linkedAdmission?.motherNidDoc || student.motherNidDoc || linkedUser?.motherNidDoc,
    });

    // Also include any extra docs stored on student/linkedUser that weren't in linkedAdmission
    const secondary = collectPersonNidDocuments({
      nidDocuments: student.nidDocuments?.length ? student.nidDocuments : linkedUser?.nidDocuments,
      identityDocType: student.identityDocType || linkedUser?.identityDocType,
      identityDoc: student.identityDoc || linkedUser?.identityDoc,
      fatherNidDoc: student.fatherNidDoc || linkedUser?.fatherNidDoc,
      motherNidDoc: student.motherNidDoc || linkedUser?.motherNidDoc,
    });

    const seen = new Set(primary.map((item) => item.doc.id || `${item.labelEn}:${item.doc.name}`));
    const merged = [...primary];
    for (const item of secondary) {
      const key = item.doc.id || `${item.labelEn}:${item.doc.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
    return merged;
  }, [linkedAdmission, linkedUser, student]);

  const handleOpenFormPreview = async () => {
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

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const rendered = pdfRendered || (await renderAdmissionFormA4(pdfInput, settings));
      const externalPrintUrl = buildAdmissionPrintUrl(pdfInput, settings);
      const outcome = await downloadAdmissionFormPdf(rendered, pdfFilename, externalPrintUrl);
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
      setDownloadingPdf(false);
    }
  };

  const admissionYear = extractEducationYear(
    linkedAdmission?.admissionYear || student.admissionYear || student.session || settings.academicSession
  );
  const birthRegNo = linkedAdmission?.birthCertificateNo || student.birthCertificateNo || '';
  const fatherNidNo = linkedAdmission?.fatherNidNo || student.fatherNidNo || '';
  const motherNidNo = linkedAdmission?.motherNidNo || student.motherNidNo || '';
  const prevSchool = linkedAdmission?.previousSchool || student.previousSchool || '';
  const prevClass = linkedAdmission?.previousClass || student.previousClass || '';
  const prevRoll = linkedAdmission?.previousRoll || student.previousRoll || '';
  const feeAmt = linkedAdmission?.admissionFeeAmount ?? student.admissionFeeAmount ?? 0;
  const feeDiscount = linkedAdmission?.admissionFeeDiscount ?? student.admissionFeeDiscount ?? 0;
  const feePaid = linkedAdmission?.admissionFeePaidAmount ?? student.admissionFeePaidAmount ?? 0;
  const feeStatus = linkedAdmission?.admissionFeeStatus || student.admissionFeeStatus || 'unpaid';
  const feeReceiptNo = linkedAdmission?.admissionFeeReceiptNo || student.admissionFeeReceiptNo || '';
  const feeMethod =
    linkedAdmission?.admissionFeePaymentMethod || student.admissionFeePaymentMethod || '';

  return (
    <div className="bg-white rounded-2xl border border-[#E4E6EB] p-4 space-y-3.5">
      {/* Header + Form Preview & A4 PDF Download Buttons */}
      <div className="flex items-start justify-between gap-2.5 flex-wrap">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <GraduationCap className="w-4 h-4 text-[#1877F2] shrink-0" />
            <h3 className="text-sm font-extrabold text-[#050505]">
              {tx(language, 'Admission & Academic History', 'ভর্তি ও একাডেমিক ইতিহাস')}
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              {tx(language, 'Approved & Enrolled', 'অনুমোদিত ও ভর্তি সম্পন্ন')}
            </span>
            {linkedAdmission?.verificationStatus === 'verified' && (
              <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                {tx(language, 'Docs Verified', 'নথি যাচাইকৃত')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#65676B]">
            {tx(
              language,
              'Preserved admission application record, uploaded documents, and official printable A4 admission form.',
              'সংরক্ষিত ভর্তি আবেদনের তথ্য, আপলোডকৃত কাগজপত্র এবং অফিসিয়াল A4 ভর্তি ফরম।'
            )}
          </p>
        </div>

        {/* Form Preview & A4 PDF Buttons */}
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handleOpenFormPreview}
            className="min-h-[34px] px-3 rounded-lg bg-white border border-slate-300 hover:border-[#1877F2] text-slate-700 hover:text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            title={tx(language, 'Preview Official A4 Admission Form', 'A4 ভর্তি ফরম দেখুন')}
          >
            <Eye className="w-3.5 h-3.5" />
            {tx(language, 'Form', 'ফরম')}
          </button>
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={handleDownloadPdf}
            className="min-h-[34px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            title={tx(language, 'Download Filled A4 Admission Form PDF', 'পূরণকৃত A4 ভর্তি ফরম PDF ডাউনলোড')}
          >
            {downloadingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            {tx(language, 'A4 PDF', 'A4 PDF')}
          </button>
        </div>
      </div>

      {/* Admission & Enrollment Details Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
        <div className="rounded-xl bg-[#F7F8FA] p-2.5">
          <span className="text-[11px] text-[#65676B] block">
            {tx(language, 'Admitted Class & Roll', 'ভর্তিকৃত শ্রেণি ও রোল')}
          </span>
          <p className="font-bold text-[#050505] mt-0.5">
            {localizeClassName(linkedAdmission?.appliedClass || student.className, language)} ·{' '}
            {tx(language, 'Sec', 'শাখা')} {student.section || 'A'} · {tx(language, 'Roll', 'রোল')}{' '}
            <span className="font-mono-num">{fmtDigits(student.rollNumber || '-', language)}</span>
          </p>
        </div>

        <div className="rounded-xl bg-[#F7F8FA] p-2.5">
          <span className="text-[11px] text-[#65676B] block">
            {tx(language, 'Admission Year / Type', 'ভর্তি শিক্ষাবর্ষ / ধরন')}
          </span>
          <p className="font-bold text-[#050505] mt-0.5 font-mono-num">
            {fmtDigits(admissionYear, language)} ·{' '}
            {student.admissionType === 'regular'
              ? tx(language, 'Regular Student', 'নিয়মিত শিক্ষার্থী')
              : tx(language, 'New Admission', 'নতুন ভর্তি')}
          </p>
        </div>

        <div className="rounded-xl bg-[#F7F8FA] p-2.5">
          <span className="text-[11px] text-[#65676B] block">
            {linkedAdmission
              ? tx(language, 'Application ID & Applied', 'আবেদন আইডি ও তারিখ')
              : tx(language, 'Enrollment Recorded', 'ভর্তি নথিভুক্তির তারিখ')}
          </span>
          <p className="font-bold text-[#050505] mt-0.5 truncate font-mono-num">
            {linkedAdmission
              ? `${linkedAdmission.id} · ${formatTimestamp(linkedAdmission.createdAt)}`
              : formatTimestamp(student.createdAt)}
          </p>
        </div>

        {birthRegNo && (
          <div className="rounded-xl bg-[#F7F8FA] p-2.5">
            <span className="text-[11px] text-[#65676B] block">
              {tx(language, 'Birth Certificate No.', 'জন্ম নিবন্ধন নম্বর')}
            </span>
            <p className="font-bold font-mono-num text-[#050505] mt-0.5">{birthRegNo}</p>
          </div>
        )}

        {fatherNidNo && (
          <div className="rounded-xl bg-[#F7F8FA] p-2.5">
            <span className="text-[11px] text-[#65676B] block">
              {tx(language, "Father's NID No.", 'পিতার এনআইডি নম্বর')}
            </span>
            <p className="font-bold font-mono-num text-[#050505] mt-0.5">{fatherNidNo}</p>
          </div>
        )}

        {motherNidNo && (
          <div className="rounded-xl bg-[#F7F8FA] p-2.5">
            <span className="text-[11px] text-[#65676B] block">
              {tx(language, "Mother's NID No.", 'মাতার এনআইডি নম্বর')}
            </span>
            <p className="font-bold font-mono-num text-[#050505] mt-0.5">{motherNidNo}</p>
          </div>
        )}

        {prevSchool && (
          <div className="rounded-xl bg-indigo-50/60 border border-indigo-100 p-2.5 sm:col-span-2">
            <span className="text-[11px] text-indigo-700 font-semibold block">
              {tx(language, 'Previous School / Academic Background', 'পূর্ববর্তী বিদ্যালয় / একাডেমিক তথ্য')}
            </span>
            <p className="font-bold text-[#050505] mt-0.5">
              {prevSchool}
              {prevClass ? ` · ${tx(language, 'Class', 'শ্রেণি')}: ${prevClass}` : ''}
              {prevRoll ? ` · ${tx(language, 'Roll', 'রোল')}: ${fmtDigits(prevRoll, language)}` : ''}
            </p>
          </div>
        )}

        <div className="rounded-xl bg-[#F7F8FA] p-2.5">
          <span className="text-[11px] text-[#65676B] block">
            {tx(language, 'Published Exam Records', 'সংরক্ষিত পরীক্ষার ফলাফল')}
          </span>
          <p className="font-bold font-mono-num text-[#050505] mt-0.5">
            {fmtDigits(examResultsCount, language)}{' '}
            {tx(language, examResultsCount === 1 ? 'Exam' : 'Exams', 'টি পরীক্ষা')}
          </p>
        </div>
      </div>

      {/* Admission Fee Summary (for Admin/Headteacher/Self when available) */}
      {canSeeFinancialSummary && (feeAmt > 0 || feePaid > 0 || feeReceiptNo) && (
        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3 py-2 flex items-center justify-between gap-2 flex-wrap text-xs">
          <span className="font-bold text-emerald-900 font-mono-num">
            {tx(language, 'Admission Fee:', 'ভর্তি ফি:')} ৳
            {fmtDigits(Math.max(0, feeAmt - feeDiscount), language)} ·{' '}
            {feeStatus === 'paid'
              ? tx(language, 'Paid', 'পরিশোধিত')
              : feeStatus === 'partial'
                ? tx(
                    language,
                    `Partial (৳${feePaid} paid)`,
                    `আংশিক (৳${fmtDigits(feePaid, 'bn')} জমা)`
                  )
                : tx(language, 'Unpaid', 'অপরিশোধিত')}
            {feeMethod && feePaid > 0 ? ` · ${feeMethod}` : ''}
          </span>
          {feeReceiptNo && (
            <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-300 text-emerald-800 text-[11px] font-bold font-mono-num">
              {tx(language, 'Receipt:', 'রসিদ:')} {feeReceiptNo}
            </span>
          )}
        </div>
      )}

      {/* Override Approval Audit Note if present */}
      {linkedAdmission?.approvalOverrideReason && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
          <span className="font-bold">
            {tx(language, 'Approval Override Note:', 'বিশেষ অনুমোদনের কারণ:')}
          </span>{' '}
          {linkedAdmission.approvalOverrideReason}
          {linkedAdmission.approvalOverrideBy ? ` — ${linkedAdmission.approvalOverrideBy}` : ''}
        </div>
      )}

      {/* Preserved Uploaded Admission Documents */}
      {canSeeDocs && admissionDocs.length > 0 && (
        <div className="space-y-2 pt-1 border-t border-[#E4E6EB]">
          <p className="text-xs font-extrabold text-[#050505] flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#1877F2]" />
            {tx(
              language,
              'Submitted Admission Documents',
              'ভর্তির সময় জমাকৃত কাগজপত্র'
            )}{' '}
            ({fmtDigits(admissionDocs.length, language)})
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {admissionDocs.map((item) => (
              <div
                key={item.doc.id || `${item.labelEn}_${item.doc.name}`}
                className="rounded-xl border border-blue-200 bg-blue-50/40 p-2.5 flex items-center justify-between gap-2 flex-wrap"
              >
                <div className="min-w-0 flex-1">
                  <span className="inline-block px-2 py-0.5 rounded-md bg-white border border-blue-200 text-[10px] font-extrabold text-[#1877F2]">
                    {language === 'bn' ? `${item.labelBn} (${item.labelEn})` : item.labelEn}
                  </span>
                  <p className="text-xs font-bold text-[#050505] truncate mt-0.5">
                    {item.doc.name}
                  </p>
                  <p className="text-[10px] text-[#65676B]">
                    {formatFileSize(item.doc.sizeBytes, language)}
                    {item.doc.uploadedAt
                      ? ` · ${formatDateDMY(item.doc.uploadedAt, language)}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(item.doc)}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    {tx(language, 'View', 'দেখুন')}
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDocumentDownload(item.doc)}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    {tx(language, 'Download', 'ডাউনলোড')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Uploaded Document Preview Modal */}
      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />

      {/* A4 Admission Form Preview & Download Modal */}
      <UniversalDocumentPreviewModal
        open={pdfPreviewOpen}
        title={tx(language, 'Official A4 Admission Form', 'অফিসিয়াল A4 ভর্তি ফরম')}
        subtitle={`${pdfInput.applicantName} · ${tx(language, 'Class', 'শ্রেণি')} ${localizeClassName(pdfInput.appliedClass, language)} · ${tx(language, 'Session', 'সেশন')} ${fmtDigits(admissionYear, language)}`}
        filename={pdfFilename}
        loading={pdfPreviewLoading}
        imageDataUrl={pdfRendered?.pngDataUrl || null}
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
        }}
        onClose={() => {
          setPdfPreviewOpen(false);
          setPdfRendered(null);
          setPdfExternalPrintUrl(undefined);
        }}
      />
    </div>
  );
};
