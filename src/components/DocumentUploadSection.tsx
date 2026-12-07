import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileText,
  FolderOpen,
  Loader2,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, tx } from '../lib/i18n';
import { formatDateDMY, generateSafeId } from '../lib/utils';
import { downloadUniversalDataUrl, shareUniversalFile } from '../lib/universalDownload';
import {
  ACADEMIC_CERTIFICATE_TYPES,
  NID_CATEGORY_TYPES,
  STAFF_DOCUMENT_TYPES,
  STUDENT_DOCUMENT_TYPES,
  type IdentityDocType,
  type UploadedDocumentFile,
} from '../types';

const MAX_PDF_BYTES = 1_500_000; // 1.5 MB raw PDF (~2 MB base64)
const MAX_MULTI_DOCS = 12;

const STAFF_IDENTITY_VALUES = new Set(['nid', 'birth_certificate', 'nid_or_birth', 'own_nid', 'smart_birth']);
const STAFF_CERTIFICATE_VALUES = new Set([
  'ssc_certificate',
  'hsc_certificate',
  'honours_certificate',
  'masters_certificate',
  'computer_certificate',
  'other_education_certificate',
  'academic_certificate',
  'training_certificate',
]);

function dataUrlToBlob(dataUrl: string, fallbackMime?: string): Blob | null {
  try {
    if (!dataUrl.startsWith('data:')) return null;
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(5, commaIdx);
    const base64Part = dataUrl.slice(commaIdx + 1);
    const isBase64 = header.includes(';base64');
    const mime = header.split(';')[0] || fallbackMime || 'application/octet-stream';
    if (!isBase64) {
      return new Blob([decodeURIComponent(base64Part)], { type: mime });
    }
    const binary = atob(base64Part);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function resolveDownloadFileName(doc: UploadedDocumentFile): string {
  const baseName = (doc.name || doc.categoryLabel || 'document').trim().replace(/[\\/:*?"<>|]+/g, '_');
  const isPdf = doc.mimeType === 'application/pdf' || doc.dataUrl.startsWith('data:application/pdf');
  if (isPdf) {
    return baseName.toLowerCase().endsWith('.pdf') ? baseName : `${baseName}.pdf`;
  }
  if (/\.(jpg|jpeg|png|webp|gif)$/i.test(baseName)) return baseName;
  const ext = doc.mimeType === 'image/png' ? 'png' : doc.mimeType === 'image/webp' ? 'webp' : 'jpg';
  return `${baseName}.${ext}`;
}

async function fileToUploadedDocument(
  file: File,
  meta?: { category?: string; categoryLabel?: string }
): Promise<UploadedDocumentFile> {
  const mime = file.type || '';
  const isPdf = mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage = mime.startsWith('image/');

  if (!isPdf && !isImage) {
    throw new Error('Only image (JPG, PNG, WEBP) or PDF files are supported.');
  }

  if (isPdf) {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error('PDF file is too large. Please upload a PDF under 1.5 MB.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read PDF file.'));
      reader.readAsDataURL(file);
    });
    return {
      id: generateSafeId('doc'),
      name: file.name.slice(0, 120),
      ...(meta?.category ? { category: meta.category } : {}),
      ...(meta?.categoryLabel ? { categoryLabel: meta.categoryLabel } : {}),
      mimeType: 'application/pdf',
      dataUrl,
      sizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
    };
  }

  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });

  const compressedUrl = await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });

  return {
    id: generateSafeId('doc'),
    name: file.name.slice(0, 120),
    ...(meta?.category ? { category: meta.category } : {}),
    ...(meta?.categoryLabel ? { categoryLabel: meta.categoryLabel } : {}),
    mimeType: 'image/jpeg',
    dataUrl: compressedUrl,
    sizeBytes: Math.round((compressedUrl.length * 3) / 4),
    uploadedAt: new Date().toISOString(),
  };
}

