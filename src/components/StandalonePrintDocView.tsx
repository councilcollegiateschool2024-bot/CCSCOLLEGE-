import React, { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Download, FileText, Loader2, Printer } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { db } from '../lib/firebase';
import {
  decodePrintPayloadFromUrlParam,
  readTabulationPrintCache,
  type ParsedPrintDocRoute,
} from '../lib/printDocRoute';
import { getLocalMarkSystemSync } from '../lib/markSystemStorage';
import {
  renderAdmitCardToPngDataUrl,
  renderFeeReceiptToPngDataUrl,
  renderLandscapeCertificateAssets,
  type AdmitCardRoutineRow,
} from '../lib/documentExport';
import {
  buildAdmissionPdfFilename,
  renderAdmissionFormA4,
  type AdmissionFormPdfInput,
} from '../lib/admissionFormPdf';
import {
  buildMasterRoutinePdfFilename,
  buildStudentsCopyPdfFilename,
  localizeDayName,
  renderStudentSingleClassRoutineA4Assets,
  renderUnifiedExamRoutineA4Assets,
} from '../lib/examRoutineUtils';
import { PrintableMarksheetSheet } from './PrintableMarksheetSheet';
import {
  PrintableTabulationSheet,
  compareTabulationRollAsc,
  packTabulationRowsIntoPages,
  sortTabulationRowsDescending,
  type TabulationRowData,
} from './PrintableTabulationSheet';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  downloadPDF,
  sanitizeDownloadFilename,
  waitForDomPaint,
} from '../lib/universalDownload';
import { generateBulkMarksheetsSequentialPdf } from '../lib/bulkMarksheetPdf';
import {
  calculateOverallResult,
  compareRollAsc,
  compareStudentsByMerit,
  getTabulationSubjectColumnsForClass,
  isMeritEligiblePassed,
  mergeSubjectMarksList,
  normalizeSubjectKey,
  resolveSchoolLogoUrl,
} from '../lib/utils';
import type { AppLang } from '../lib/i18n';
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

const DEFAULT_PRINT_SETTINGS: SchoolSettings = {
  schoolName: 'Council Collegiate School and College',
  schoolNameBn: 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
  establishedYear: '2024',
  address: 'Council Bazar, Ranishankail, Thakurgaon',
  eiin: '',
  schoolCode: '491957',
  emisCode: '0070240143',
  academicSession: String(new Date().getFullYear()),
  defaultMonthlyFee: 1500,
  defaultExamFee: 600,
  schoolLat: 25.8856,
  schoolLng: 88.2672,
  geofenceRadiusMeters: 100,
  attendanceStartTime: '08:00',
  standardOutTime: '14:00',
  lateThresholdTime: '08:30',
  attendanceCutoffTime: '10:30',
  attendanceCutoffEnabled: true,
  overtimeEnabled: false,
  language: 'en',
  headteacherName: 'Md. Sohel Rana',
  headteacherNameBn: 'মোঃ সোহেল রানা',
  headteacherSignature: '',
  schoolLogoUrl: '',
  smsProvider: 'SMSGat',
  smsSenderId: 'CCS&C',
  smsApiUrl: '',
  smsAutoAttendance: false,
  smsAutoFees: false,
  smsAutoNotice: false,
  schoolId: 'ccs_main',
};

function mergeSettings(raw?: Partial<SchoolSettings> | null): SchoolSettings {
  return {
    ...DEFAULT_PRINT_SETTINGS,
    ...(raw && typeof raw === 'object' ? raw : {}),
  };
}

function isSafeRenderedImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(value.trim())
  );
}

interface ResolvedPrintDocState {
  title: string;
  filename: string;
  orientation: 'portrait' | 'landscape';
  pageImages: string[];
  marksheetRecords?: MarksheetVerificationRecord[];
  isBulkMarksheet?: boolean;
  tabulationData?: {
    className: string;
    examName: string;
    session: string;
    rows: TabulationRowData[];
    subjectColumns: TabulationSubjectColumn[];
    schoolCode: string;
    emisCode: string;
    schoolName: string;
    address: string;
    establishedYear: string;
    schoolLogoUrl: string;
    classTeacherName: string;
    classTeacherSignature: string;
    headteacherSignature: string;
    sortMode: 'roll' | 'merit';
  };
  directServerPdfUrl?: string;
}

function hydrateMarksheetFromSnapshotDoc(
  snapId: string,
  d: Record<string, unknown>,
  fallback?: MarksheetVerificationRecord | null
): MarksheetVerificationRecord {
  return {
    ...(fallback || {}),
    id: snapId,
    schoolId: String(d.schoolId || fallback?.schoolId || 'ccs_main'),
    examName: String(d.examName || fallback?.examName || ''),
    session: String(d.session || fallback?.session || '2026'),
    className: String(d.className || fallback?.className || ''),
    studentId: String(d.studentId || fallback?.studentId || ''),
    studentName: String(d.studentName || fallback?.studentName || ''),
    studentNameBn: String(d.studentNameBn || fallback?.studentNameBn || ''),
    fatherName: String(d.fatherName || fallback?.fatherName || ''),
    fatherNameBn: String(d.fatherNameBn || fallback?.fatherNameBn || ''),
    motherName: String(d.motherName || fallback?.motherName || ''),
    motherNameBn: String(d.motherNameBn || fallback?.motherNameBn || ''),
    rollNumber: String(d.rollNumber || fallback?.rollNumber || ''),
    section: String(d.section || fallback?.section || 'A'),
    studentAvatarUrl: String(d.studentAvatarUrl || fallback?.studentAvatarUrl || ''),
    subjects: Array.isArray(d.subjects)
      ? d.subjects
      : Array.isArray(fallback?.subjects)
        ? fallback.subjects
        : [],
    totalMarks: Number(d.totalMarks ?? fallback?.totalMarks ?? 0),
    obtainedTotal: Number(d.obtainedTotal ?? fallback?.obtainedTotal ?? 0),
    gpa: Number(d.gpa ?? fallback?.gpa ?? 0),
    letterGrade: String(d.letterGrade || fallback?.letterGrade || 'F'),
    meritRank: typeof d.meritRank === 'number' ? d.meritRank : fallback?.meritRank,
    classTotalStudents:
      typeof d.classTotalStudents === 'number'
        ? d.classTotalStudents
        : fallback?.classTotalStudents,
    schoolName: String(
      d.schoolName || fallback?.schoolName || 'Council Collegiate School and College'
    ),
    schoolNameBn: String(
      d.schoolNameBn || fallback?.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'
    ),
    eiin: '',
    schoolCode: String(d.schoolCode || fallback?.schoolCode || '491957'),
    emisCode: String(d.emisCode || fallback?.emisCode || '0070240143'),
    establishedYear: String(d.establishedYear || fallback?.establishedYear || '2024'),
    address: String(
      d.address || fallback?.address || 'Council Bazar, Ranishankail, Thakurgaon'
    ),
    schoolLogoUrl: String(d.schoolLogoUrl || fallback?.schoolLogoUrl || ''),
    classTeacherName: String(d.classTeacherName || fallback?.classTeacherName || ''),
    classTeacherSignature: String(
      d.classTeacherSignature || fallback?.classTeacherSignature || ''
    ),
    headteacherName: 'Md. Sohel Rana',
    headteacherNameBn: String(d.headteacherNameBn || fallback?.headteacherNameBn || 'মোঃ সোহেল রানা'),
    headteacherSignature: String(
      d.headteacherSignature || fallback?.headteacherSignature || ''
    ),
  };
}

