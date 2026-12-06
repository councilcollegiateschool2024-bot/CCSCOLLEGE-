import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Printer,
  QrCode,
  RefreshCw,
  ShieldAlert,
  StopCircle,
  Upload,
  UserCheck,
  Lock,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeRole, localizeStatus, tx } from '../../lib/i18n';
import {
  buildStaffQrDownloadEntity,
  buildStaffQrPayload,
  buildStudentQrDownloadEntity,
  buildStudentQrPayload,
  downloadEntityQrPng,
} from '../../lib/qrDownload';
import {
  buildMarksheetRecordFromLocalQuery,
  parseMarksheetVerifyQueryFromQr,
  type MarksheetVerifyQuery,
} from '../../lib/marksheetImage';
import {
  getCurrentHHMM,
  getOfficialPrintableMeta,
  getTodayISO,
} from '../../lib/utils';
import type { MarksheetVerificationRecord } from '../../types';
import { BypassPresentModal } from '../BypassPresentModal';
import { MarksheetVerifyView } from '../MarksheetVerifyView';

interface QrScannerPageProps {
  defaultMode?: 'generator' | 'scanner';
}

type QrRejectionCode =
  | 'MARKSHEET_QR_REJECTED'
  | 'UNRECOGNIZED_FORMAT'
  | 'ID_NOT_FOUND'
  | 'ALREADY_MARKED_TODAY'
  | 'INACTIVE_ACCOUNT'
  | 'TIME_UP'
  | 'OUTSIDE_ATTENDANCE_TIME';

interface QrScanFeedback {
  outcome: 'success' | 'verified_readonly' | 'error';
  reasonCode?: QrRejectionCode;
  headlineEn: string;
  headlineBn: string;
  detailEn?: string;
  detailBn?: string;
  personName?: string;
  personIdOrRoll?: string;
  classOrRole?: string;
  statusLabelEn?: string;
  statusLabelBn?: string;
  scanTime?: string;
  rawCode?: string;
}

function parseMinutes(hhmm: string | undefined, fallbackMin: number): number {
  if (!hhmm || !hhmm.includes(':')) return fallbackMin;
  const [h, m] = hhmm.split(':').map((n) => Number(n));
  if (Number.isNaN(h) || Number.isNaN(m)) return fallbackMin;
  return h * 60 + m;
}