export function formatFileSize(bytes?: number, lang: 'en' | 'bn' = 'en'): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${fmtDigits(bytes, lang)} B`;
  const kb = Math.round(bytes / 1024);
  if (kb < 1024) return `${fmtDigits(kb, lang)} KB`;
  return `${fmtDigits((kb / 1024).toFixed(1), lang)} MB`;
}

export function triggerDocumentDownload(doc: UploadedDocumentFile) {
  if (!doc.dataUrl) return;
  const filename = resolveDownloadFileName(doc);
  void downloadUniversalDataUrl(doc.dataUrl, filename, doc.mimeType);
}

/**
 * Reusable preview modal for any uploaded image or PDF document.
 * Uses Blob Object URLs with automatic revocation so large PDFs and images render reliably across browsers and mobile WebViews.
 */
export const DocumentPreviewModal: React.FC<{
  doc: UploadedDocumentFile | null;
  onClose: () => void;
}> = ({ doc, onClose }) => {
  const { language } = useSchool();
  const [objectUrl, setObjectUrl] = useState<string>('');

  useEffect(() => {
    if (!doc?.dataUrl) {
      setObjectUrl('');
      return;
    }
    const blob = dataUrlToBlob(doc.dataUrl, doc.mimeType);
    if (!blob) {
      setObjectUrl(doc.dataUrl);
      return;
    }
    const url = URL.createObjectURL(blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [doc]);

  if (!doc) return null;
  const isPdf = doc.mimeType === 'application/pdf' || doc.dataUrl.startsWith('data:application/pdf');
  const previewSrc = objectUrl || doc.dataUrl;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white rounded-2xl max-w-3xl w-full max-h-[92dvh] flex flex-col shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
          <div className="min-w-0">
            {doc.categoryLabel && (
              <span className="inline-block mb-0.5 px-2 py-0.5 rounded-md bg-[#E7F3FF] text-[#1877F2] text-[10px] font-bold">
                {doc.categoryLabel}
              </span>
            )}
            <p className="text-sm font-bold text-[#050505] truncate">{doc.name}</p>
            <p className="text-[11px] text-[#65676B]">
              {formatFileSize(doc.sizeBytes, language)}
              {doc.uploadedAt ? ` · ${formatDateDMY(doc.uploadedAt, language)}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => triggerDocumentDownload(doc)}
              className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              {tx(language, 'Download', 'ডাউনলোড')}
            </button>
            <button
              type="button"
              onClick={() =>
                void shareUniversalFile({
                  dataUrl: doc.dataUrl,
                  filename: resolveDownloadFileName(doc),
                  mimeType: doc.mimeType,
                })
              }
              className="min-h-[36px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1"
            >
              <Share2 className="w-3.5 h-3.5" />
              {tx(language, 'Share', 'শেয়ার')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#050505]"
              aria-label={tx(language, 'Close', 'বন্ধ করুন')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain bg-slate-100 p-4 pb-12 flex flex-col items-center justify-center min-h-[320px] gap-3 rounded-b-2xl">
          {isPdf ? (
            <>
              <iframe
                src={previewSrc}
                title={doc.name}
                className="w-full h-[68vh] rounded-lg border border-slate-200 bg-white"
              />
              <p className="text-[11px] text-[#65676B] text-center">
                {tx(
                  language,
                  'If the PDF preview is blank on mobile, tap Download above to open it on your device.',
                  'মোবাইলে পিডিএফ প্রিভিউ না দেখালে উপরের ডাউনলোড বাটনে চাপ দিয়ে ফাইলটি খুলুন।'
                )}
              </p>
            </>
          ) : (
            <img
              src={previewSrc}
              alt={doc.name}
              className="max-w-full max-h-[72vh] object-contain rounded-lg shadow-sm bg-white"
            />
          )}
        </div>
      </div>
    </div>
  );
};

interface DocumentUploadSectionProps {
  mode: 'staff' | 'student';
  identityDocType: IdentityDocType;
  identityDoc: UploadedDocumentFile | null;
  onChangeIdentityDocType: (t: IdentityDocType) => void;
  onChangeIdentityDoc: (doc: UploadedDocumentFile | null) => void;
  nidDocuments?: UploadedDocumentFile[];
  onChangeNidDocuments?: (docs: UploadedDocumentFile[]) => void;
  fatherNidDoc?: UploadedDocumentFile | null;
  motherNidDoc?: UploadedDocumentFile | null;
  onChangeFatherNidDoc?: (doc: UploadedDocumentFile | null) => void;
  onChangeMotherNidDoc?: (doc: UploadedDocumentFile | null) => void;
  academicCertificates?: UploadedDocumentFile[];
  trainingCertificates?: UploadedDocumentFile[];
  onChangeAcademicCertificates?: (docs: UploadedDocumentFile[]) => void;
  onChangeTrainingCertificates?: (docs: UploadedDocumentFile[]) => void;
  readOnly?: boolean;
}

type UnifiedDocEntry = {
  doc: UploadedDocumentFile;
  bucket: 'nid' | 'academic' | 'training';
};