function sortMarksheetRecords(
  records: MarksheetVerificationRecord[],
  order: 'roll' | 'merit'
): MarksheetVerificationRecord[] {
  const meritSorted = [...records].sort(compareStudentsByMerit);
  const freshRankByKey = new Map<string, number>();
  let nextRank = 1;
  for (const rec of meritSorted) {
    if (isMeritEligiblePassed(rec)) {
      const key = rec.id || `${rec.studentId}_${rec.rollNumber}`;
      freshRankByKey.set(key, nextRank++);
    }
  }

  const withFreshRanks = meritSorted.map((rec) => {
    const key = rec.id || `${rec.studentId}_${rec.rollNumber}`;
    return {
      ...rec,
      meritRank: freshRankByKey.get(key),
      classTotalStudents: meritSorted.length,
    };
  });

  if (order === 'merit') {
    return withFreshRanks;
  }
  return [...withFreshRanks].sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber));
}

interface StandalonePrintDocViewProps {
  route: ParsedPrintDocRoute;
}

export const StandalonePrintDocView: React.FC<StandalonePrintDocViewProps> = ({ route }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [docState, setDocState] = useState<ResolvedPrintDocState | null>(null);
  const [bulkOrder, setBulkOrder] = useState<'roll' | 'merit'>(route.order || 'merit');
  const [activeMarksheetIdx, setActiveMarksheetIdx] = useState(0);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const downloadingPdfRef = useRef(false);
  const [downloadStatus, setDownloadStatus] = useState<'idle' | 'generating' | 'saved' | 'error'>('idle');
  const [progressLabel, setProgressLabel] = useState('');
  const [qrReadyCount, setQrReadyCount] = useState(0);
  const autoDownloadTriggeredRef = useRef(false);
  const stageRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;

    const resolveDocument = async () => {
      setLoading(true);
      setError('');
      const logoUrl = resolveSchoolLogoUrl('') || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;

      try {
        // 1. Server-hosted high-res snapshot handoff (?printDoc=snapshot&tok=...)
        if (route.type === 'snapshot') {
          if (!route.tok || !/^[a-f0-9]{32}$/.test(route.tok)) {
            throw new Error('Invalid or missing document print link.');
          }
          const resp = await fetch(`/api/print-handoff/${encodeURIComponent(route.tok)}`, {
            cache: 'no-store',
          });
          if (!resp.ok) {
            throw new Error('This temporary print link has expired. Please reopen the document from the app.');
          }
          const payload = (await resp.json()) as {
            ok?: boolean;
            handoff?: {
              title?: string;
              filename?: string;
              orientation?: 'portrait' | 'landscape';
              pageImages?: unknown[];
              hasPdf?: boolean;
            };
          };
          const h = payload?.handoff;
          const safePages = Array.isArray(h?.pageImages)
            ? h.pageImages.filter(isSafeRenderedImageDataUrl)
            : [];
          if (!h || safePages.length === 0) {
            throw new Error('No printable document pages were found for this link.');
          }
          if (!active) return;
          setDocState({
            title: String(h.title || 'Official Document'),
            filename: sanitizeDownloadFilename(String(h.filename || 'document.pdf'), 'document.pdf'),
            orientation: h.orientation === 'landscape' ? 'landscape' : 'portrait',
            pageImages: safePages,
            directServerPdfUrl: h.hasPdf
              ? `/api/print-handoff/${encodeURIComponent(route.tok)}/pdf`
              : undefined,
          });
          return;
        }

        const decoded = decodePrintPayloadFromUrlParam<Record<string, unknown>>(route.encodedData);

        // 2A. Bulk All-Class MarkSheets (?bulkMarksheet=true&class=...&exam=...&year=...&order=roll|merit&rids=...)
        if (route.type === 'bulk_marksheet') {
          const targetClass = route.className || String(decoded?.className || '').trim();
          const targetExam = route.exam || String(decoded?.examName || '').trim();
          const targetYear = route.year || String(decoded?.year || '').trim();
          const initialOrder: 'roll' | 'merit' =
            route.order === 'roll' || decoded?.order === 'roll' ? 'roll' : 'merit';

          const byKey = new Map<string, MarksheetVerificationRecord>();

          // First seed from compact URL payload if present
          if (decoded && Array.isArray(decoded.records)) {
            for (const item of decoded.records) {
              if (!item || typeof item !== 'object') continue;
              const rec = hydrateMarksheetFromSnapshotDoc(
                String((item as Record<string, unknown>).id || ''),
                item as Record<string, unknown>
              );
              const key = rec.id || rec.studentId || `${rec.rollNumber}_${rec.studentName}`;
              if (key) byKey.set(key, rec);
            }
          }

          // Second try server API (/api/marksheets/bulk) for full records with photos & signatures
          if (targetClass) {
            try {
              const sp = new URLSearchParams({
                class: targetClass,
                ...(targetExam ? { exam: targetExam } : {}),
                ...(targetYear ? { year: targetYear } : {}),
                order: initialOrder,
              });
              const resp = await fetch(`/api/marksheets/bulk?${sp.toString()}`, {
                cache: 'no-store',
              });
              if (resp.ok) {
                const json = (await resp.json()) as {
                  marksheets?: MarksheetVerificationRecord[];
                };
                if (Array.isArray(json?.marksheets)) {
                  for (const m of json.marksheets) {
                    const key = m.id || m.studentId || `${m.rollNumber}_${m.studentName}`;
                    if (key) {
                      const prev = byKey.get(key);
                      byKey.set(key, prev ? { ...prev, ...m } : m);
                    }
                  }
                }
              }
            } catch {
              // Static host (GitHub Pages) or offline — proceed with Firestore snapshots
            }
          }

          // Third hydrate every rid from public Firestore marksheetSnapshots/{rid} in clean batches (works on GitHub Pages with no login!)
          const ridsToFetch = Array.from(
            new Set([
              ...(route.rids || []),
              ...Array.from(byKey.values())
                .map((r) => r.id)
                .filter((id) => Boolean(id && /^[a-zA-Z0-9_-]{1,128}$/.test(id))),
            ])
          ).slice(0, 500);

          if (ridsToFetch.length > 0) {
            const BATCH_SIZE = 20;
            for (let start = 0; start < ridsToFetch.length; start += BATCH_SIZE) {
              const batch = ridsToFetch.slice(start, start + BATCH_SIZE);
              const snapResults = await Promise.all(
                batch.map(async (rid) => {
                  try {
                    const snap = await getDoc(doc(db, 'marksheetSnapshots', rid));
                    return snap.exists()
                      ? { id: snap.id, data: snap.data() as Record<string, unknown> }
                      : null;
                  } catch {
                    return null;
                  }
                })
              );
              for (const item of snapResults) {
                if (!item) continue;
                const prev = byKey.get(item.id);
                const hydrated = hydrateMarksheetFromSnapshotDoc(item.id, item.data, prev);
                byKey.set(item.id, hydrated);
              }
            }
          }

          const allRecords = sortMarksheetRecords(Array.from(byKey.values()), initialOrder);
          if (allRecords.length === 0) {
            throw new Error(
              'No class MarkSheets were found for this link. Please open "Download All Class Marksheets (PDF)" from the MarkSheets page.'
            );
          }

          const resolvedClass = targetClass || allRecords[0].className || 'Class';
          const resolvedExam = targetExam || allRecords[0].examName || 'Examination';
          const safeSlug = sanitizeDownloadFilename(
            `All_Marksheets_Class_${resolvedClass}_${resolvedExam}`,
            'All_Class_Marksheets'
          );

          if (!active) return;
          setBulkOrder(initialOrder);
          setQrReadyCount(0);
          setDocState({
            title: `Class ${resolvedClass} MarkSheets — ${resolvedExam} (${allRecords.length} Students)`,
            filename: `${safeSlug}.pdf`,
            orientation: 'portrait',
            pageImages: [],
            marksheetRecords: allRecords,
            isBulkMarksheet: true,
          });
          return;
        }

        // 2AA. Standalone A4 Landscape Tabulation Sheet (?printTabulation=true&class=...&exam=...&year=...&rids=...&d=...)
        if (route.type === 'tabulation') {
          const targetClass = route.className || String(decoded?.className || '').trim();
          const targetExam = route.exam || String(decoded?.examName || '').trim();
          const targetYear =
            route.year || String(decoded?.year || new Date().getFullYear()).trim();
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );

          const byStudentKey = new Map<string, TabulationRowData>();
          const ridsSeen = new Set<string>(route.rids || []);
          let resolvedClassTeacherName = String(decoded?.classTeacherName || '').trim();
          let resolvedClassTeacherSignature = '';
          let resolvedHeadteacherSignature = '';
          let resolvedSchoolLogo = logoUrl;
          let resolvedSubjectColumns: TabulationSubjectColumn[] = [];

          const normalizeColumnList = (rawCols: unknown): TabulationSubjectColumn[] => {
            if (!Array.isArray(rawCols)) return [];
            const out: TabulationSubjectColumn[] = [];
            const seen = new Set<string>();
            for (const c of rawCols) {
              if (!c || typeof c !== 'object') continue;
              const obj = c as Record<string, unknown>;
              const name = String(obj.name || '').trim();
              const code = String(obj.code || '').trim();
              const key = String(obj.key || normalizeSubjectKey(name, code)).trim();
              if (!name || !key || seen.has(key)) continue;
              seen.add(key);
              out.push({
                key,
                code,
                name,
                fullMarks: Math.max(1, Number(obj.fullMarks) || 100),
                ...(obj.passMarks !== undefined ? { passMarks: Number(obj.passMarks) } : {}),
                ...(obj.writtenFull !== undefined ? { writtenFull: Number(obj.writtenFull) } : {}),
                ...(obj.oralFull !== undefined ? { oralFull: Number(obj.oralFull) } : {}),
                ...(obj.practicalFull !== undefined ? { practicalFull: Number(obj.practicalFull) } : {}),
                ...(obj.isReligion ? { isReligion: true } : {}),
              });
            }
            return out;
          };

          const mergeRowIntoBucket = (incoming: TabulationRowData) => {
            const stuKey = incoming.studentId
              ? `sid:${incoming.studentId}`
              : `roll:${String(incoming.rollNumber || '').trim()}:${String(incoming.studentName || '').trim().toLowerCase()}`;
            if (!stuKey) return;
            if (incoming.id && /^[a-zA-Z0-9_-]{1,128}$/.test(incoming.id)) {
              ridsSeen.add(incoming.id);
            }
            const prev = byStudentKey.get(stuKey);
            if (!prev) {
              byStudentKey.set(stuKey, incoming);
              return;
            }
            const mergedSubjects: SubjectMark[] = mergeSubjectMarksList([
              prev.subjects || [],
              incoming.subjects || [],
            ]);
            const summary =
              mergedSubjects.length > 0 ? calculateOverallResult(mergedSubjects) : null;
            byStudentKey.set(stuKey, {
              ...prev,
              ...incoming,
              id: incoming.id || prev.id,
              studentName: incoming.studentName || prev.studentName,
              rollNumber: incoming.rollNumber || prev.rollNumber,
              subjects: mergedSubjects.length > 0 ? mergedSubjects : prev.subjects || incoming.subjects,
              totalMarks: summary ? summary.totalMarks : incoming.totalMarks || prev.totalMarks,
              obtainedTotal: summary
                ? summary.obtainedTotal
                : incoming.obtainedTotal || prev.obtainedTotal,
              gpa: summary ? summary.gpa : incoming.gpa ?? prev.gpa,
              letterGrade: summary ? summary.letterGrade : incoming.letterGrade || prev.letterGrade,
            });
          };

          // 1) Hydrate from same-origin local tabulation cache when available (supports 70+ students offline)
          const cachedTab = readTabulationPrintCache(targetClass, targetExam, targetYear);
          if (cachedTab) {
            if (Array.isArray(cachedTab.subjectColumns) && cachedTab.subjectColumns.length > 0) {
              resolvedSubjectColumns = normalizeColumnList(cachedTab.subjectColumns);
            }
            if (!resolvedClassTeacherName && cachedTab.classTeacherName) {
              resolvedClassTeacherName = cachedTab.classTeacherName;
            }
            for (const row of cachedTab.rows) {
              mergeRowIntoBucket(row);
            }
          }

          // 2) Hydrate from URL payload (`?d=...`)
          const decodedSubjectCols = normalizeColumnList(decoded?.subjectColumns);
          if (decodedSubjectCols.length > 0) {
            resolvedSubjectColumns = decodedSubjectCols;
          }

          const decodedRows = Array.isArray(decoded?.rows)
            ? decoded.rows
            : Array.isArray(decoded?.records)
              ? decoded.records
              : [];
          for (const item of decodedRows) {
            if (!item || typeof item !== 'object') continue;
            const rawItem = item as Record<string, unknown>;
            const rec = hydrateMarksheetFromSnapshotDoc(
              String(rawItem.id || ''),
              rawItem
            );
            const rowWithCounts: TabulationRowData = {
              ...rec,
              ...(typeof rawItem.failedSubjectCount === 'number' &&
              Number.isFinite(rawItem.failedSubjectCount)
                ? { failedSubjectCount: rawItem.failedSubjectCount }
                : {}),
              ...(typeof rawItem.passedSubjectCount === 'number' &&
              Number.isFinite(rawItem.passedSubjectCount)
                ? { passedSubjectCount: rawItem.passedSubjectCount }
                : {}),
            };
            mergeRowIntoBucket(rowWithCounts);
          }

          // 3) Enrich or load from server API (/api/marksheets/bulk) when available
          if (targetClass) {
            try {
              const sp = new URLSearchParams({
                class: targetClass,
                ...(targetExam ? { exam: targetExam } : {}),
                ...(targetYear ? { year: targetYear } : {}),
                order: 'merit',
              });
              const resp = await fetch(`/api/marksheets/bulk?${sp.toString()}`, {
                cache: 'no-store',
              });
              if (resp.ok) {
                const json = (await resp.json()) as {
                  classSubjects?: Array<{
                    code?: string;
                    name?: string;
                    fullMarks?: number;
                    passMarks?: number;
                    isReligion?: boolean;
                  }>;
                  marksheets?: MarksheetVerificationRecord[];
                };
                const serverCols = normalizeColumnList(json?.classSubjects);
                if (serverCols.length > 0) {
                  resolvedSubjectColumns = serverCols;
                }
                if (Array.isArray(json?.marksheets)) {
                  for (const m of json.marksheets) {
                    mergeRowIntoBucket(m);
                    if (!resolvedClassTeacherName && m.classTeacherName) {
                      resolvedClassTeacherName = m.classTeacherName;
                    }
                    if (!resolvedClassTeacherSignature && m.classTeacherSignature) {
                      resolvedClassTeacherSignature = m.classTeacherSignature;
                    }
                    if (!resolvedHeadteacherSignature && m.headteacherSignature) {
                      resolvedHeadteacherSignature = m.headteacherSignature;
                    }
                    if (m.schoolLogoUrl) {
                      resolvedSchoolLogo = m.schoolLogoUrl;
                    }
                  }
                }
              }
            } catch {
              // Static host (GitHub Pages) or offline — proceed with URL payload, cache & Firestore snapshots
            }
          }

          // 4) Enrich from public Firestore marksheetSnapshots/{rid} (works on GitHub Pages with zero login)
          const ridsToFetch = Array.from(ridsSeen)
            .filter((id) => Boolean(id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)))
            .slice(0, 120);

          if (ridsToFetch.length > 0) {
            const snapResults = await Promise.all(
              ridsToFetch.map(async (rid) => {
                try {
                  const snap = await getDoc(doc(db, 'marksheetSnapshots', rid));
                  return snap.exists()
                    ? { id: snap.id, data: snap.data() as Record<string, unknown> }
                    : null;
                } catch {
                  return null;
                }
              })
            );
            for (const item of snapResults) {
              if (!item) continue;
              const hydrated = hydrateMarksheetFromSnapshotDoc(item.id, item.data);
              mergeRowIntoBucket(hydrated);
              if (!resolvedClassTeacherName && hydrated.classTeacherName) {
                resolvedClassTeacherName = hydrated.classTeacherName;
              }
              if (!resolvedClassTeacherSignature && hydrated.classTeacherSignature) {
                resolvedClassTeacherSignature = hydrated.classTeacherSignature;
              }
              if (!resolvedHeadteacherSignature && hydrated.headteacherSignature) {
                resolvedHeadteacherSignature = hydrated.headteacherSignature;
              }
              if (hydrated.schoolLogoUrl) {
                resolvedSchoolLogo = hydrated.schoolLogoUrl;
              }
            }
          }

          const sortedRows = sortTabulationRowsDescending(
            Array.from(byStudentKey.values()),
            getLocalMarkSystemSync()?.gradeScale
          );
          if (sortedRows.length === 0) {
            throw new Error(
              'No tabulation records were found for this link. Please open "Download Tabulation Sheet (PDF)" from the Tabulation tab.'
            );
          }

          const resolvedClass = targetClass || sortedRows[0].className || 'Class';
          const resolvedExam = targetExam || sortedRows[0].examName || 'Examination';
          const resolvedSession = targetYear || sortedRows[0].session || settings.academicSession;
          const decodedOrder =
            decoded?.order === 'roll'
              ? 'roll'
              : decoded?.order === 'merit'
                ? 'merit'
                : undefined;
          const resolvedSortMode: 'roll' | 'merit' =
            route.order === 'roll'
              ? 'roll'
              : decodedOrder === 'roll'
                ? 'roll'
                : route.order === 'merit' || decodedOrder === 'merit'
                  ? 'merit'
                  : cachedTab?.order === 'roll'
                    ? 'roll'
                    : 'merit';
          const finalSubjectColumns =
            resolvedSubjectColumns.length > 0
              ? resolvedSubjectColumns
              : getTabulationSubjectColumnsForClass(resolvedClass, settings.markSystem, sortedRows);

          const tabModePrefix =
            resolvedSortMode === 'roll' ? 'Tabulation-1_Roll_Order' : 'Tabulation-2_Merit_Order';
          const tabModeTitle =
            resolvedSortMode === 'roll'
              ? 'Tabulation Sheet - 1 (Roll Order)'
              : 'Tabulation Sheet - 2 (Merit Order)';
          const safeSlug = sanitizeDownloadFilename(
            `${tabModePrefix}_Class_${resolvedClass}_${resolvedExam}_${resolvedSession}`,
            tabModePrefix
          );

          if (!active) return;
          setDocState({
            title: `${tabModeTitle} — Class ${resolvedClass} (${resolvedExam})`,
            filename: `${safeSlug}.pdf`,
            orientation: 'landscape',
            pageImages: [],
            tabulationData: {
              className: resolvedClass,
              examName: resolvedExam,
              session: resolvedSession,
              rows: sortedRows,
              subjectColumns: finalSubjectColumns,
              schoolCode: settings.schoolCode || '491957',
              emisCode: settings.emisCode || '0070240143',
              schoolName: settings.schoolName || 'Council Collegiate School and College',
              address: settings.address || 'Council Bazar, Ranishankail, Thakurgaon',
              establishedYear: settings.establishedYear || '2024',
              schoolLogoUrl: resolvedSchoolLogo,
              classTeacherName: resolvedClassTeacherName,
              classTeacherSignature: resolvedClassTeacherSignature,
              headteacherSignature: resolvedHeadteacherSignature,
              sortMode: resolvedSortMode,
            },
          });
          return;
        }

        // 2B. Single Student MarkSheet (?singleMarksheet=true&studentId=...&exam=...&year=...&rid=...&d=...)
        if (route.type === 'marksheet') {
          let record: MarksheetVerificationRecord | null =
            decoded && decoded.record && typeof decoded.record === 'object'
              ? hydrateMarksheetFromSnapshotDoc(
                  String((decoded.record as Record<string, unknown>).id || route.rid || ''),
                  decoded.record as Record<string, unknown>
                )
              : null;

          const hasStudent = Boolean(route.studentId && /^[a-zA-Z0-9_-]{1,128}$/.test(route.studentId));
          const hasRid = Boolean(route.rid && /^[a-zA-Z0-9_-]{1,128}$/.test(route.rid));

          if (hasStudent || hasRid) {
            try {
              const apiUrl = hasStudent
                ? `/api/marksheets/verify?${new URLSearchParams({
                    verify_marksheet: route.studentId || '',
                    ...(route.exam ? { exam: route.exam } : {}),
                    ...(route.year ? { year: route.year } : {}),
                    ...(hasRid && route.rid ? { rid: route.rid } : {}),
                  }).toString()}`
                : `/api/marksheets/verify/${encodeURIComponent(route.rid || '')}`;
              const resp = await fetch(apiUrl, { cache: 'no-store' });
              if (resp.ok) {
                const json = (await resp.json()) as { marksheet?: MarksheetVerificationRecord };
                if (json?.marksheet) {
                  record = record ? { ...record, ...json.marksheet } : json.marksheet;
                }
              }
            } catch {
              // Static host (GitHub Pages) or offline — continue to Firestore fallback
            }
          }

          const snapshotLookupId =
            hasRid && route.rid
              ? route.rid
              : hasStudent && route.id && /^[a-zA-Z0-9_-]{1,128}$/.test(route.id)
                ? route.id
                : '';

          if (snapshotLookupId && (!record || !record.studentAvatarUrl)) {
            try {
              const snap = await getDoc(doc(db, 'marksheetSnapshots', snapshotLookupId));
              if (snap.exists()) {
                record = hydrateMarksheetFromSnapshotDoc(
                  snap.id,
                  snap.data() as Record<string, unknown>,
                  record
                );
              }
            } catch {
              // Ignore Firestore offline/permission errors; encoded URL payload is still valid
            }
          }

          if (!record) {
            throw new Error('MarkSheet data was not found for this print link.');
          }

          const safeRoll = sanitizeDownloadFilename(record.rollNumber || 'Roll', 'Roll');
          const safeStudent = sanitizeDownloadFilename(record.studentName || 'Student', 'Student');
          if (!active) return;
          setQrReadyCount(0);
          setDocState({
            title: `MarkSheet — ${record.studentName || 'Student'}`,
            filename: `Marksheet_${safeRoll}_${safeStudent}.pdf`,
            orientation: 'portrait',
            pageImages: [],
            marksheetRecords: [record],
            isBulkMarksheet: false,
          });
          return;
        }

        // 3. Certificate (?directPdf=certificate&id=...&certId=...&d=...)
        if (route.type === 'certificate') {
          let cert: CertificateRecord | null =
            decoded && decoded.cert && typeof decoded.cert === 'object'
              ? (decoded.cert as CertificateRecord)
              : null;
          const certDocId = route.certId || route.id;
          if (!cert && certDocId && /^[a-zA-Z0-9_-]{1,128}$/.test(certDocId)) {
            try {
              const snap = await getDoc(doc(db, 'certificates', certDocId));
              if (snap.exists()) {
                cert = { id: snap.id, ...(snap.data() as Omit<CertificateRecord, 'id'>) };
              }
            } catch {
              // Ignore if not authenticated in external browser; ?d= payload handles unauthenticated prints
            }
          }
          if (!cert || !cert.studentName) {
            throw new Error('Certificate details were missing from this print link.');
          }
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );
          const rendered = await renderLandscapeCertificateAssets({
            cert,
            settings,
            schoolLogoUrl: logoUrl,
          });
          if (!isSafeRenderedImageDataUrl(rendered.pngDataUrl)) {
            throw new Error('Failed to render Certificate document.');
          }
          const safeSlug = sanitizeDownloadFilename(
            `${cert.certificateNo || 'Certificate'}_${cert.studentName}`,
            'Certificate'
          );
          if (!active) return;
          setDocState({
            title: `Certificate — ${cert.studentName}`,
            filename: `${safeSlug}.pdf`,
            orientation: 'landscape',
            pageImages: [rendered.pngDataUrl],
          });
          return;
        }

        // 4. Admission Form (?directPdf=admission&id=...&d=...)
        if (route.type === 'admission') {
          let input: AdmissionFormPdfInput | null =
            decoded && decoded.input && typeof decoded.input === 'object'
              ? (decoded.input as AdmissionFormPdfInput)
              : null;
          if (!input && route.id && /^[a-zA-Z0-9_-]{1,128}$/.test(route.id)) {
            try {
              const snap = await getDoc(doc(db, 'admissions', route.id));
              if (snap.exists()) {
                input = { id: snap.id, ...(snap.data() as Omit<AdmissionFormPdfInput, 'id'>) };
              }
            } catch {
              // Ignore if not authenticated in external browser; ?d= payload handles unauthenticated prints
            }
          }
          if (!input || !input.applicantName) {
            throw new Error('Admission Form details were missing from this print link.');
          }
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );
          const rendered = await renderAdmissionFormA4(input, settings);
          if (!isSafeRenderedImageDataUrl(rendered.pngDataUrl)) {
            throw new Error('Failed to render Admission Form.');
          }
          if (!active) return;
          setDocState({
            title: `Admission Form — ${input.applicantName}`,
            filename: buildAdmissionPdfFilename(input.applicantName),
            orientation: 'portrait',
            pageImages: [rendered.pngDataUrl],
          });
          return;
        }

        // 5. Exam Routine (?printDoc=routine&id=...&copy=master|student&d=...)
        if (route.type === 'routine') {
          const sheet =
            decoded && decoded.sheet && typeof decoded.sheet === 'object'
              ? (decoded.sheet as MasterExamRoutineRecord)
              : null;
          if (!sheet || !sheet.examName) {
            throw new Error('Exam Routine details were missing from this print link.');
          }
          const copyType =
            decoded?.copyType === 'student' || route.copy === 'student' ? 'student' : 'master';
          const className = String(decoded?.className || 'Play').trim() || 'Play';
          const lang: AppLang = decoded?.language === 'bn' || route.lang === 'bn' ? 'bn' : 'en';
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );

          const assets =
            copyType === 'student'
              ? await renderStudentSingleClassRoutineA4Assets({
                  sheet,
                  className,
                  settings,
                  schoolLogoUrl: logoUrl,
                  language: lang,
                })
              : await renderUnifiedExamRoutineA4Assets({
                  sheet,
                  settings,
                  schoolLogoUrl: logoUrl,
                  language: lang,
                  copyType: 'teachers',
                });

          if (!assets || !isSafeRenderedImageDataUrl(assets.pngDataUrl)) {
            throw new Error('Failed to render Exam Routine.');
          }
          if (!active) return;
          setDocState({
            title:
              copyType === 'student'
                ? `Exam Routine (${className}) — ${sheet.examName}`
                : `Master Exam Routine — ${sheet.examName}`,
            filename:
              copyType === 'student'
                ? buildStudentsCopyPdfFilename(className, sheet.examName)
                : buildMasterRoutinePdfFilename(sheet.examName),
            orientation: copyType === 'student' ? 'portrait' : 'landscape',
            pageImages: [assets.pngDataUrl],
          });
          return;
        }

        // 6. Admit Card (?printDoc=admit_card&studentId=...&d=...)
        if (route.type === 'admit_card') {
          const student =
            decoded && decoded.student && typeof decoded.student === 'object'
              ? (decoded.student as StudentRecord)
              : null;
          if (!student || !student.fullName) {
            throw new Error('Admit Card details were missing from this print link.');
          }
          const examName = String(decoded?.examName || route.exam || 'Examination');
          const routineRows = Array.isArray(decoded?.routineRows)
            ? (decoded.routineRows as AdmitCardRoutineRow[])
            : [];
          const lang: AppLang = decoded?.language === 'bn' || route.lang === 'bn' ? 'bn' : 'en';
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );
          const pngDataUrl = await renderAdmitCardToPngDataUrl({
            student,
            examName,
            routineRows,
            settings,
            schoolLogoUrl: logoUrl,
            language: lang,
            localizeDayNameFn: localizeDayName,
          });
          if (!isSafeRenderedImageDataUrl(pngDataUrl)) {
            throw new Error('Failed to render Admit Card.');
          }
          const safeSlug = sanitizeDownloadFilename(
            `Admit_Card_${student.rollNumber || 'Roll'}_${student.fullName}`,
            'Admit_Card'
          );
          if (!active) return;
          setDocState({
            title: `Admit Card — ${student.fullName}`,
            filename: `${safeSlug}.pdf`,
            orientation: 'portrait',
            pageImages: [pngDataUrl],
          });
          return;
        }

        // 7. Fee Receipt (?printDoc=receipt&id=...&d=...)
        if (route.type === 'receipt') {
          const receipt =
            decoded && decoded.receipt && typeof decoded.receipt === 'object'
              ? (decoded.receipt as FeeReceiptRecord)
              : null;
          if (!receipt || !receipt.studentName) {
            throw new Error('Fee Receipt details were missing from this print link.');
          }
          const lang: AppLang = decoded?.language === 'bn' || route.lang === 'bn' ? 'bn' : 'en';
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );
          const pngDataUrl = await renderFeeReceiptToPngDataUrl({
            receipt,
            settings,
            schoolLogoUrl: logoUrl,
            language: lang,
            localizedFeeType: String(decoded?.localizedFeeType || receipt.feeType || 'Tuition Fee'),
            localizedPaymentMethod: String(
              decoded?.localizedPaymentMethod || receipt.paymentMethod || 'Cash'
            ),
          });
          if (!isSafeRenderedImageDataUrl(pngDataUrl)) {
            throw new Error('Failed to render Fee Receipt.');
          }
          const safeSlug = sanitizeDownloadFilename(
            `Fee_Receipt_${receipt.receiptNo || receipt.studentName}`,
            'Fee_Receipt'
          );
          if (!active) return;
          setDocState({
            title: `Fee Receipt — ${receipt.receiptNo || receipt.studentName}`,
            filename: `${safeSlug}.pdf`,
            orientation: 'portrait',
            pageImages: [pngDataUrl],
          });
          return;
        }

        throw new Error('Unsupported document type.');
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to prepare this document for printing.'
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void resolveDocument();
    return () => {
      active = false;
    };
  }, [route]);

  const orderedMarksheets =
    docState?.marksheetRecords && docState.marksheetRecords.length > 0
      ? sortMarksheetRecords(docState.marksheetRecords, bulkOrder)
      : [];

  const clampedMarksheetIdx =
    orderedMarksheets.length > 0
      ? Math.min(Math.max(0, activeMarksheetIdx), orderedMarksheets.length - 1)
      : 0;

  const tabulationPageCount = docState?.tabulationData
    ? (() => {
        const meritSorted = sortTabulationRowsDescending(
          docState.tabulationData.rows,
          getLocalMarkSystemSync()?.gradeScale
        );
        const orderedRows =
          docState.tabulationData.sortMode === 'roll'
            ? [...meritSorted].sort(compareTabulationRollAsc)
            : meritSorted;
        return Math.max(
          1,
          packTabulationRowsIntoPages(orderedRows, {
            subjectColumns: docState.tabulationData.subjectColumns,
            sortMode: docState.tabulationData.sortMode,
            nameColWidthPx: 155,
          }).length
        );
      })()
    : 0;

  const totalRenderedPages =
    orderedMarksheets.length > 0
      ? orderedMarksheets.length
      : tabulationPageCount > 0
        ? tabulationPageCount
        : docState?.pageImages.length || 0;

  const handleManualPrint = () => {
    try {
      window.print();
    } catch {
      // Ignored if host blocks print
    }
  };

  const handleDirectChromePdfDownload = useCallback(async () => {
    if (!docState || loading || downloadingPdfRef.current) return;
    if (docState.directServerPdfUrl) {
      const a = document.createElement('a');
      a.href = docState.directServerPdfUrl;
      a.download = docState.filename;
      document.body.appendChild(a);
      a.click();
      window.setTimeout(() => {
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 1500);
      setDownloadStatus('saved');
      return;
    }

    downloadingPdfRef.current = true;
    setDownloadingPdf(true);
    setDownloadStatus('generating');
    setProgressLabel('Preparing PDF...');

    try {
      // Ensure DOM paint & images have fully settled before capturing (prevents blank white canvases)
      await waitForDomPaint(600);

      if (docState.tabulationData && stageRef.current) {
        const tabNodes = Array.from(
          stageRef.current.querySelectorAll<HTMLElement>('[data-tabulation-page="true"]')
        );
        if (tabNodes.length === 0) {
          throw new Error('Tabulation Sheet has not finished rendering yet.');
        }
        await downloadPDF(
          { elements: tabNodes, orientation: 'landscape', marginMm: 4 },
          docState.filename,
          {
            minCaptureWidth: 1120,
            containerPaddingPx: 0,
            scale: 3,
            settleMs: 250,
            directDownloadOnly: true,
            dialogTitle: docState.title,
            onPageProgress: (cur, tot) =>
              setProgressLabel(`Generating PDF (Page ${cur} of ${tot})...`),
          }
        );
        setDownloadStatus('saved');
        setProgressLabel('');
        return;
      }

      if (orderedMarksheets.length > 0) {
        const resolvedLogo = resolveSchoolLogoUrl('') || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
        await generateBulkMarksheetsSequentialPdf({
          records: orderedMarksheets,
          filename: docState.filename,
          schoolLogoFallback: resolvedLogo,
          onProgress: (cur, tot) =>
            setProgressLabel(`Generating ${cur} of ${tot}...`),
        });
        setDownloadStatus('saved');
        setProgressLabel('');
        return;
      }

      if (docState.pageImages.length === 0) {
        throw new Error('No printable pages are ready yet.');
      }

      const orient = docState.orientation === 'landscape' ? 'l' : 'p';
      const pdf = new jsPDF(orient, 'mm', 'a4');
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();

      for (let i = 0; i < docState.pageImages.length; i += 1) {
        setProgressLabel(`Generating PDF (Page ${i + 1} of ${docState.pageImages.length})...`);
        const src = docState.pageImages[i];
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Unable to load rendered page image.'));
          el.src = src;
        });
        if (i > 0) pdf.addPage();
        const srcW = Math.max(1, img.naturalWidth || img.width || 1240);
        const srcH = Math.max(1, img.naturalHeight || img.height || 1754);
        let drawW = pageW;
        let drawH = (srcH * drawW) / srcW;
        let offsetX = 0;
        let offsetY = 0;
        if (drawH > pageH) {
          drawH = pageH;
          drawW = (srcW * drawH) / srcH;
          offsetX = (pageW - drawW) / 2;
        } else {
          offsetY = (pageH - drawH) / 2;
        }
        const fmt = src.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
        pdf.addImage(src, fmt, offsetX, offsetY, drawW, drawH);
      }

      await downloadPDF(pdf, docState.filename, {
        orientation: docState.orientation,
        dialogTitle: docState.title,
        directDownloadOnly: true,
      });
      setDownloadStatus('saved');
      setProgressLabel('');
    } catch {
      setDownloadStatus('error');
      setProgressLabel('');
    } finally {
      downloadingPdfRef.current = false;
      setDownloadingPdf(false);
    }
  }, [docState, loading, orderedMarksheets]);

  // Apply clean print isolation classes and auto-trigger direct PDF download ONLY after loading===false, data rendered, images/QR loaded, and >=600ms DOM paint settle
  useEffect(() => {
    if (loading || !docState || totalRenderedPages === 0) return;

    const prevTitle = document.title;
    const cleanTitle = docState.filename.replace(/\.pdf$/i, '') || docState.title;
    try {
      document.title = cleanTitle;
    } catch {
      // Ignore read-only title
    }

    document.body.classList.add('pdf-print-preview-active');
    if (docState.orientation === 'landscape') {
      document.body.classList.add('pdf-print-landscape');
    } else {
      document.body.classList.remove('pdf-print-landscape');
    }

    let cancelled = false;
    let fallbackTimer: number | null = null;

    const triggerDirectAutoDownload = async () => {
      if (!route.autoprint || autoDownloadTriggeredRef.current) return;

      // For single MarkSheet preview, wait briefly for QR; for bulk MarkSheets, sequential generator renders & waits for each student's QR one-by-one
      if (orderedMarksheets.length === 1 && qrReadyCount < 1) {
        fallbackTimer = window.setTimeout(() => {
          if (cancelled || autoDownloadTriggeredRef.current) return;
          autoDownloadTriggeredRef.current = true;
          void handleDirectChromePdfDownload();
        }, 2500);
        return;
      }

      // Wait for all <img> tags inside the rendered document stage to finish loading
      const stageEl = stageRef.current;
      if (stageEl) {
        const imgs = Array.from(stageEl.querySelectorAll('img'));
        await Promise.race([
          Promise.all(
            imgs.map((img) => {
              if (img.complete) return Promise.resolve();
              return new Promise<void>((resolve) => {
                img.addEventListener('load', () => resolve(), { once: true });
                img.addEventListener('error', () => resolve(), { once: true });
              });
            })
          ),
          new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
        ]);
      }

      // Wait at least 600ms after DOM paint before generating the PDF canvas
      await waitForDomPaint(600);
      if (cancelled || autoDownloadTriggeredRef.current) return;
      autoDownloadTriggeredRef.current = true;
      void handleDirectChromePdfDownload();
    };

    void triggerDirectAutoDownload();

    return () => {
      cancelled = true;
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      document.body.classList.remove('pdf-print-preview-active', 'pdf-print-landscape');
      try {
        document.title = prevTitle;
      } catch {
        // Ignore restore failure
      }
    };
  }, [
    docState,
    handleDirectChromePdfDownload,
    loading,
    orderedMarksheets.length,
    qrReadyCount,
    route.autoprint,
    totalRenderedPages,
  ]);

  if (loading) {
    return (
      <div className="min-h-dvh overflow-x-hidden overflow-y-auto w-full bg-white flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-9 h-9 animate-spin text-[#1877F2]" />
        <p className="text-sm font-bold text-[#050505]">Preparing Official A4 Document...</p>
        <p className="text-xs text-[#65676B]">Council Collegiate School and College</p>
      </div>
    );
  }

  if (error || !docState) {
    return (
      <div className="min-h-dvh overflow-x-hidden overflow-y-auto w-full bg-[#F0F2F5] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-md p-6 text-center space-y-3 border border-slate-200">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-base font-extrabold text-[#050505]">Document Print Link Unavailable</h1>
          <p className="text-xs text-[#65676B] leading-relaxed">
            {error || 'Please open the document again from the Council Collegiate School portal.'}
          </p>
        </div>
      </div>
    );
  }

  const isLandscape = docState.orientation === 'landscape';
  const isBulk = Boolean(docState.isBulkMarksheet && orderedMarksheets.length > 0);
  const isTabulation = Boolean(docState.tabulationData);
  const logoFallback = resolveSchoolLogoUrl('') || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;

  return (
    <div id="pdf-print-preview-root" className="min-h-dvh overflow-x-hidden overflow-y-auto w-full bg-white flex flex-col pb-24">
      {/* Prominent Floating Action Bar (Automatically hidden during window.print() via .no-print) */}
      <header className="no-print sticky top-0 z-50 bg-white border-b border-slate-200 px-3 sm:px-6 py-3 shadow-sm">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2.5 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <FileText className="w-4 h-4 text-[#1877F2] shrink-0" />
              <h1 className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                {docState.title}
              </h1>
              <span className="px-2 py-0.5 rounded bg-[#E7F3FF] text-[#1877F2] text-[10px] font-extrabold uppercase tracking-wide shrink-0">
                A4 {isLandscape ? 'Landscape' : 'Portrait'} · {totalRenderedPages}{' '}
                {totalRenderedPages === 1 ? 'Page' : 'Pages'}
              </span>
              {downloadStatus === 'saved' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold shrink-0">
                  <CheckCircle2 className="w-3 h-3" />
                  Saved to Downloads
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#65676B] mt-0.5">
              {downloadingPdf && progressLabel
                ? progressLabel
                : downloadStatus === 'saved'
                  ? `"${docState.filename}" has been downloaded directly to your device. Use "Print / Save PDF" if you also want to print.`
                  : downloadStatus === 'error'
                    ? 'Tap "Download PDF" to retry direct download, or use "Print / Save PDF" as a backup.'
                    : isTabulation
                      ? 'A4 Landscape (10 students/page). Direct PDF download starts automatically once painted.'
                      : isBulk
                        ? 'A4 Portrait (1 student/page). Direct PDF download starts automatically once painted.'
                        : 'A4 Portrait PDF. Direct download starts automatically once painted.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {isBulk && orderedMarksheets.length > 1 && (
              <>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={clampedMarksheetIdx <= 0}
                    onClick={() => setActiveMarksheetIdx((idx) => Math.max(0, idx - 1))}
                    className="min-h-[42px] px-2.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-45 text-xs font-extrabold text-[#050505] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4 shrink-0" />
                    Prev
                  </button>
                  <select
                    aria-label="Select student marksheet"
                    value={clampedMarksheetIdx}
                    onChange={(e) => setActiveMarksheetIdx(Number(e.target.value) || 0)}
                    className="min-h-[42px] max-w-[180px] sm:max-w-[240px] px-2.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-xs font-bold text-[#050505]"
                  >
                    {orderedMarksheets.map((rec, idx) => (
                      <option key={`${rec.id || rec.studentId || idx}`} value={idx}>
                        Roll {rec.rollNumber} — {rec.studentName} ({idx + 1}/{orderedMarksheets.length})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={clampedMarksheetIdx >= orderedMarksheets.length - 1}
                    onClick={() =>
                      setActiveMarksheetIdx((idx) => Math.min(orderedMarksheets.length - 1, idx + 1))
                    }
                    className="min-h-[42px] px-2.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-45 text-xs font-extrabold text-[#050505] inline-flex items-center gap-1 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>

                <select
                  aria-label="MarkSheet page order"
                  value={bulkOrder}
                  onChange={(e) => {
                    setBulkOrder(e.target.value === 'merit' ? 'merit' : 'roll');
                    setActiveMarksheetIdx(0);
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-xs font-bold text-[#050505]"
                >
                  <option value="roll">Order: Roll No.</option>
                  <option value="merit">Order: Merit Position</option>
                </select>
              </>
            )}

            {docState.directServerPdfUrl ? (
              <a
                href={docState.directServerPdfUrl}
                download={docState.filename}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm no-underline"
              >
                <Download className="w-4 h-4" />
                Download PDF
              </a>
            ) : (
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void handleDirectChromePdfDownload()}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {downloadingPdf
                  ? progressLabel || 'Generating PDF...'
                  : downloadStatus === 'saved'
                    ? 'Download PDF Again'
                    : 'Download PDF'}
              </button>
            )}

            <button
              type="button"
              onClick={handleManualPrint}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] border border-[#CED0D4] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
          </div>
        </div>
      </header>

      {/* Clean Full-Screen White A4 Document Stage (794px Portrait / 1122px Landscape) */}
      <main
        ref={stageRef}
        className="pdf-print-scroll-stage flex-1 w-full bg-slate-100 print:bg-white py-5 px-2 sm:p-6 print:p-0 flex flex-col items-center gap-6 print:gap-0 overflow-x-auto"
      >
        {docState.tabulationData ? (
          <PrintableTabulationSheet
            classNameLabel={docState.tabulationData.className}
            examName={docState.tabulationData.examName}
            session={docState.tabulationData.session}
            rows={docState.tabulationData.rows}
            subjectColumns={docState.tabulationData.subjectColumns}
            schoolCode={docState.tabulationData.schoolCode}
            emisCode={docState.tabulationData.emisCode}
            schoolName={docState.tabulationData.schoolName}
            address={docState.tabulationData.address}
            establishedYear={docState.tabulationData.establishedYear}
            schoolLogoUrl={docState.tabulationData.schoolLogoUrl || logoFallback}
            classTeacherName={docState.tabulationData.classTeacherName}
            classTeacherSignature={docState.tabulationData.classTeacherSignature}
            headteacherSignature={docState.tabulationData.headteacherSignature}
            sortMode={docState.tabulationData.sortMode}
            gradeScale={getLocalMarkSystemSync()?.gradeScale}
            paginateForPrint
          />
        ) : orderedMarksheets.length > 0 ? (
          (() => {
            const activeRec = orderedMarksheets[clampedMarksheetIdx] || orderedMarksheets[0];
            return (
              <PrintableMarksheetSheet
                key={`${activeRec.id || activeRec.studentId || clampedMarksheetIdx}`}
                record={activeRec}
                peerRows={orderedMarksheets}
                schoolLogoFallback={logoFallback}
                pageNumber={clampedMarksheetIdx + 1}
                totalPages={orderedMarksheets.length}
                onQrReady={() => setQrReadyCount((c) => c + 1)}
              />
            );
          })()
        ) : (
          docState.pageImages.map((imgSrc, idx) => (
            <div
              key={idx}
              className={`pdf-print-page bg-white border border-slate-200 shadow-md ${
                isLandscape ? 'w-full max-w-[1122px]' : 'w-full max-w-[794px]'
              }`}
            >
              <img
                src={imgSrc}
                alt={`${docState.title} - Page ${idx + 1}`}
                draggable
                className="w-full h-auto block pointer-events-auto select-auto [-webkit-touch-callout:default] [-webkit-user-select:auto]"
              />
            </div>
          ))
        )}
      </main>
    </div>
  );
};
