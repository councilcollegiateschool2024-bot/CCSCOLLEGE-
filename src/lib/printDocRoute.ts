import type {
  CertificateRecord,
  FeeReceiptRecord,
  MarksheetVerificationRecord,
  MasterExamRoutineRecord,
  SchoolSettings,
  StudentRecord,
  SubjectMark,
  TabulationSubjectColumn,
} from '../types';
import type { AppLang } from './i18n';
import type { AdmitCardRoutineRow } from './documentExport';
import type { AdmissionFormPdfInput } from './admissionFormPdf';
import { isCapacitorNative, sanitizeDownloadFilename } from './universalDownload';
import {
  countFailedSubjects,
  countPassedSubjects,
  isAttemptedSubjectMark,
  sanitizeHeadteacherName,
  sanitizeHeadteacherNameBn,
} from './utils';

export const DEPLOYED_WEB_APP_URL =
  'https://councilcollegiateschool2024-bot.github.io/CCSCOLLEGE-/';

export type PrintDocType =
  | 'marksheet'
  | 'bulk_marksheet'
  | 'tabulation'
  | 'certificate'
  | 'admission'
  | 'routine'
  | 'admit_card'
  | 'receipt'
  | 'snapshot';

export interface ParsedPrintDocRoute {
  type: PrintDocType;
  studentId?: string;
  className?: string;
  exam?: string;
  year?: string;
  rid?: string;
  rids?: string[];
  order?: 'roll' | 'merit';
  certId?: string;
  id?: string;
  tok?: string;
  copy?: 'master' | 'student';
  lang?: AppLang;
  autoprint: boolean;
  encodedData?: string;
}

const VALID_PRINT_DOC_TYPES = new Set<PrintDocType>([
  'marksheet',
  'bulk_marksheet',
  'tabulation',
  'certificate',
  'admission',
  'routine',
  'admit_card',
  'receipt',
  'snapshot',
]);

/**
 * Resolves the canonical public `https://` base URL of the deployed web app
 * so Android WebView can hand off `?printDoc=...` links cleanly to Chrome Browser.
 */
export function getExternalWebAppBaseUrl(): string {
  if (typeof window === 'undefined') return DEPLOYED_WEB_APP_URL;
  try {
    const loc = window.location;
    const protocol = (loc.protocol || '').toLowerCase();
    const host = (loc.hostname || '').toLowerCase();
    const isLocalHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local');

    if ((protocol === 'https:' || protocol === 'http:') && !(isCapacitorNative() && isLocalHost)) {
      const cleanPath = (loc.pathname || '/').replace(/index\.html$/i, '');
      return `${loc.origin}${cleanPath}`;
    }
  } catch {
    // Fallback to deployed GitHub Pages URL
  }
  return DEPLOYED_WEB_APP_URL;
}

/**
 * UTF-8 safe URL-safe Base64 encoder for compact document payloads inside `?printDoc=...` links.
 */
export function encodePrintPayloadToUrlParam(data: unknown): string {
  try {
    const json = JSON.stringify(data);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      binary += String.fromCharCode.apply(null, Array.from(sub));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  } catch {
    return '';
  }
}

/**
 * UTF-8 safe URL-safe Base64 decoder with strict size guard against malformed/oversized payloads.
 */
export function decodePrintPayloadFromUrlParam<T = Record<string, unknown>>(
  encoded?: string | null
): T | null {
  if (!encoded || typeof encoded !== 'string') return null;
  const trimmed = encoded.trim();
  if (!trimmed || trimmed.length > 48000) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) return null;
  try {
    const padLen = (4 - (trimmed.length % 4)) % 4;
    const b64 = trimmed.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as T;
  } catch {
    return null;
  }
}

export function compactSettingsForPrint(settings: SchoolSettings): Partial<SchoolSettings> {
  return {
    schoolName: settings.schoolName || 'Council Collegiate School and College',
    schoolNameBn: settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
    establishedYear: settings.establishedYear || '2024',
    address: settings.address || 'Council Bazar, Ranishankail, Thakurgaon',
    schoolCode: settings.schoolCode || '491957',
    emisCode: settings.emisCode || '0070240143',
    academicSession: settings.academicSession || String(new Date().getFullYear()),
    headteacherName: sanitizeHeadteacherName(settings.headteacherName),
    headteacherNameBn: sanitizeHeadteacherNameBn(settings.headteacherNameBn),
    language: settings.language || 'en',
  };
}