function formatMinutesTo12h(totalMin: number): string {
  const clamped = ((totalMin % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export const QrScannerPage: React.FC<QrScannerPageProps> = ({ defaultMode = 'scanner' }) => {
  const {
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    students,
    linkedStudents,
    linkedStudent,
    staff,
    users,
    results,
    attendance,
    markStudentAttendance,
    markStaffCheckIn,
    pushToast,
  } = useSchool();

  const isStudent = effectiveRole === 'student';
  const canBypassPresent = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const canMarkAttendance = [
    'headteacher',
    'assistant_headteacher',
    'admin',
    'teacher',
    'staff',
    'accountant',
  ].includes(effectiveRole);

  const [mode, setMode] = useState<'generator' | 'scanner'>(defaultMode);
  const [entityKind, setEntityKind] = useState<'student' | 'staff'>('student');
  const [selectedId, setSelectedId] = useState('');
  const [qrImageUrl, setQrImageUrl] = useState('');
  const [downloadingQr, setDownloadingQr] = useState(false);
  const [bypassModalOpen, setBypassModalOpen] = useState(false);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  // Camera Permission & Scanner state — NEVER auto-starts camera on mount
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const processingScanRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [marksheetVerifyCameraMode, setMarksheetVerifyCameraMode] = useState(false);
  const [requestingCamera, setRequestingCamera] = useState(false);
  const [scanningGallery, setScanningGallery] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanFeedback, setScanFeedback] = useState<QrScanFeedback | null>(null);
  const [verifiedMarksheetModal, setVerifiedMarksheetModal] = useState<{
    query: MarksheetVerifyQuery;
    initialRecord: MarksheetVerificationRecord | null;
  } | null>(null);
  const [liveHHMM, setLiveHHMM] = useState<string>(() => getCurrentHHMM());

  useEffect(() => {
    const interval = window.setInterval(() => {
      setLiveHHMM(getCurrentHHMM());
    }, 10000);
    return () => window.clearInterval(interval);
  }, []);

  const cutoffEnabled = settings.attendanceCutoffEnabled !== false;
  const cutoffTimeStr = settings.attendanceCutoffTime || '10:00';
  const lateThresholdStr = settings.lateThresholdTime || '08:30';
  const cutoffMinutes = parseMinutes(cutoffTimeStr, 10 * 60);
  const lateThresholdMinutes = parseMinutes(lateThresholdStr, 8 * 60 + 30);
  const liveNowMinutes = parseMinutes(liveHHMM, 9 * 60);
  const isTimeUpNow = cutoffEnabled && liveNowMinutes > cutoffMinutes;

  const availableStudents = isStudent ? linkedStudents : students;
  const activeKind = isStudent ? 'student' : entityKind;
  const selectedStudent =
    activeKind === 'student'
      ? availableStudents.find((s) => s.id === selectedId) ||
        (isStudent ? linkedStudent : students[0]) ||
        null
      : null;
  const selectedStaff =
    !isStudent && activeKind === 'staff'
      ? staff.find((s) => s.id === selectedId) || staff[0] || null
      : null;

  const qrPayload = selectedStudent
    ? buildStudentQrPayload(selectedStudent)
    : selectedStaff
      ? buildStaffQrPayload(selectedStaff)
      : 'CCS|PORTAL';

  useEffect(() => {
    void QRCode.toDataURL(qrPayload, {
      width: 260,
      margin: 1,
      errorCorrectionLevel: 'H',
    }).then(setQrImageUrl);
  }, [qrPayload]);

  const validateAndProcessQrRef = useRef<(rawInput: string) => Promise<void>>(async () => {});

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  // Attach MediaStream cleanly AFTER <video> mounts and run jsQR frame decoding loop
  useEffect(() => {
    if (!cameraActive) return;
    let cancelled = false;
    const stream = streamRef.current;
    const video = videoRef.current;
    if (!stream || !video) return;

    video.muted = true;
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.srcObject = stream;

    const startPlayback = async () => {
      try {
        await video.play();
      } catch {
        // Retry once metadata finishes loading (needed on some Android WebViews)
        video.onloadedmetadata = () => {
          void video.play().catch(() => undefined);
        };
      }
    };
    void startPlayback();

    const scanFrame = () => {
      if (cancelled || !streamRef.current) return;
      const vid = videoRef.current;
      const canvas = canvasRef.current;
      if (
        !processingScanRef.current &&
        vid &&
        canvas &&
        vid.readyState >= vid.HAVE_CURRENT_DATA &&
        vid.videoWidth > 0 &&
        vid.videoHeight > 0
      ) {
        if (canvas.width !== vid.videoWidth) canvas.width = vid.videoWidth;
        if (canvas.height !== vid.videoHeight) canvas.height = vid.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imgData.data, imgData.width, imgData.height, {
            inversionAttempts: 'attemptBoth',
          });
          if (code?.data) {
            processingScanRef.current = true;
            stopCamera();
            void validateAndProcessQrRef.current(code.data);
            return;
          }
        }
      }
      rafRef.current = requestAnimationFrame(scanFrame);
    };

    rafRef.current = requestAnimationFrame(scanFrame);

    return () => {
      cancelled = true;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraActive]);

  // Automatically turn OFF the live attendance camera the instant cutoff time passes (unless scanning for Marksheet verification)
  useEffect(() => {
    if (isTimeUpNow && cameraActive && !marksheetVerifyCameraMode) {
      stopCamera();
    }
  }, [isTimeUpNow, cameraActive, marksheetVerifyCameraMode]);

  /**
   * Strict Attendance-Only QR validation.
   * Rejects MarkSheet QR codes and any non-attendance QR payloads.
   */
  const validateAndProcessQr = async (rawInput: string) => {
    const raw = rawInput.trim();
    const today = getTodayISO();
    const nowHHMM = getCurrentHHMM();
    const nowTimeDisplay = new Date().toLocaleTimeString(language === 'bn' ? 'bn-BD' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    // 0. Official MarkSheet QR Code — immediately open the FULL verified visual MarkSheet replica
    const marksheetQuery = parseMarksheetVerifyQueryFromQr(raw);
    const isMarksheetQr =
      Boolean(marksheetQuery) ||
      raw.startsWith('CCS|MARKSHEET|') ||
      /verify_?marksheet=/i.test(raw);
    if (isMarksheetQr && marksheetQuery) {
      stopCamera();
      setMarksheetVerifyCameraMode(false);
      const localRecord = buildMarksheetRecordFromLocalQuery(
        marksheetQuery,
        results,
        students,
        settings,
        staff,
        users
      );
      setVerifiedMarksheetModal({
        query: marksheetQuery,
        initialRecord: localRecord,
      });
      setScanFeedback({
        outcome: 'verified_readonly',
        headlineEn: 'Verified Official MarkSheet Detected',
        headlineBn: 'অফিসিয়াল যাচাইকৃত মার্কশিট পাওয়া গেছে',
        detailEn: localRecord
          ? `Showing full verified MarkSheet for ${localRecord.studentName} (Class ${localRecord.className}, Roll ${localRecord.rollNumber}).`
          : 'Opening full official verified MarkSheet preview.',
        detailBn: localRecord
          ? `${localRecord.studentName} (${localizeClassName(localRecord.className, 'bn')}, রোল ${fmtDigits(localRecord.rollNumber, 'bn')})-এর পূর্ণ যাচাইকৃত মার্কশিট প্রদর্শিত হচ্ছে।`
          : 'পূর্ণ অফিসিয়াল যাচাইকৃত মার্কশিট প্রিভিউ খোলা হচ্ছে।',
        personName: localRecord?.studentName,
        personIdOrRoll: localRecord ? `Roll ${localRecord.rollNumber}` : undefined,
        classOrRole: localRecord
          ? `${localizeClassName(localRecord.className, language)} · ${localRecord.examName}`
          : undefined,
        statusLabelEn: 'VERIFIED OFFICIAL COPY',
        statusLabelBn: 'যাচাইকৃত অফিসিয়াল কপি',
        rawCode: raw,
        scanTime: nowTimeDisplay,
      });
      pushToast(
        'success',
        tx(
          language,
          'Verified Official MarkSheet opened ✓',
          'যাচাইকৃত অফিসিয়াল মার্কশিট খোলা হয়েছে ✓'
        )
      );
      return;
    }

    // If opened after attendance cutoff strictly for MarkSheet verification, do not process attendance IDs
    if (isTimeUpNow && marksheetVerifyCameraMode) {
      setMarksheetVerifyCameraMode(false);
      setScanFeedback({
        outcome: 'error',
        reasonCode: 'TIME_UP',
        headlineEn: 'Attendance Cutoff Passed — MarkSheet QR Only',
        headlineBn: 'হাজিরার সময় শেষ — এখন শুধুমাত্র মার্কশিট QR যাচাই করা যাবে',
        detailEn:
          'Daily attendance cutoff time has passed. Please scan an official MarkSheet QR code to verify results.',
        detailBn:
          'দৈনিক হাজিরার নির্ধারিত সময় শেষ হয়ে গেছে। ফলাফল যাচাই করতে অফিসিয়াল মার্কশিট QR কোড স্ক্যান করুন।',
        rawCode: raw,
        scanTime: nowTimeDisplay,
      });
      return;
    }

    // 1. Check CCS&C Attendance ID QR Format ONLY
    let kind: 'student' | 'staff' | null = null;
    let parsedId = '';
    if (raw.startsWith('CCS|STUDENT|')) {
      kind = 'student';
      parsedId = raw.split('|')[2]?.trim() || '';
    } else if (raw.startsWith('CCS|STAFF|')) {
      kind = 'staff';
      parsedId = raw.split('|')[2]?.trim() || '';
    } else if (raw.startsWith('CCS-STU-')) {
      kind = 'student';
      parsedId = raw;
    } else if (raw.startsWith('CCS-STF-')) {
      kind = 'staff';
      parsedId = raw;
    }

    if (!kind || !parsedId) {
      setScanFeedback({
        outcome: 'error',
        reasonCode: 'UNRECOGNIZED_FORMAT',
        headlineEn: 'Invalid QR Code — Attendance ID QR Only',
        headlineBn: 'অবৈধ QR কোড — শুধুমাত্র হাজিরা আইডি QR স্ক্যান করুন',
        detailEn:
          'This in-app scanner only accepts official CCS&C Attendance ID QR codes (Teacher, Staff & Student ID cards). Non-attendance QR codes cannot be scanned here.',
        detailBn:
          'এই স্ক্যানারটি শুধুমাত্র কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজের অফিসিয়াল হাজিরা আইডি QR কোড (শিক্ষক, কর্মচারী ও শিক্ষার্থী) গ্রহণ করে। হাজিরা ব্যতীত অন্য কোনো QR কোড এখানে স্ক্যান করা যাবে না।',
        rawCode: raw,
        scanTime: nowTimeDisplay,
      });
      pushToast(
        'error',
        tx(
          language,
          'Invalid QR Code — Attendance ID QR Only',
          'অবৈধ QR কোড — শুধুমাত্র হাজিরা আইডি QR স্ক্যান করুন'
        )
      );
      return;
    }

    // 2. Database Lookup
    if (kind === 'student') {
      const matchedStudent = students.find(
        (s) =>
          s.id === parsedId ||
          (s.qrCodeValue && s.qrCodeValue.trim() === raw) ||
          buildStudentQrPayload(s) === raw
      );

      if (!matchedStudent) {
        setScanFeedback({
          outcome: 'error',
          reasonCode: 'ID_NOT_FOUND',
          headlineEn: 'Student/Staff ID Not Found in Database',
          headlineBn: 'এই আইডিটি ডাটাবেজে পাওয়া যায়নি বা মুছে ফেলা হয়েছে',
          detailEn: `No active or registered student matches scanned ID "${parsedId}".`,
          detailBn: `স্ক্যান করা আইডি "${parsedId}"-এর সাথে ডাটাবেজে কোনো শিক্ষার্থীর তথ্য পাওয়া যায়নি।`,
          rawCode: raw,
          scanTime: nowTimeDisplay,
        });
        pushToast(
          'error',
          tx(
            language,
            'Student/Staff ID Not Found in Database',
            'এই আইডিটি ডাটাবেজে পাওয়া যায়নি বা মুছে ফেলা হয়েছে'
          )
        );
        return;
      }

      const displayName =
        language === 'bn'
          ? matchedStudent.fullNameBn || matchedStudent.fullName
          : matchedStudent.fullName;
      const classLabel = `${localizeClassName(matchedStudent.className, language)}${
        matchedStudent.section ? ` (${matchedStudent.section})` : ''
      }`;
      const idOrRollLabel = `${tx(language, 'Roll', 'রোল')} ${fmtDigits(
        matchedStudent.rollNumber,
        language
      )} · ID ${matchedStudent.id.slice(0, 10)}`;

      // 3. Account Status Check (Inactive / Suspended / Alumni)
      const linkedAccount = users.find(
        (u) =>
          (matchedStudent.normalizedPhone && u.normalizedPhone === matchedStudent.normalizedPhone) ||
          u.uid === matchedStudent.ownerId
      );
      if (
        matchedStudent.status === 'alumni' ||
        (linkedAccount && linkedAccount.status !== 'approved')
      ) {
        setScanFeedback({
          outcome: 'error',
          reasonCode: 'INACTIVE_ACCOUNT',
          headlineEn: 'Inactive / Suspended Account',
          headlineBn: 'অ্যাকাউন্টটি নিষ্ক্রিয় অবস্থায় আছে',
          detailEn: `${matchedStudent.fullName}'s student profile is currently inactive or graduated and cannot record daily attendance.`,
          detailBn: `${displayName}-এর শিক্ষার্থী অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয় বা প্রাক্তন অবস্থায় রয়েছে।`,
          personName: displayName,
          personIdOrRoll: idOrRollLabel,
          classOrRole: classLabel,
          scanTime: nowTimeDisplay,
        });
        pushToast(
          'error',
          tx(language, 'Inactive / Suspended Account', 'অ্যাকাউন্টটি নিষ্ক্রিয় অবস্থায় আছে')
        );
        return;
      }

      // 4. Already Marked Today Check
      const existingToday = attendance.find(
        (a) =>
          a.date === today &&
          a.targetType === 'student' &&
          a.targetId === matchedStudent.id
      );
      if (existingToday) {
        setScanFeedback({
          outcome: 'error',
          reasonCode: 'ALREADY_MARKED_TODAY',
          headlineEn: 'Attendance Already Marked Today',
          headlineBn: 'আজকের হাজিরা ইতিমধ্যে সম্পন্ন হয়েছে',
          detailEn: `Recorded earlier today as ${localizeStatus(existingToday.status, 'en')}${
            existingToday.inTime ? ` at ${existingToday.inTime}` : ''
          }.`,
          detailBn: `আজ পূর্বেই "${localizeStatus(existingToday.status, 'bn')}" হিসেবে হাজিরা সংরক্ষিত হয়েছে${
            existingToday.inTime ? ` (${fmtDigits(existingToday.inTime, 'bn')})` : ''
          }।`,
          personName: displayName,
          personIdOrRoll: idOrRollLabel,
          classOrRole: classLabel,
          statusLabelEn: localizeStatus(existingToday.status, 'en'),
          statusLabelBn: localizeStatus(existingToday.status, 'bn'),
          scanTime: nowTimeDisplay,
        });
        pushToast(
          'info',
          tx(language, 'Attendance Already Marked Today', 'আজকের হাজিরা ইতিমধ্যে সম্পন্ন হয়েছে')
        );
        return;
      }

      // 5. Attendance Cutoff Time ("Time Up") Lock Check
      const lateMin = parseMinutes(settings.lateThresholdTime, 8 * 60 + 30);
      const nowMin = parseMinutes(nowHHMM, 9 * 60);

      if (cutoffEnabled && nowMin > cutoffMinutes) {
        const cutoffDisplayEn = formatMinutesTo12h(cutoffMinutes);
        const cutoffDisplayBn = fmtDigits(cutoffTimeStr, 'bn');
        setScanFeedback({
          outcome: 'error',
          reasonCode: 'TIME_UP',
          headlineEn: 'Time Up — Attendance Closed',
          headlineBn: 'সময় শেষ — হাজিরা গ্রহণ বন্ধ হয়েছে',
          detailEn: `Attendance cutoff time (${cutoffDisplayEn}) has passed. Current time: ${nowTimeDisplay}.`,
          detailBn: `হাজিরার নির্দিষ্ট শেষ সময় (${cutoffDisplayBn}) অতিক্রান্ত হয়েছে। বর্তমান সময়: ${nowTimeDisplay}।`,
          personName: displayName,
          personIdOrRoll: idOrRollLabel,
          classOrRole: classLabel,
          scanTime: nowTimeDisplay,
        });
        pushToast(
          'error',
          tx(
            language,
            `Time Up — Attendance cutoff time (${cutoffDisplayEn}) has passed`,
            `সময় শেষ — হাজিরার নির্দিষ্ট শেষ সময় (${cutoffDisplayBn}) অতিক্রান্ত হয়েছে`
          )
        );
        return;
      }

      // Valid Student QR!
      if (!canMarkAttendance) {
        setScanFeedback({
          outcome: 'verified_readonly',
          headlineEn: 'Official CCS&C Student ID Verified',
          headlineBn: 'অফিসিয়াল CCS&C শিক্ষার্থী আইডি যাচাই সম্পন্ন',
          detailEn: 'Only Teachers, Staff, Admin, or Headteacher can record attendance via QR.',
          detailBn: 'QR কোডের মাধ্যমে হাজিরা শুধুমাত্র শিক্ষক, কর্মচারী বা প্রধান শিক্ষক সংরক্ষণ করতে পারবেন।',
          personName: displayName,
          personIdOrRoll: idOrRollLabel,
          classOrRole: classLabel,
          statusLabelEn: 'Verified',
          statusLabelBn: 'যাচাইকৃত',
          scanTime: nowTimeDisplay,
        });
        return;
      }

      const markStatus: 'present' | 'late' = nowMin > lateMin ? 'late' : 'present';
      try {
        await markStudentAttendance(matchedStudent, today, markStatus);
        setScanFeedback({
          outcome: 'success',
          headlineEn:
            markStatus === 'late'
              ? 'Attendance Recorded — Late (Counted in Present)'
              : 'Attendance Recorded — Right Time (Present)',
          headlineBn:
            markStatus === 'late'
              ? 'হাজিরা সম্পন্ন — বিলম্বিত (উপস্থিত হিসেবে গণ্য)'
              : 'হাজিরা সম্পন্ন — সঠিক সময় (উপস্থিত)',
          detailEn:
            markStatus === 'late'
              ? `Scanned at ${nowHHMM} (after late threshold ${lateThresholdStr}). Counted in Total Present & recorded as Late.`
              : `Scanned on time at ${nowHHMM} (on or before ${lateThresholdStr}).`,
          detailBn:
            markStatus === 'late'
              ? `${fmtDigits(nowHHMM, 'bn')} সময়ে স্ক্যান হয়েছে (${fmtDigits(lateThresholdStr, 'bn')}-এর পরে)। মোট উপস্থিত ও বিলম্ব উভয় তালিকায় সংরক্ষিত হয়েছে।`
              : `${fmtDigits(nowHHMM, 'bn')} সময়ে সঠিক সময়ে হাজিরা সংরক্ষিত হয়েছে।`,
          personName: displayName,
          personIdOrRoll: idOrRollLabel,
          classOrRole: classLabel,
          statusLabelEn: markStatus === 'late' ? 'Late (Present)' : 'Right Time',
          statusLabelBn: markStatus === 'late' ? 'বিলম্ব (উপস্থিত)' : 'সঠিক সময়',
          scanTime: nowTimeDisplay,
        });
      } catch (err) {
        pushToast(
          'error',
          err instanceof Error
            ? err.message
            : tx(language, 'Failed to record attendance', 'হাজিরা সংরক্ষণ করা যায়নি')
        );
      }
      return;
    }

    // STAFF QR Validation
    const matchedStaff = staff.find(
      (m) =>
        m.id === parsedId ||
        (m.qrCodeValue && m.qrCodeValue.trim() === raw) ||
        buildStaffQrPayload(m) === raw
    );

    if (!matchedStaff) {
      setScanFeedback({
        outcome: 'error',
        reasonCode: 'ID_NOT_FOUND',
        headlineEn: 'Student/Staff ID Not Found in Database',
        headlineBn: 'এই আইডিটি ডাটাবেজে পাওয়া যায়নি বা মুছে ফেলা হয়েছে',
        detailEn: `No registered teacher or staff member matches scanned ID "${parsedId}".`,
        detailBn: `স্ক্যান করা আইডি "${parsedId}"-এর সাথে ডাটাবেজে কোনো শিক্ষক বা কর্মচারীর তথ্য পাওয়া যায়নি।`,
        rawCode: raw,
        scanTime: nowTimeDisplay,
      });
      pushToast(
        'error',
        tx(
          language,
          'Student/Staff ID Not Found in Database',
          'এই আইডিটি ডাটাবেজে পাওয়া যায়নি বা মুছে ফেলা হয়েছে'
        )
      );
      return;
    }

    const staffName =
      language === 'bn'
        ? matchedStaff.fullNameBn || matchedStaff.fullName
        : matchedStaff.fullName;
    const roleLabel =
      matchedStaff.designation || localizeRole(matchedStaff.roleType, language);
    const staffIdLabel = `ID ${matchedStaff.id.slice(0, 12)}`;

    // 3. Inactive / Suspended Staff Check
    const linkedStaffUser = users.find(
      (u) =>
        (matchedStaff.normalizedPhone && u.normalizedPhone === matchedStaff.normalizedPhone) ||
        u.uid === matchedStaff.ownerId
    );
    if (
      matchedStaff.status === 'inactive' ||
      (linkedStaffUser && linkedStaffUser.status !== 'approved')
    ) {
      setScanFeedback({
        outcome: 'error',
        reasonCode: 'INACTIVE_ACCOUNT',
        headlineEn: 'Inactive / Suspended Account',
        headlineBn: 'অ্যাকাউন্টটি নিষ্ক্রিয় অবস্থায় আছে',
        detailEn: `${matchedStaff.fullName}'s staff account is currently inactive or suspended.`,
        detailBn: `${staffName}-এর অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয় অবস্থায় রয়েছে।`,
        personName: staffName,
        personIdOrRoll: staffIdLabel,
        classOrRole: roleLabel,
        scanTime: nowTimeDisplay,
      });
      pushToast(
        'error',
        tx(language, 'Inactive / Suspended Account', 'অ্যাকাউন্টটি নিষ্ক্রিয় অবস্থায় আছে')
      );
      return;
    }

    // 4. Already Marked Today Check
    const existingStaffToday = attendance.find(
      (a) =>
        a.date === today &&
        a.targetType === 'staff' &&
        (a.targetId === matchedStaff.id ||
          (linkedStaffUser && a.targetId === linkedStaffUser.uid))
    );
    if (existingStaffToday) {
      setScanFeedback({
        outcome: 'error',
        reasonCode: 'ALREADY_MARKED_TODAY',
        headlineEn: 'Attendance Already Marked Today',
        headlineBn: 'আজকের হাজিরা ইতিমধ্যে সম্পন্ন হয়েছে',
        detailEn: `Check-in already recorded today at ${existingStaffToday.inTime || nowHHMM}.`,
        detailBn: `আজ পূর্বেই উপস্থিতি সংরক্ষিত হয়েছে (${fmtDigits(
          existingStaffToday.inTime || nowHHMM,
          'bn'
        )})।`,
        personName: staffName,
        personIdOrRoll: staffIdLabel,
        classOrRole: roleLabel,
        statusLabelEn: localizeStatus(existingStaffToday.status, 'en'),
        statusLabelBn: localizeStatus(existingStaffToday.status, 'bn'),
        scanTime: nowTimeDisplay,
      });
      pushToast(
        'info',
        tx(language, 'Attendance Already Marked Today', 'আজকের হাজিরা ইতিমধ্যে সম্পন্ন হয়েছে')
      );
      return;
    }

    // 5. Attendance Cutoff Time ("Time Up") Lock Check
    const lateMin = parseMinutes(settings.lateThresholdTime, 8 * 60 + 30);
    const nowMin = parseMinutes(nowHHMM, 9 * 60);

    if (cutoffEnabled && nowMin > cutoffMinutes) {
      const cutoffDisplayEn = formatMinutesTo12h(cutoffMinutes);
      const cutoffDisplayBn = fmtDigits(cutoffTimeStr, 'bn');
      setScanFeedback({
        outcome: 'error',
        reasonCode: 'TIME_UP',
        headlineEn: 'Time Up — Attendance Closed',
        headlineBn: 'সময় শেষ — হাজিরা গ্রহণ বন্ধ হয়েছে',
        detailEn: `Attendance cutoff time (${cutoffDisplayEn}) has passed. Current time: ${nowTimeDisplay}.`,
        detailBn: `হাজিরার নির্দিষ্ট শেষ সময় (${cutoffDisplayBn}) অতিক্রান্ত হয়েছে। বর্তমান সময়: ${nowTimeDisplay}।`,
        personName: staffName,
        personIdOrRoll: staffIdLabel,
        classOrRole: roleLabel,
        scanTime: nowTimeDisplay,
      });
      pushToast(
        'error',
        tx(
          language,
          `Time Up — Attendance cutoff time (${cutoffDisplayEn}) has passed`,
          `সময় শেষ — হাজিরার নির্দিষ্ট শেষ সময় (${cutoffDisplayBn}) অতিক্রান্ত হয়েছে`
        )
      );
      return;
    }

    if (!canMarkAttendance) {
      setScanFeedback({
        outcome: 'verified_readonly',
        headlineEn: 'Official CCS&C Staff ID Verified',
        headlineBn: 'অফিসিয়াল CCS&C শিক্ষক/কর্মচারী আইডি যাচাই সম্পন্ন',
        personName: staffName,
        personIdOrRoll: staffIdLabel,
        classOrRole: roleLabel,
        statusLabelEn: 'Verified',
        statusLabelBn: 'যাচাইকৃত',
        scanTime: nowTimeDisplay,
      });
      return;
    }

    const staffStatus: 'present' | 'late' = nowMin > lateMin ? 'late' : 'present';
    try {
      await markStaffCheckIn(
        matchedStaff.id,
        matchedStaff.fullName,
        matchedStaff.roleType,
        settings.schoolLat,
        settings.schoolLng,
        0,
        true
      );
      setScanFeedback({
        outcome: 'success',
        headlineEn:
          staffStatus === 'late'
            ? 'Staff Check-In Recorded — Late (Counted in Present)'
            : 'Staff Check-In Recorded — Right Time (Present)',
        headlineBn:
          staffStatus === 'late'
            ? 'শিক্ষক/কর্মচারী উপস্থিতি — বিলম্বিত (উপস্থিত হিসেবে গণ্য)'
            : 'শিক্ষক/কর্মচারী উপস্থিতি — সঠিক সময় (উপস্থিত)',
        detailEn:
          staffStatus === 'late'
            ? `Scanned at ${nowHHMM} (after late threshold ${lateThresholdStr}). Counted in Total Present & recorded as Late.`
            : `Scanned on time at ${nowHHMM} (on or before ${lateThresholdStr}).`,
        detailBn:
          staffStatus === 'late'
            ? `${fmtDigits(nowHHMM, 'bn')} সময়ে স্ক্যান হয়েছে (${fmtDigits(lateThresholdStr, 'bn')}-এর পরে)। মোট উপস্থিত ও বিলম্ব উভয় তালিকায় সংরক্ষিত হয়েছে।`
            : `${fmtDigits(nowHHMM, 'bn')} সময়ে সঠিক সময়ে উপস্থিতি সংরক্ষিত হয়েছে।`,
        personName: staffName,
        personIdOrRoll: staffIdLabel,
        classOrRole: roleLabel,
        statusLabelEn: staffStatus === 'late' ? 'Late (Present)' : 'Right Time',
        statusLabelBn: staffStatus === 'late' ? 'বিলম্ব (উপস্থিত)' : 'সঠিক সময়',
        scanTime: nowTimeDisplay,
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to record staff check-in', 'উপস্থিতি সংরক্ষণ করা যায়নি')
      );
    }
  };

  validateAndProcessQrRef.current = validateAndProcessQr;

  const acquireCameraStream = async (): Promise<MediaStream> => {
    const constraintAttempts: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      },
      {
        video: { facingMode: 'environment' },
        audio: false,
      },
      {
        video: true,
        audio: false,
      },
    ];

    let lastErr: unknown = null;
    for (let i = 0; i < constraintAttempts.length; i++) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraintAttempts[i]);
      } catch (err) {
        lastErr = err;
        const name = err instanceof DOMException || err instanceof Error ? err.name : '';
        // Permission denied or security error won't be solved by loosening video constraints
        if (
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          name === 'SecurityError'
        ) {
          throw err;
        }
      }
    }
    throw lastErr || new Error('Unable to access camera');
  };

  const handleConfirmCameraPermission = async (forMarksheetVerification = false) => {
    if (isTimeUpNow && !forMarksheetVerification) {
      stopCamera();
      pushToast(
        'error',
        tx(
          language,
          'Time Up — QR Attendance Scanner is locked after Cutoff Time.',
          'নির্ধারিত সময় শেষ — হাজিরার শেষ সময়ের পর QR হাজিরা স্ক্যানার বন্ধ রয়েছে।'
        )
      );
      return;
    }
    setMarksheetVerifyCameraMode(forMarksheetVerification);
    setCameraError(null);
    setScanFeedback(null);

    if (
      typeof window !== 'undefined' &&
      window.isSecureContext === false &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
    ) {
      const msg = tx(
        language,
        'Live camera requires a secure HTTPS connection. Please upload a QR code image from your Gallery below.',
        'লাইভ ক্যামেরার জন্য নিরাপদ HTTPS সংযোগ প্রয়োজন। অনুগ্রহ করে নিচে গ্যালারি থেকে QR কোডের ছবি আপলোড করুন।'
      );
      setCameraError(msg);
      pushToast('error', msg);
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = tx(
        language,
        'Camera API is unavailable in this browser/WebView. Use "Upload / Scan QR from Gallery Image" below instead.',
        'এই ব্রাউজার বা ওয়েবভিউতে ক্যামেরা সমর্থিত নয়। অনুগ্রহ করে নিচে "গ্যালারি ছবি থেকে QR স্ক্যান করুন" ব্যবহার করুন।'
      );
      setCameraError(msg);
      pushToast('error', msg);
      return;
    }

    // Release any stale camera tracks before opening a fresh stream
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    setRequestingCamera(true);
    try {
      const stream = await acquireCameraStream();
      streamRef.current = stream;
      processingScanRef.current = false;
      setCameraActive(true);
    } catch (err) {
      const errName = err instanceof DOMException || err instanceof Error ? err.name : '';
      let msg: string;
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        msg = tx(
          language,
          'Camera permission was denied. Please enable Camera permission for this app/browser in your phone Settings, or upload a QR image from Gallery below.',
          'ক্যামেরার অনুমতি বাতিল করা হয়েছে। ফোনের সেটিংস থেকে এই অ্যাপ/ব্রাউজারের ক্যামেরা অনুমতি চালু করুন অথবা নিচে গ্যালারি থেকে QR ছবি আপলোড করুন।'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        msg = tx(
          language,
          'No camera was detected on this device. Please use "Upload / Scan QR from Gallery Image" below.',
          'এই ডিভাইসে কোনো ক্যামেরা পাওয়া যায়নি। অনুগ্রহ করে নিচে গ্যালারি থেকে QR ছবি আপলোড করুন।'
        );
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        msg = tx(
          language,
          'Camera is currently in use by another app. Close other camera apps and tap "Open QR Scanner" again, or upload a QR image below.',
          'ক্যামেরাটি বর্তমানে অন্য একটি অ্যাপে ব্যবহৃত হচ্ছে। অন্য অ্যাপ বন্ধ করে আবার চেষ্টা করুন অথবা নিচে QR ছবি আপলোড করুন।'
        );
      } else {
        msg = tx(
          language,
          'Could not start the camera right now. Please allow camera access in browser/app Settings or upload a QR image from Gallery below.',
          'এই মুহূর্তে ক্যামেরা চালু করা যায়নি। অ্যাপ/ব্রাউজার সেটিংস থেকে ক্যামেরা চালু করুন অথবা নিচে গ্যালারি থেকে QR ছবি আপলোড করুন।'
        );
      }
      setCameraError(msg);
      pushToast('error', msg);
    } finally {
      setRequestingCamera(false);
    }
  };

  const decodeQrFromImageElement = (img: HTMLImageElement): string | null => {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return null;

    const tryPass = (
      maxDim: number,
      cropRatio = 1,
      highContrast = false
    ): string | null => {
      const cropW = Math.max(1, Math.round(srcW * cropRatio));
      const cropH = Math.max(1, Math.round(srcH * cropRatio));
      const cropX = Math.round((srcW - cropW) / 2);
      const cropY = Math.round((srcH - cropH) / 2);

      const scale = Math.min(1, maxDim / Math.max(cropW, cropH));
      const targetW = Math.max(1, Math.round(cropW * scale));
      const targetH = Math.max(1, Math.round(cropH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      // White background fill ensures transparent PNG QR codes decode cleanly
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, targetW, targetH);

      const imgData = ctx.getImageData(0, 0, targetW, targetH);
      if (highContrast) {
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const gray = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
          const v = gray > 135 ? 255 : 0;
          d[i] = v;
          d[i + 1] = v;
          d[i + 2] = v;
        }
      }
      const code = jsQR(imgData.data, imgData.width, imgData.height, {
        inversionAttempts: 'attemptBoth',
      });
      return code?.data?.trim() || null;
    };

    // Pass 1: Fast, accurate downscaled decode (max 1000px) — ideal for phone camera photos & screenshots
    // Pass 2: Higher resolution (1600px) for dense/small QR codes on full-page marksheets
    // Pass 3: Center-cropped 70% at 1000px for photos with wide margins
    // Pass 4: High-contrast binarized pass at 1000px for dim/low-contrast photos
    return (
      tryPass(1000, 1, false) ||
      tryPass(1600, 1, false) ||
      tryPass(1000, 0.72, false) ||
      tryPass(1000, 1, true)
    );
  };

  const triggerGalleryUpload = () => {
    const input = galleryInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  const handleImageUploadScan = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanFeedback(null);
    setScanningGallery(true);

    const showUnreadableError = () => {
      setScanningGallery(false);
      setScanFeedback({
        outcome: 'error',
        reasonCode: 'UNRECOGNIZED_FORMAT',
        headlineEn: 'No Readable QR Code Found in Image',
        headlineBn: 'ছবিতে কোনো পাঠযোগ্য QR কোড পাওয়া যায়নি',
        detailEn:
          'Could not detect a clear QR code in the selected image. Please select a sharper or closer photo of the ID Card or MarkSheet QR code.',
        detailBn:
          'নির্বাচিত ছবিতে স্পষ্ট কোনো QR কোড শনাক্ত করা যায়নি। অনুগ্রহ করে আইডি কার্ড বা মার্কশিটের QR কোডের আরও স্পষ্ট ছবি নির্বাচন করুন।',
      });
      pushToast(
        'error',
        tx(
          language,
          'No readable QR code found in the uploaded image',
          'আপলোড করা ছবিতে কোনো পাঠযোগ্য QR কোড পাওয়া যায়নি'
        )
      );
    };

    const reader = new FileReader();
    reader.onerror = () => showUnreadableError();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        showUnreadableError();
        return;
      }
      const img = new Image();
      img.onerror = () => showUnreadableError();
      img.onload = () => {
        try {
          const decoded = decodeQrFromImageElement(img);
          setScanningGallery(false);
          if (decoded) {
            void validateAndProcessQr(decoded);
          } else {
            showUnreadableError();
          }
        } catch {
          showUnreadableError();
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadSelectedQr = async () => {
    if (!selectedStudent && !selectedStaff) return;
    setDownloadingQr(true);
    try {
      const entity = selectedStudent
        ? buildStudentQrDownloadEntity(selectedStudent)
        : buildStaffQrDownloadEntity(selectedStaff!);
      await downloadEntityQrPng(entity, settings, language);
      pushToast('success', 'QR Code downloaded as PNG');
    } catch {
      pushToast('error', 'Unable to download QR code');
    } finally {
      setDownloadingQr(false);
    }
  };

  const schoolDisplayName =
    language === 'bn'
      ? settings.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'
      : settings.schoolName || 'Council Collegiate School and College';

  if (isStudent) {
    return (
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-6 text-center space-y-2">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h3 className="text-sm font-extrabold text-[#050505]">
          {tx(language, 'QR Scanner Unavailable for Student Accounts', 'শিক্ষার্থী অ্যাকাউন্টের জন্য QR স্ক্যানার প্রযোজ্য নয়')}
        </h3>
        <p className="text-xs text-[#65676B] max-w-md mx-auto">
          {tx(
            language,
            'Students can view their attendance report, routine, results, fees, and download official documents from their profile.',
            'শিক্ষার্থীরা তাদের প্রোফাইল ও ড্যাশবোর্ড থেকে হাজিরা রিপোর্ট, রুটিন, ফলাফল, ফি এবং প্রয়োজনীয় কাগজপত্র দেখতে ও ডাউনলোড করতে পারবেন।'
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 flex gap-1.5">
        <button
          type="button"
          onClick={() => setMode('scanner')}
          className={`flex-1 min-h-[42px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
            mode === 'scanner' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <Camera className="w-4 h-4" />
          {tx(language, 'QR Attendance Scanner', 'QR হাজিরা স্ক্যানার')}
        </button>
        <button
          type="button"
          onClick={() => {
            stopCamera();
            setMode('generator');
          }}
          className={`flex-1 min-h-[42px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
            mode === 'generator' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <QrCode className="w-4 h-4" />
          {isStudent
            ? tx(language, 'My QR ID Card', 'আমার QR আইডি কার্ড')
            : tx(language, 'QR ID Card Generator', 'QR আইডি কার্ড জেনারেটর')}
        </button>
      </div>

      {mode === 'generator' ? (
        <div className="space-y-4">
          <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 flex flex-col sm:flex-row gap-3 items-center justify-between">
            {isStudent ? (
              <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                {availableStudents.length > 1 ? (
                  <select
                    value={selectedStudent?.id || ''}
                    onChange={(e) => setSelectedId(e.target.value)}
                    className="flex-1 sm:w-64 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                  >
                    {availableStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {language === 'bn' ? s.fullNameBn || s.fullName : s.fullName} (
                        {localizeClassName(s.className, language)} · #{fmtDigits(s.rollNumber, language)})
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-sm font-bold text-[#050505]">
                    {tx(language, 'My Official Student QR Identity Card', 'আমার অফিসিয়াল শিক্ষার্থী QR পরিচয়পত্র')}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                <select
                  value={entityKind}
                  onChange={(e) => {
                    setEntityKind(e.target.value as 'student' | 'staff');
                    setSelectedId('');
                  }}
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                >
                  <option value="student">{tx(language, 'Student ID', 'শিক্ষার্থী আইডি')}</option>
                  <option value="staff">{tx(language, 'Teacher / Staff ID', 'শিক্ষক / কর্মচারী আইডি')}</option>
                </select>
                <select
                  value={
                    selectedId ||
                    (entityKind === 'student' ? selectedStudent?.id : selectedStaff?.id) ||
                    ''
                  }
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="flex-1 sm:w-64 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                >
                  {entityKind === 'student'
                    ? students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {language === 'bn' ? s.fullNameBn || s.fullName : s.fullName} (
                          {localizeClassName(s.className, language)} · #
                          {fmtDigits(s.rollNumber, language)})
                        </option>
                      ))
                    : staff.map((m) => (
                        <option key={m.id} value={m.id}>
                          {language === 'bn' ? m.fullNameBn || m.fullName : m.fullName} (
                          {m.designation || localizeRole(m.roleType, language)})
                        </option>
                      ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                disabled={downloadingQr || (!selectedStudent && !selectedStaff)}
                onClick={() => void handleDownloadSelectedQr()}
                className="flex-1 sm:flex-none min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                {downloadingQr
                  ? tx(language, 'Downloading...', 'ডাউনলোড হচ্ছে...')
                  : tx(language, 'Download QR Code', 'QR কোড ডাউনলোড')}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 sm:flex-none min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" />
                {tx(language, 'Print ID Card', 'আইডি কার্ড প্রিন্ট')}
              </button>
            </div>
          </div>

          {/* Printable Smart ID Card */}
          <div className="flex justify-center">
            <div className="w-full max-w-[350px] bg-white rounded-2xl border-2 border-[#0B3B8C] overflow-hidden shadow-md">
              <div className="bg-[#0B3B8C] text-white p-4 text-center space-y-1.5">
                <div className="w-14 h-14 rounded-full bg-white p-0.5 border-2 border-[#D4A017] mx-auto overflow-hidden">
                  <img
                    src={schoolLogoUrl}
                    alt={schoolDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-contain"
                  />
                </div>
                <h3 className="text-sm font-extrabold leading-tight">{schoolDisplayName}</h3>
                <p className="text-[10px] text-blue-100/90">
                  {getOfficialPrintableMeta(settings).locationLine}
                </p>
                <p className="text-[11px] font-bold text-amber-200 tracking-wide">
                  {activeKind === 'student'
                    ? tx(language, 'STUDENT IDENTITY CARD', 'শিক্ষার্থী পরিচয়পত্র')
                    : tx(language, 'FACULTY & STAFF ID CARD', 'শিক্ষক ও কর্মচারী পরিচয়পত্র')}
                </p>
              </div>

              <div className="p-5 text-center space-y-3">
                {selectedStudent ? (
                  <div>
                    <p className="text-lg font-extrabold text-[#050505]">
                      {language === 'bn'
                        ? selectedStudent.fullNameBn || selectedStudent.fullName
                        : selectedStudent.fullName}
                    </p>
                    <p className="text-xs font-semibold text-[#1877F2]">
                      {localizeClassName(selectedStudent.className, language)} ·{' '}
                      {tx(language, 'Section', 'শাখা')} {selectedStudent.section || 'A'} ·{' '}
                      {tx(language, 'Roll', 'রোল')}{' '}
                      {fmtDigits(selectedStudent.rollNumber, language)}
                    </p>
                    <p className="text-xs text-[#65676B] mt-1">
                      {tx(language, 'Guardian', 'অভিভাবক')}: {selectedStudent.guardianName}
                    </p>
                    <p className="text-xs font-mono-num text-[#65676B]">
                      {selectedStudent.normalizedPhone}
                    </p>
                  </div>
                ) : selectedStaff ? (
                  <div>
                    <p className="text-lg font-extrabold text-[#050505]">
                      {language === 'bn'
                        ? selectedStaff.fullNameBn || selectedStaff.fullName
                        : selectedStaff.fullName}
                    </p>
                    <p className="text-xs font-semibold text-emerald-700">
                      {selectedStaff.designation || localizeRole(selectedStaff.roleType, language)}
                    </p>
                    {selectedStaff.qualification && (
                      <p className="text-xs text-[#65676B] mt-1">{selectedStaff.qualification}</p>
                    )}
                    <p className="text-xs font-mono-num text-[#65676B]">
                      {selectedStaff.normalizedPhone}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[#65676B]">
                    {tx(
                      language,
                      'No record available to generate an ID card.',
                      'আইডি কার্ড তৈরির জন্য কোনো তথ্য পাওয়া যায়নি।'
                    )}
                  </p>
                )}

                {qrImageUrl && (selectedStudent || selectedStaff) && (
                  <img
                    src={qrImageUrl}
                    alt={tx(language, 'QR Code', 'QR কোড')}
                    className="w-40 h-40 mx-auto rounded-lg border border-[#E4E6EB] p-1"
                  />
                )}

                <p className="text-[10px] font-mono-num text-[#65676B]">
                  {tx(language, 'Session', 'শিক্ষাবর্ষ')}{' '}
                  {fmtDigits(settings.academicSession, language)} ·{' '}
                  {tx(language, 'School Code', 'স্কুল কোড')}{' '}
                  {fmtDigits(settings.schoolCode || settings.eiin, language)}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Live Camera Permission Prompt + Scanner + Cutoff Time Lock */
        <div className="space-y-4">
          {/* Active Attendance Cutoff Time Status Banner */}
          <div
            className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-2.5 flex-wrap ${
              isTimeUpNow
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {isTimeUpNow ? (
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
              ) : (
                <Clock className="w-5 h-5 text-emerald-600 shrink-0" />
              )}
              <div>
                <p className="text-xs font-extrabold">
                  {isTimeUpNow
                    ? tx(
                        language,
                        'Time Up — QR Attendance Locked',
                        'সময় শেষ — QR হাজিরা বন্ধ রয়েছে'
                      )
                    : cutoffEnabled
                      ? tx(
                          language,
                          'QR Attendance Open Until Cutoff Time',
                          'নির্দিষ্ট শেষ সময় পর্যন্ত QR হাজিরা চালু আছে'
                        )
                      : tx(
                          language,
                          'QR Attendance Cutoff Lock Disabled',
                          'হাজিরার শেষ সময় লক নিষ্ক্রিয় আছে'
                        )}
                </p>
                <p className="text-[11px] opacity-90">
                  {cutoffEnabled
                    ? tx(
                        language,
                        `Right Time ≤ ${formatMinutesTo12h(lateThresholdMinutes)} · Cutoff: ${formatMinutesTo12h(cutoffMinutes)} · Now: ${formatMinutesTo12h(liveNowMinutes)}`,
                        `সঠিক সময় ≤ ${fmtDigits(lateThresholdStr, 'bn')} · শেষ সময়: ${fmtDigits(cutoffTimeStr, 'bn')} · এখন: ${fmtDigits(liveHHMM, 'bn')}`
                      )
                    : tx(
                        language,
                        `Right Time ≤ ${formatMinutesTo12h(lateThresholdMinutes)} · Scanning is allowed without a cutoff lock.`,
                        `সঠিক সময় ≤ ${fmtDigits(lateThresholdStr, 'bn')} · সময়সীমা লক ছাড়া স্ক্যানিং চালু রয়েছে।`
                      )}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold font-mono-num ${
                isTimeUpNow ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
              }`}
            >
              {isTimeUpNow
                ? tx(language, 'Time Up', 'সময় শেষ')
                : cutoffEnabled
                  ? fmtDigits(cutoffTimeStr, language)
                  : tx(language, 'Open', 'চালু')}
            </span>
          </div>

          {/* Hidden single file input triggered directly by Gallery QR buttons (100% reliable on mobile & Android WebView) */}
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUploadScan}
            className="hidden"
          />

          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4">
            {isTimeUpNow && !cameraActive ? (
              <div className="rounded-2xl border-2 border-rose-200 bg-rose-50/90 p-6 text-center space-y-3.5">
                <div className="w-14 h-14 rounded-2xl bg-rose-600 text-white flex items-center justify-center mx-auto shadow-sm">
                  <Lock className="w-7 h-7" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="text-lg font-black text-rose-800">
                    {tx(language, 'Time Up', 'নির্ধারিত সময় শেষ')}
                  </h3>
                  <p className="text-xs font-semibold text-rose-700 leading-relaxed">
                    {tx(
                      language,
                      `The Attendance Cutoff Time (${formatMinutesTo12h(cutoffMinutes)}) has passed. The QR Attendance Scanner has automatically turned OFF and is locked for today.`,
                      `হাজিরার শেষ সময় (${fmtDigits(cutoffTimeStr, 'bn')}) অতিক্রান্ত হয়েছে। QR হাজিরা স্ক্যানার স্বয়ংক্রিয়ভাবে বন্ধ ও লক করা হয়েছে।`
                    )}
                  </p>
                </div>

                {canBypassPresent ? (
                  <div className="pt-1 space-y-2">
                    <button
                      type="button"
                      onClick={() => setBypassModalOpen(true)}
                      className="min-h-[44px] px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
                    >
                      <UserCheck className="w-4 h-4" />
                      {tx(language, 'Mark Bypass Present', 'বিলম্বিত / বিশেষ উপস্থিতি দিন')}
                    </button>
                    <p className="text-[11px] font-medium text-amber-900">
                      {tx(
                        language,
                        'Admin & Headteacher only — entering a mandatory reason is required.',
                        'শুধুমাত্র অ্যাডমিন ও প্রধান শিক্ষকের জন্য — কারণ উল্লেখ করা বাধ্যতামূলক।'
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs font-semibold text-slate-600">
                    {tx(
                      language,
                      'Please contact the Admin or Headteacher for authorized Bypass Present approval.',
                      'বিশেষ উপস্থিতির অনুমোদনের জন্য অনুগ্রহ করে অ্যাডমিন বা প্রধান শিক্ষকের সাথে যোগাযোগ করুন।'
                    )}
                  </p>
                )}
                <div className="pt-2 border-t border-rose-200/80 flex flex-col sm:flex-row items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={requestingCamera}
                    onClick={() => void handleConfirmCameraPermission(true)}
                    className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs"
                  >
                    <QrCode className="w-4 h-4" />
                    {tx(language, 'Verify MarkSheet QR (Camera)', 'মার্কশিট QR যাচাই করুন (ক্যামেরা)')}
                  </button>
                  <button
                    type="button"
                    disabled={scanningGallery}
                    onClick={triggerGalleryUpload}
                    className="w-full sm:w-auto min-h-[42px] px-4 rounded-xl bg-white border border-[#CED0D4] hover:bg-[#F0F2F5] disabled:opacity-60 text-[#050505] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    {scanningGallery ? (
                      <Loader2 className="w-4 h-4 text-[#1877F2] animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4 text-[#1877F2]" />
                    )}
                    {scanningGallery
                      ? tx(language, 'Scanning Image...', 'ছবি স্ক্যান হচ্ছে...')
                      : tx(language, 'Verify MarkSheet QR Image', 'ছবি থেকে মার্কশিট যাচাই')}
                  </button>
                </div>
              </div>
            ) : !cameraActive ? (
              <div className="rounded-2xl border border-[#D8E5FA] bg-[#F4F8FF] p-5 text-center space-y-3.5">
                <div className="w-14 h-14 rounded-2xl bg-[#1877F2] text-white flex items-center justify-center mx-auto shadow-sm">
                  <Camera className="w-7 h-7" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="text-base font-extrabold text-[#050505]">
                    {tx(
                      language,
                      'Ready to Scan QR Code',
                      'QR কোড স্ক্যান করতে প্রস্তুত'
                    )}
                  </h3>
                  <p className="text-xs text-[#65676B] leading-relaxed">
                    {tx(
                      language,
                      'Tap "Open QR Scanner" to start the rear camera and scan official Council Collegiate School and College Attendance ID cards or MarkSheet Verification QR codes.',
                      'অফিসিয়াল শিক্ষার্থী ও শিক্ষক/কর্মচারী হাজিরা QR আইডি কার্ড অথবা মার্কশিট যাচাই QR কোড স্ক্যান করতে নিচের "QR স্ক্যানার চালু করুন" বাটনে ক্লিক করে ক্যামেরা চালু করুন।'
                    )}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={requestingCamera}
                    onClick={() => void handleConfirmCameraPermission()}
                    className="w-full sm:w-auto min-w-[180px] min-h-[44px] px-6 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Camera className="w-4 h-4" />
                    {requestingCamera
                      ? tx(language, 'Opening Camera...', 'ক্যামেরা চালু হচ্ছে...')
                      : tx(language, 'Open QR Scanner', 'QR স্ক্যানার চালু করুন')}
                  </button>

                  <button
                    type="button"
                    disabled={scanningGallery}
                    onClick={triggerGalleryUpload}
                    className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-white border border-[#CED0D4] hover:bg-[#F0F2F5] disabled:opacity-60 text-[#050505] text-sm font-bold inline-flex items-center justify-center gap-2"
                  >
                    {scanningGallery ? (
                      <Loader2 className="w-4 h-4 text-[#1877F2] animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4 text-[#1877F2]" />
                    )}
                    {scanningGallery
                      ? tx(language, 'Scanning QR Image...', 'QR ছবি স্ক্যান হচ্ছে...')
                      : tx(
                          language,
                          'Upload / Scan QR from Gallery Image',
                          'গ্যালারি ছবি থেকে QR স্ক্যান করুন'
                        )}
                  </button>
                </div>

                {cameraError && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-800 space-y-2.5 text-left">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                      <span className="leading-relaxed">{cameraError}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-6">
                      <button
                        type="button"
                        disabled={requestingCamera}
                        onClick={() => void handleConfirmCameraPermission(marksheetVerifyCameraMode)}
                        className="min-h-[34px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {tx(language, 'Retry Camera', 'আবার চেষ্টা করুন')}
                      </button>
                      <button
                        type="button"
                        disabled={scanningGallery}
                        onClick={triggerGalleryUpload}
                        className="min-h-[34px] px-3 rounded-lg bg-white border border-rose-300 hover:bg-rose-100 disabled:opacity-60 text-rose-800 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {tx(language, 'Upload QR from Gallery', 'গ্যালারি থেকে QR ছবি দিন')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-emerald-700 inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    {tx(
                      language,
                      'Live Camera Active — Point at a CCS&C QR Code',
                      'লাইভ ক্যামেরা চালু আছে — CCS&C QR কোডটি সামনে ধরুন'
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={scanningGallery}
                      onClick={triggerGalleryUpload}
                      className="min-h-[36px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-60 text-[#050505] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      {scanningGallery ? (
                        <Loader2 className="w-3.5 h-3.5 text-[#1877F2] animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#1877F2]" />
                      )}
                      {tx(language, 'Gallery QR', 'গ্যালারি QR')}
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <StopCircle className="w-4 h-4" />
                      {tx(language, 'Stop Camera', 'ক্যামেরা বন্ধ করুন')}
                    </button>
                  </div>
                </div>
                <div className="relative rounded-xl overflow-hidden bg-black min-h-[260px]">
                  <video
                    ref={videoRef}
                    className="w-full max-h-80 min-h-[260px] object-cover"
                    autoPlay
                    muted
                    playsInline
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-48 h-48 rounded-2xl border-2 border-white/85 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                  </div>
                  <canvas ref={canvasRef} className="hidden" />
                </div>
              </div>
            )}

            {/* Specific Validation Result Card */}
            {scanFeedback && (
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  scanFeedback.outcome === 'success'
                    ? 'bg-emerald-50 border-emerald-200'
                    : scanFeedback.outcome === 'verified_readonly'
                      ? 'bg-blue-50 border-blue-200'
                      : 'bg-rose-50 border-rose-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    {scanFeedback.outcome === 'success' ||
                    scanFeedback.outcome === 'verified_readonly' ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p
                        className={`text-sm font-extrabold ${
                          scanFeedback.outcome === 'error' ? 'text-rose-800' : 'text-emerald-900'
                        }`}
                      >
                        {language === 'bn' ? scanFeedback.headlineBn : scanFeedback.headlineEn}
                      </p>
                      {(scanFeedback.detailEn || scanFeedback.detailBn) && (
                        <p
                          className={`text-xs mt-0.5 ${
                            scanFeedback.outcome === 'error' ? 'text-rose-700' : 'text-emerald-800'
                          }`}
                        >
                          {language === 'bn' ? scanFeedback.detailBn : scanFeedback.detailEn}
                        </p>
                      )}
                    </div>
                  </div>
                  {!isTimeUpNow && (
                    <button
                      type="button"
                      onClick={() => {
                        setScanFeedback(null);
                        void handleConfirmCameraPermission();
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-white border border-[#CED0D4] hover:bg-[#F0F2F5] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {tx(language, 'Scan Next', 'পরবর্তী স্ক্যান')}
                    </button>
                  )}
                </div>

                {scanFeedback.personName && (
                  <div className="bg-white rounded-xl border border-black/5 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-[#65676B] block">
                        {tx(language, 'Name', 'নাম')}
                      </span>
                      <span className="font-bold text-[#050505]">{scanFeedback.personName}</span>
                    </div>
                    {scanFeedback.personIdOrRoll && (
                      <div>
                        <span className="text-[#65676B] block">
                          {tx(language, 'ID / Roll', 'আইডি / রোল')}
                        </span>
                        <span className="font-bold font-mono-num text-[#050505]">
                          {scanFeedback.personIdOrRoll}
                        </span>
                      </div>
                    )}
                    {scanFeedback.classOrRole && (
                      <div>
                        <span className="text-[#65676B] block">
                          {tx(language, 'Class / Role', 'শ্রেণি / পদবি')}
                        </span>
                        <span className="font-bold text-[#050505]">{scanFeedback.classOrRole}</span>
                      </div>
                    )}
                    {(scanFeedback.statusLabelEn || scanFeedback.scanTime) && (
                      <div>
                        <span className="text-[#65676B] block">
                          {tx(language, 'Status & Scan Time', 'অবস্থা ও সময়')}
                        </span>
                        <span className="font-bold text-[#050505] inline-flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[#1877F2]" />
                          {scanFeedback.statusLabelEn
                            ? `${
                                language === 'bn'
                                  ? scanFeedback.statusLabelBn
                                  : scanFeedback.statusLabelEn
                              } · `
                            : ''}
                          {scanFeedback.scanTime}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <BypassPresentModal
        open={bypassModalOpen}
        onClose={() => setBypassModalOpen(false)}
        date={getTodayISO()}
      />

      {verifiedMarksheetModal && (
        <MarksheetVerifyView
          resultId={verifiedMarksheetModal.query.resultId || verifiedMarksheetModal.query.studentId || ''}
          verifyQuery={verifiedMarksheetModal.query}
          initialRecord={verifiedMarksheetModal.initialRecord}
          language={language}
          onClose={() => setVerifiedMarksheetModal(null)}
        />
      )}
    </div>
  );
};