export const DocumentUploadSection: React.FC<DocumentUploadSectionProps> = ({
  mode,
  identityDocType,
  identityDoc,
  onChangeIdentityDocType,
  onChangeIdentityDoc,
  nidDocuments,
  onChangeNidDocuments,
  fatherNidDoc,
  motherNidDoc,
  onChangeFatherNidDoc,
  onChangeMotherNidDoc,
  academicCertificates = [],
  trainingCertificates = [],
  onChangeAcademicCertificates,
  onChangeTrainingCertificates,
  readOnly = false,
}) => {
  const { language, pushToast } = useSchool();
  const [previewDoc, setPreviewDoc] = useState<UploadedDocumentFile | null>(null);
  const dropdownOptions = mode === 'staff' ? STAFF_DOCUMENT_TYPES : STUDENT_DOCUMENT_TYPES;
  const [selectedCategory, setSelectedCategory] = useState<string>(dropdownOptions[0].value);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!dropdownOptions.some((o) => o.value === selectedCategory)) {
      setSelectedCategory(dropdownOptions[0].value);
    }
  }, [dropdownOptions, selectedCategory]);

  // Merge categorized nidDocuments with legacy identityDoc / fatherNidDoc / motherNidDoc without duplicates
  const mergedNidList = useMemo<UploadedDocumentFile[]>(() => {
    const out: UploadedDocumentFile[] = [];
    const seenIds = new Set<string>();

    for (const d of nidDocuments || []) {
      if (!d || seenIds.has(d.id)) continue;
      seenIds.add(d.id);
      out.push(d);
    }

    if (identityDoc && !seenIds.has(identityDoc.id)) {
      seenIds.add(identityDoc.id);
      const fallbackCat =
        identityDoc.category ||
        (mode === 'student'
          ? 'student_birth_certificate'
          : identityDocType === 'birth_certificate'
            ? 'birth_certificate'
            : 'nid');
      const opt =
        dropdownOptions.find((c) => c.value === fallbackCat) ||
        NID_CATEGORY_TYPES.find((c) => c.value === fallbackCat);
      out.push({
        ...identityDoc,
        category: fallbackCat,
        categoryLabel:
          identityDoc.categoryLabel ||
          opt?.labelEn ||
          (mode === 'student' ? "Student's Birth Certificate" : 'NID'),
      });
    }

    if (fatherNidDoc && !seenIds.has(fatherNidDoc.id)) {
      seenIds.add(fatherNidDoc.id);
      out.push({
        ...fatherNidDoc,
        category: fatherNidDoc.category || 'father_nid',
        categoryLabel: fatherNidDoc.categoryLabel || "Father's NID",
      });
    }

    if (motherNidDoc && !seenIds.has(motherNidDoc.id)) {
      seenIds.add(motherNidDoc.id);
      out.push({
        ...motherNidDoc,
        category: motherNidDoc.category || 'mother_nid',
        categoryLabel: motherNidDoc.categoryLabel || "Mother's NID",
      });
    }

    return out;
  }, [dropdownOptions, fatherNidDoc, identityDoc, identityDocType, mode, motherNidDoc, nidDocuments]);

  // Unified display list across NID/Identity, Academic Certificates, and Training Certificates
  const allUploadedDocs = useMemo<UnifiedDocEntry[]>(() => {
    const entries: UnifiedDocEntry[] = [];
    const seen = new Set<string>();

    for (const d of mergedNidList) {
      if (!d || seen.has(d.id)) continue;
      seen.add(d.id);
      entries.push({ doc: d, bucket: 'nid' });
    }

    if (mode === 'staff') {
      for (const d of academicCertificates) {
        if (!d || seen.has(d.id)) continue;
        seen.add(d.id);
        entries.push({
          doc: {
            ...d,
            category: d.category || 'other_education_certificate',
            categoryLabel: d.categoryLabel || 'Other Education-Related Certificate',
          },
          bucket: 'academic',
        });
      }
      for (const d of trainingCertificates) {
        if (!d || seen.has(d.id)) continue;
        seen.add(d.id);
        entries.push({
          doc: {
            ...d,
            category: d.category || 'training_certificate',
            categoryLabel: d.categoryLabel || 'Training Certificate',
          },
          bucket: 'training',
        });
      }
    }

    return entries;
  }, [academicCertificates, mergedNidList, mode, trainingCertificates]);

  // Keep legacy single-slot props synchronized for verification API & historical compatibility
  const syncLegacyNidSlots = (nextList: UploadedDocumentFile[]) => {
    if (mode === 'student') {
      const birthDoc =
        nextList.find(
          (d) =>
            d.category === 'student_birth_certificate' ||
            d.category === 'birth_certificate' ||
            d.category === 'smart_birth' ||
            d.category === 'own_nid'
        ) || null;
      onChangeIdentityDoc(birthDoc);
      onChangeIdentityDocType('birth_certificate');

      const fatherDoc =
        nextList.find((d) => d.category === 'father_nid') ||
        nextList.find((d) => d.category === 'parents_nid' || d.category === 'guardian_nid') ||
        null;
      const motherDoc =
        nextList.find((d) => d.category === 'mother_nid') ||
        nextList.find(
          (d) =>
            (d.category === 'parents_nid' || d.category === 'guardian_nid') &&
            d.id !== fatherDoc?.id
        ) ||
        null;

      if (onChangeFatherNidDoc) {
        onChangeFatherNidDoc(fatherDoc);
      }
      if (onChangeMotherNidDoc) {
        onChangeMotherNidDoc(motherDoc);
      }
      return;
    }

    const staffIdDoc =
      nextList.find((d) => STAFF_IDENTITY_VALUES.has(d.category || '')) ||
      nextList[0] ||
      null;
    onChangeIdentityDoc(staffIdDoc);
    onChangeIdentityDocType(
      staffIdDoc?.category === 'birth_certificate' || staffIdDoc?.category === 'smart_birth'
        ? 'birth_certificate'
        : 'nid'
    );
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const chosenOpt =
      dropdownOptions.find((c) => c.value === selectedCategory) || dropdownOptions[0];

    setBusy(true);
    try {
      const isStaffCert =
        mode === 'staff' &&
        STAFF_CERTIFICATE_VALUES.has(chosenOpt.value) &&
        Boolean(onChangeAcademicCertificates);

      if (isStaffCert && onChangeAcademicCertificates) {
        const remaining = MAX_MULTI_DOCS - academicCertificates.length;
        if (remaining <= 0) {
          pushToast(
            'error',
            tx(
              language,
              `Maximum ${MAX_MULTI_DOCS} education certificates allowed.`,
              `সর্বোচ্চ ${fmtDigits(MAX_MULTI_DOCS, 'bn')}টি শিক্ষাগত সনদ আপলোড করা যাবে।`
            )
          );
          return;
        }
        const added: UploadedDocumentFile[] = [];
        for (const f of files.slice(0, remaining)) {
          added.push(
            await fileToUploadedDocument(f, {
              category: chosenOpt.value,
              categoryLabel: chosenOpt.labelEn,
            })
          );
        }
        if (added.length > 0) {
          onChangeAcademicCertificates([...academicCertificates, ...added]);
        }
      } else {
        // Staff NID / Birth Certificate OR Student's Birth Certificate / Father's NID / Mother's NID
        const remaining = MAX_MULTI_DOCS - mergedNidList.length;
        if (remaining <= 0) {
          pushToast(
            'error',
            tx(
              language,
              `Maximum ${MAX_MULTI_DOCS} documents allowed.`,
              `সর্বোচ্চ ${fmtDigits(MAX_MULTI_DOCS, 'bn')}টি নথি আপলোড করা যাবে।`
            )
          );
          return;
        }
        const added: UploadedDocumentFile[] = [];
        for (const f of files.slice(0, remaining)) {
          added.push(
            await fileToUploadedDocument(f, {
              category: chosenOpt.value,
              categoryLabel: chosenOpt.labelEn,
            })
          );
        }
        if (added.length > 0) {
          const nextList = [...mergedNidList, ...added].slice(0, MAX_MULTI_DOCS);
          onChangeNidDocuments?.(nextList);
          syncLegacyNidSlots(nextList);
        }
      }

      pushToast(
        'success',
        tx(
          language,
          `${chosenOpt.labelEn} uploaded`,
          `${chosenOpt.labelBn} আপলোড সম্পন্ন হয়েছে`
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not upload document', 'নথি আপলোড করা যায়নি')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = (entry: UnifiedDocEntry) => {
    if (entry.bucket === 'academic' && onChangeAcademicCertificates) {
      onChangeAcademicCertificates(academicCertificates.filter((d) => d.id !== entry.doc.id));
      return;
    }
    if (entry.bucket === 'training' && onChangeTrainingCertificates) {
      onChangeTrainingCertificates(trainingCertificates.filter((d) => d.id !== entry.doc.id));
      return;
    }
    const nextList = mergedNidList.filter((d) => d.id !== entry.doc.id);
    onChangeNidDocuments?.(nextList);
    syncLegacyNidSlots(nextList);
  };

  const getDisplayLabel = (doc: UploadedDocumentFile) => {
    const exactMatch =
      dropdownOptions.find((c) => c.value === doc.category) ||
      STAFF_DOCUMENT_TYPES.find((c) => c.value === doc.category) ||
      STUDENT_DOCUMENT_TYPES.find((c) => c.value === doc.category) ||
      NID_CATEGORY_TYPES.find((c) => c.value === doc.category) ||
      ACADEMIC_CERTIFICATE_TYPES.find((c) => c.value === doc.category);
    if (exactMatch) {
      return language === 'bn'
        ? `${exactMatch.labelBn} (${exactMatch.labelEn})`
        : exactMatch.labelEn;
    }
    return doc.categoryLabel || tx(language, 'Document', 'নথি');
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-[#1877F2] shrink-0" />
          <div>
            <p className="text-xs font-extrabold text-slate-900">
              {mode === 'staff'
                ? tx(language, 'Teacher & Staff Document Upload', 'শিক্ষক ও কর্মচারীর কাগজপত্র আপলোড')
                : tx(language, 'Student Document Upload', 'শিক্ষার্থীর কাগজপত্র আপলোড')}
            </p>
            <p className="text-[11px] text-[#65676B]">
              {mode === 'staff'
                ? tx(
                    language,
                    'Upload NID, Birth Certificate, SSC/HSC/Honours/Masters, Computer, or Other Education Certificate (Image or PDF).',
                    'এনআইডি, জন্ম নিবন্ধন সনদ, এসএসসি/এইচএসসি/অনার্স/মাস্টার্স, কম্পিউটার বা অন্যান্য শিক্ষা সনদ (ছবি বা পিডিএফ) আপলোড করুন।'
                  )
                : tx(
                    language,
                    "Select Student's Birth Certificate, Father's NID, or Mother's NID from the dropdown and upload.",
                    'ড্রপডাউন থেকে শিক্ষার্থীর জন্ম নিবন্ধন সনদ, পিতার এনআইডি অথবা মাতার এনআইডি নির্বাচন করে আপলোড করুন।'
                  )}
            </p>
          </div>
        </div>
        <span className="text-[11px] font-bold font-mono-num text-[#1877F2]">
          {fmtDigits(allUploadedDocs.length, language)}{' '}
          {tx(language, 'uploaded', 'টি সংযুক্ত')}
        </span>
      </div>

      {!readOnly && (
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-center">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label={tx(language, 'Document Type', 'নথির ধরন')}
            className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
          >
            {dropdownOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {language === 'bn' ? `${opt.labelBn} — ${opt.labelEn}` : opt.labelEn}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            {busy
              ? tx(language, 'Uploading...', 'আপলোড হচ্ছে...')
              : tx(language, 'Upload Document', 'নথি আপলোড করুন')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,application/pdf"
            onChange={handleUpload}
            className="hidden"
          />
        </div>
      )}

      {allUploadedDocs.length === 0 ? (
        <p className="text-[11px] text-[#65676B] bg-white rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-center">
          {tx(
            language,
            'No documents uploaded yet. Choose a document type above and click Upload.',
            'এখনো কোনো নথি আপলোড করা হয়নি। উপরে নথির ধরন বেছে আপলোড করুন।'
          )}
        </p>
      ) : (
        <div className="space-y-2">
          {allUploadedDocs.map((entry) => {
            const { doc } = entry;
            const isPdf =
              doc.mimeType === 'application/pdf' ||
              doc.dataUrl.startsWith('data:application/pdf');
            return (
              <div
                key={doc.id}
                className="flex items-center justify-between gap-2.5 rounded-xl bg-white border border-slate-200 p-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isPdf ? (
                    <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                  ) : (
                    <img
                      src={doc.dataUrl}
                      alt={doc.name}
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-50"
                    />
                  )}
                  <div className="min-w-0">
                    <span className="inline-block px-2 py-0.5 rounded-md bg-[#E7F3FF] text-[10px] font-extrabold text-[#1877F2] mb-0.5">
                      {getDisplayLabel(doc)}
                    </span>
                    <p className="text-xs font-bold text-[#050505] truncate">{doc.name}</p>
                    <p className="text-[10px] text-[#65676B]">
                      {formatFileSize(doc.sizeBytes, language)}
                      {doc.uploadedAt ? ` · ${formatDateDMY(doc.uploadedAt, language)}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(doc)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {tx(language, 'Preview', 'প্রিভিউ')}
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDocumentDownload(doc)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1"
                    title={tx(language, 'Download', 'ডাউনলোড')}
                  >
                    <Download className="w-3.5 h-3.5" />
                    {tx(language, 'Download', 'ডাউনলোড')}
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemove(entry)}
                      className="min-h-[32px] px-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-[#E41E3F] text-[11px] font-bold inline-flex items-center"
                      title={tx(language, 'Remove', 'মুছুন')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};