function buildPrintUrl(params: Record<string, string | undefined>, dataObj?: unknown): string {
  const base = getExternalWebAppBaseUrl();
  const url = new URL(base);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      url.searchParams.set(k, String(v).trim());
    }
  });
  url.searchParams.set('autoprint', '1');
  if (dataObj !== undefined) {
    const encoded = encodePrintPayloadToUrlParam(dataObj);
    // Keep URL safely under Android Chrome / Intent URL limits (~12KB)
    if (encoded && encoded.length <= 10500) {
      url.searchParams.set('d', encoded);
    }
  }
  return url.toString();
}

function compactMarksheetRecord(
  record: MarksheetVerificationRecord
): Partial<MarksheetVerificationRecord> {
  return {
    id: record.id,
    examName: record.examName,
    session: record.session,
    className: record.className,
    studentId: record.studentId,
    studentName: record.studentName,
    fatherName: record.fatherName,
    motherName: record.motherName,
    rollNumber: record.rollNumber,
    section: record.section,
    subjects: record.subjects,
    totalMarks: record.totalMarks,
    obtainedTotal: record.obtainedTotal,
    gpa: record.gpa,
    letterGrade: record.letterGrade,
    meritRank: record.meritRank,
    classTotalStudents: record.classTotalStudents,
    schoolName: record.schoolName,
    schoolCode: record.schoolCode,
    emisCode: record.emisCode,
    establishedYear: record.establishedYear,
    address: record.address,
    classTeacherName: record.classTeacherName,
    headteacherName: 'Md. Sohel Rana',
  };
}

export function buildSingleMarksheetPrintUrl(
  record: MarksheetVerificationRecord,
  extra?: { studentId?: string; exam?: string; year?: string; rid?: string }
): string {
  const compactRecord = compactMarksheetRecord(record);

  return buildPrintUrl(
    {
      singleMarksheet: 'true',
      studentId: extra?.studentId || record.studentId || '',
      exam: extra?.exam || record.examName || '',
      year: extra?.year || record.session || '',
      rid: extra?.rid || record.id || '',
    },
    { record: compactRecord }
  );
}

export function buildMarksheetPrintUrl(
  record: MarksheetVerificationRecord,
  extra?: { studentId?: string; exam?: string; year?: string; rid?: string }
): string {
  return buildSingleMarksheetPrintUrl(record, extra);
}

export function buildBulkClassMarksheetsPrintUrl(params: {
  className: string;
  examName: string;
  year: string;
  order?: 'roll' | 'merit';
  records: MarksheetVerificationRecord[];
}): string {
  const resolvedOrder: 'roll' | 'merit' = params.order === 'roll' ? 'roll' : 'merit';
  const safeRids = params.records
    .map((r) => String(r.id || '').trim())
    .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
    .slice(0, 500);

  const compactRecords = params.records.slice(0, 500).map((r) => ({
    id: r.id,
    examName: r.examName,
    session: r.session,
    className: r.className,
    studentId: r.studentId,
    studentName: r.studentName,
    fatherName: r.fatherName,
    motherName: r.motherName,
    rollNumber: r.rollNumber,
    section: r.section,
    subjects: r.subjects,
    totalMarks: r.totalMarks,
    obtainedTotal: r.obtainedTotal,
    gpa: r.gpa,
    letterGrade: r.letterGrade,
    meritRank: r.meritRank,
    classTotalStudents: r.classTotalStudents,
    classTeacherName: r.classTeacherName,
  }));

  return buildPrintUrl(
    {
      bulkMarksheet: 'true',
      class: params.className,
      exam: params.examName,
      year: params.year,
      order: resolvedOrder,
      ...(safeRids.length > 0 ? { rids: safeRids.join(',') } : {}),
    },
    {
      className: params.className,
      examName: params.examName,
      year: params.year,
      order: resolvedOrder,
      records: compactRecords,
    }
  );
}

const TABULATION_PRINT_CACHE_KEY = 'ccs_tabulation_print_cache_v1';

export interface TabulationPrintCachePayload {
  className: string;
  examName: string;
  year: string;
  order?: 'roll' | 'merit';
  classTeacherName?: string;
  subjectColumns: TabulationSubjectColumn[];
  rows: Array<{
    id: string;
    studentId: string;
    studentName: string;
    rollNumber: string;
    className: string;
    examName: string;
    session?: string;
    subjects?: SubjectMark[];
    failedSubjectCount?: number;
    passedSubjectCount?: number;
    totalMarks: number;
    obtainedTotal: number;
    gpa: number;
    letterGrade: string;
  }>;
  savedAt: number;
}

export function saveTabulationPrintCache(payload: Omit<TabulationPrintCachePayload, 'savedAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    const cleanPayload: TabulationPrintCachePayload = {
      ...payload,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(TABULATION_PRINT_CACHE_KEY, JSON.stringify(cleanPayload));
  } catch {
    // Ignore storage quota errors
  }
}

export function readTabulationPrintCache(
  className?: string,
  examName?: string,
  year?: string
): TabulationPrintCachePayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(TABULATION_PRINT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TabulationPrintCachePayload;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.rows)) return null;
    // Match class (case-insensitive) and exam/year when provided
    const norm = (v?: string) => String(v || '').trim().toLowerCase();
    if (className && norm(parsed.className) !== norm(className)) return null;
    if (year && parsed.year && norm(parsed.year) !== norm(year)) return null;
    if (examName && parsed.examName && norm(parsed.examName) !== norm(examName)) {
      const pExam = norm(parsed.examName);
      const tExam = norm(examName);
      if (!pExam.includes(tExam) && !tExam.includes(pExam)) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function buildTabulationPrintUrl(params: {
  className: string;
  examName: string;
  year: string;
  order?: 'roll' | 'merit';
  subjectColumns?: TabulationSubjectColumn[];
  rows: Array<{
    id: string;
    studentId: string;
    studentName: string;
    rollNumber: string;
    className: string;
    examName: string;
    session?: string;
    subjects?: SubjectMark[];
    failedSubjectCount?: number;
    passedSubjectCount?: number;
    totalMarks: number;
    obtainedTotal: number;
    gpa: number;
    letterGrade: string;
  }>;
  settings: SchoolSettings;
  classTeacherName?: string;
}): string {
  const resolvedOrder: 'roll' | 'merit' = params.order === 'roll' ? 'roll' : 'merit';
  const safeRids = params.rows
    .map((r) => String(r.id || '').trim())
    .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
    .slice(0, 120);

  const compactSubjectColumns = (params.subjectColumns || []).map((c) => ({
    key: c.key,
    code: c.code,
    name: c.name,
    fullMarks: c.fullMarks,
    ...(c.writtenFull !== undefined ? { writtenFull: c.writtenFull } : {}),
    ...(c.oralFull !== undefined ? { oralFull: c.oralFull } : {}),
    ...(c.practicalFull !== undefined ? { practicalFull: c.practicalFull } : {}),
  }));

  const compactRowsWithSubjects = params.rows.slice(0, 120).map((r) => ({
    id: r.id,
    studentId: r.studentId,
    studentName: r.studentName,
    rollNumber: r.rollNumber,
    className: r.className,
    examName: r.examName,
    session: r.session,
    subjects: (r.subjects || [])
      .filter(isAttemptedSubjectMark)
      .map((s) => ({
        subjectCode: s.subjectCode || '',
        subject: s.subject,
        fullMarks: s.fullMarks,
        passMarks: s.passMarks,
        ...(s.writtenFull !== undefined ? { writtenFull: s.writtenFull } : {}),
        ...(s.oralFull !== undefined ? { oralFull: s.oralFull } : {}),
        ...(s.practicalFull !== undefined ? { practicalFull: s.practicalFull } : {}),
        ...(s.writtenMarks !== undefined ? { writtenMarks: s.writtenMarks } : {}),
        ...(s.oralMarks !== undefined ? { oralMarks: s.oralMarks } : {}),
        ...(s.practicalMarks !== undefined ? { practicalMarks: s.practicalMarks } : {}),
        obtainedMarks: s.obtainedMarks,
        grade: s.grade,
        gpa: s.gpa,
      })),
    totalMarks: r.totalMarks,
    obtainedTotal: r.obtainedTotal,
    gpa: r.gpa,
    letterGrade: r.letterGrade,
    failedSubjectCount: countFailedSubjects(r),
    passedSubjectCount: countPassedSubjects(r),
  }));

  const compactRowsSummaryOnly = params.rows.slice(0, 120).map((r) => ({
    id: r.id,
    studentId: r.studentId,
    studentName: r.studentName,
    rollNumber: r.rollNumber,
    className: r.className,
    examName: r.examName,
    session: r.session,
    totalMarks: r.totalMarks,
    obtainedTotal: r.obtainedTotal,
    gpa: r.gpa,
    letterGrade: r.letterGrade,
    failedSubjectCount: countFailedSubjects(r),
    passedSubjectCount: countPassedSubjects(r),
  }));

  const fullPayload = {
    className: params.className,
    examName: params.examName,
    year: params.year,
    order: resolvedOrder,
    classTeacherName: params.classTeacherName || '',
    settings: compactSettingsForPrint(params.settings),
    subjectColumns: compactSubjectColumns,
    rows: compactRowsWithSubjects,
  };

  // Prefer full subject marks inside the URL when under the safe URL budget; otherwise
  // keep subjectColumns + summary rows in the URL while /api/marksheets/bulk, local cache,
  // and Firestore snapshots hydrate the full per-subject marks seamlessly.
  const encodedFull = encodePrintPayloadToUrlParam(fullPayload);
  const chosenPayload =
    encodedFull && encodedFull.length <= 10500
      ? fullPayload
      : {
          ...fullPayload,
          rows: compactRowsSummaryOnly,
        };

  return buildPrintUrl(
    {
      printTabulation: 'true',
      class: params.className,
      exam: params.examName,
      year: params.year,
      order: resolvedOrder,
      ...(safeRids.length > 0 ? { rids: safeRids.join(',') } : {}),
    },
    chosenPayload
  );
}

export function buildCertificatePrintUrl(
  cert: CertificateRecord,
  settings: SchoolSettings
): string {
  const compactCert: Partial<CertificateRecord> = {
    id: cert.id,
    certificateNo: cert.certificateNo,
    certType: cert.certType,
    studentId: cert.studentId,
    studentName: cert.studentName,
    studentNameBn: cert.studentNameBn,
    fatherName: cert.fatherName,
    motherName: cert.motherName,
    guardianName: cert.guardianName,
    studentGender: cert.studentGender,
    className: cert.className,
    rollNumber: cert.rollNumber,
    session: cert.session,
    issueDate: cert.issueDate,
    includeResult: cert.includeResult,
    gpa: cert.gpa,
    examName: cert.examName,
    remarks: cert.remarks,
  };

  return buildPrintUrl(
    {
      directPdf: 'certificate',
      id: cert.studentId || cert.id || '',
      certId: cert.id || cert.certificateNo || '',
    },
    { cert: compactCert, settings: compactSettingsForPrint(settings) }
  );
}

export function buildAdmissionPrintUrl(
  input: AdmissionFormPdfInput,
  settings: SchoolSettings
): string {
  const { studentPhotoUrl: _omitPhoto, ...compactInput } = input;
  return buildPrintUrl(
    {
      directPdf: 'admission',
      id: input.id || '',
    },
    { input: compactInput, settings: compactSettingsForPrint(settings) }
  );
}

export function buildExamRoutinePrintUrl(params: {
  sheet: MasterExamRoutineRecord;
  copyType: 'master' | 'student';
  className?: string;
  settings: SchoolSettings;
  language: AppLang;
}): string {
  const compactSheet = {
    id: params.sheet.id,
    examName: params.sheet.examName,
    session: params.sheet.session,
    startTime: params.sheet.startTime,
    endTime: params.sheet.endTime,
    status: params.sheet.status,
    rows: params.sheet.rows,
  };

  return buildPrintUrl(
    {
      directPdf: 'routine',
      id: params.sheet.id || '',
      copy: params.copyType,
      lang: params.language,
    },
    {
      sheet: compactSheet,
      copyType: params.copyType,
      className: params.className || 'Play',
      language: params.language,
      settings: compactSettingsForPrint(params.settings),
    }
  );
}

export function buildAdmitCardPrintUrl(params: {
  student: StudentRecord;
  examName: string;
  routineRows: AdmitCardRoutineRow[];
  settings: SchoolSettings;
  language: AppLang;
}): string {
  const compactStudent = {
    id: params.student.id,
    fullName: params.student.fullName,
    fullNameBn: params.student.fullNameBn,
    className: params.student.className,
    section: params.student.section,
    rollNumber: params.student.rollNumber,
    guardianName: params.student.guardianName,
  };

  return buildPrintUrl(
    {
      directPdf: 'admit_card',
      id: params.student.id || '',
      exam: params.examName,
      lang: params.language,
    },
    {
      student: compactStudent,
      examName: params.examName,
      routineRows: params.routineRows,
      language: params.language,
      settings: compactSettingsForPrint(params.settings),
    }
  );
}

export function buildFeeReceiptPrintUrl(params: {
  receipt: FeeReceiptRecord;
  settings: SchoolSettings;
  language: AppLang;
  localizedFeeType: string;
  localizedPaymentMethod: string;
}): string {
  const compactReceipt = {
    id: params.receipt.id,
    receiptNo: params.receipt.receiptNo,
    studentId: params.receipt.studentId,
    studentName: params.receipt.studentName,
    className: params.receipt.className,
    rollNumber: params.receipt.rollNumber,
    feeType: params.receipt.feeType,
    month: params.receipt.month,
    session: params.receipt.session,
    amount: params.receipt.amount,
    discountApplied: params.receipt.discountApplied,
    discountNote: params.receipt.discountNote,
    paymentMethod: params.receipt.paymentMethod,
    notes: params.receipt.notes,
    collectedByName: params.receipt.collectedByName,
    createdAt: typeof params.receipt.createdAt === 'string' ? params.receipt.createdAt : '',
  };

  return buildPrintUrl(
    {
      directPdf: 'receipt',
      id: params.receipt.id || params.receipt.receiptNo || '',
      lang: params.language,
    },
    {
      receipt: compactReceipt,
      localizedFeeType: params.localizedFeeType,
      localizedPaymentMethod: params.localizedPaymentMethod,
      language: params.language,
      settings: compactSettingsForPrint(params.settings),
    }
  );
}

export interface ServerPrintHandoffResult {
  token: string;
  snapshotPrintUrl: string;
  directPdfUrl?: string;
}

/**
 * Optionally uploads rendered A4 document pages + PDF bytes to the app's Express backend
 * (`/api/print-handoff`) when running on a server-backed origin so external Chrome can open
 * the exact rendered document (including student photos & signatures) or download the raw `.pdf`
 * over standard HTTPS. Silently returns `null` on static hosts (e.g., GitHub Pages).
 */
export async function uploadServerPrintHandoff(params: {
  title: string;
  filename: string;
  orientation: 'portrait' | 'landscape';
  pageImages: string[];
  pdfBase64?: string;
}): Promise<ServerPrintHandoffResult | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  if (!params.pageImages || params.pageImages.length === 0) return null;

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 6000) : null;
    try {
      const resp = await fetch('/api/print-handoff', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          title: String(params.title || 'Official Document').slice(0, 160),
          filename: sanitizeDownloadFilename(params.filename || 'document.pdf', 'document.pdf'),
          orientation: params.orientation === 'landscape' ? 'landscape' : 'portrait',
          pageImages: params.pageImages.slice(0, 10),
          ...(params.pdfBase64 ? { pdfBase64: params.pdfBase64 } : {}),
        }),
        signal: controller?.signal,
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        ok?: boolean;
        token?: string;
        hasPdf?: boolean;
      };
      if (!data?.ok || !data.token || !/^[a-f0-9]{32}$/.test(data.token)) return null;

      const base = getExternalWebAppBaseUrl();
      const snapshotUrl = new URL(base);
      snapshotUrl.searchParams.set('directPdf', 'snapshot');
      snapshotUrl.searchParams.set('tok', data.token);
      snapshotUrl.searchParams.set('autoprint', '1');

      const directPdfUrl = data.hasPdf
        ? new URL(`/api/print-handoff/${data.token}/pdf`, window.location.origin).toString()
        : undefined;

      return {
        token: data.token,
        snapshotPrintUrl: snapshotUrl.toString(),
        directPdfUrl,
      };
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/**
 * Forces Android WebView to hand off an `https://` URL to the device's external Chrome browser.
 */
export function openExternalPrintUrl(url: string): boolean {
  if (typeof window === 'undefined' || !url) return false;
  if (!/^https?:\/\//i.test(url)) return false;

  try {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (opened) return true;
  } catch {
    // Fallback to anchor tag below
  }

  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.position = 'fixed';
    anchor.style.left = '-9999px';
    anchor.style.top = '-9999px';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
      if (anchor.parentNode) anchor.parentNode.removeChild(anchor);
    }, 1500);
    return true;
  } catch {
    return false;
  }
}

export function parsePrintDocRouteFromSearch(search: string): ParsedPrintDocRoute | null {
  if (!search) return null;
  try {
    const sp = new URLSearchParams(search);
    const bulkFlag = (sp.get('bulkMarksheet') || '').trim().toLowerCase();
    const singleFlag = (sp.get('singleMarksheet') || '').trim().toLowerCase();
    const tabulationFlag = (sp.get('printTabulation') || '').trim().toLowerCase();

    let rawType = (sp.get('directPdf') || sp.get('printDoc') || '')
      .trim()
      .toLowerCase() as PrintDocType;

    if (!rawType) {
      if (tabulationFlag === 'true' || tabulationFlag === '1') {
        rawType = 'tabulation';
      } else if (bulkFlag === 'true' || bulkFlag === '1') {
        rawType = 'bulk_marksheet';
      } else if (singleFlag === 'true' || singleFlag === '1') {
        rawType = 'marksheet';
      }
    }

    if (!rawType || !VALID_PRINT_DOC_TYPES.has(rawType)) return null;

    const copyRaw = (sp.get('copy') || '').trim().toLowerCase();
    const langRaw = (sp.get('lang') || '').trim().toLowerCase();
    const autoRaw = (sp.get('autoprint') || '1').trim().toLowerCase();
    const rawOrderParam = (sp.get('order') || '').trim().toLowerCase();
    const defaultOrder = rawType === 'tabulation' ? 'merit' : 'roll';
    const orderRaw = rawOrderParam || defaultOrder;
    const genericId = (sp.get('id') || '').trim() || undefined;
    const explicitStudentId = (sp.get('studentId') || '').trim() || undefined;
    const rawRids = (sp.get('rids') || '').trim();
    const parsedRids = rawRids
      ? rawRids
          .split(',')
          .map((s) => s.trim())
          .filter((s) => /^[a-zA-Z0-9_-]{1,128}$/.test(s))
          .slice(0, 120)
      : undefined;

    return {
      type: rawType,
      studentId: explicitStudentId || genericId,
      className: (sp.get('class') || sp.get('className') || '').trim() || undefined,
      exam: (sp.get('exam') || '').trim() || undefined,
      year: (sp.get('year') || sp.get('session') || '').trim() || undefined,
      rid: (sp.get('rid') || '').trim() || undefined,
      rids: parsedRids && parsedRids.length > 0 ? parsedRids : undefined,
      order: orderRaw === 'merit' ? 'merit' : 'roll',
      certId: (sp.get('certId') || '').trim() || undefined,
      id: genericId || explicitStudentId,
      tok: (sp.get('tok') || '').trim() || undefined,
      copy: copyRaw === 'student' ? 'student' : copyRaw === 'master' ? 'master' : undefined,
      lang: langRaw === 'bn' ? 'bn' : langRaw === 'en' ? 'en' : undefined,
      autoprint: autoRaw !== '0' && autoRaw !== 'false',
      encodedData: (sp.get('d') || '').trim() || undefined,
    };
  } catch {
    return null;
  }
}
