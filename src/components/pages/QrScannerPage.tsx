import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  MapPin,
  QrCode,
  RefreshCw,
  ShieldAlert,
  StopCircle,
  Upload,
  UserCheck,
  Lock,
  X,
} from 'lucide-react';
import { downloadPDF } from '../../lib/universalDownload';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeRole, localizeStatus, tx } from '../../lib/i18n';
import { findLinkedUserForStaff } from '../../lib/performance';
import {
  buildStaffQrDownloadEntity,
  buildStaffQrPayload,
  buildStudentQrDownloadEntity,
  buildStudentQrPayload,
  downloadEntityQrPng,
  OFFICIAL_SCHOOL_CODE,
  parseAttendanceQrPayload,
} from '../../lib/qrDownload';
import {
  buildMarksheetRecordFromLocalQuery,
  parseMarksheetVerifyQueryFromQr,
  type MarksheetVerifyQuery,
} from '../../lib/marksheetImage';
import {
  evaluateAttendanceCutoffState,
  formatMinutesTo12h,
  formatTime12h,
  getAvatarUrl,
  getCurrentHHMM,
  getOfficialPrintableMeta,
  getTodayISO,
  isSamePhoneNumber,
  parseTimeToMinutes,
} from '../../lib/utils';
import { getLocalProfileMediaSync } from '../../lib/markSystemStorage';
import {
  formatLiveGpsActiveBn,
  formatLiveGpsActiveEn,
  normalizeCampusRadiusMeters,
  snapshotToLiveGeofenceResult,
  verifyLiveCampusGeofence,
  type LiveGeofenceCheckResult,
} from '../../lib/geofence';
import { useLiveCampusGps } from '../../lib/useLiveCampusGps';
import type { MarksheetVerificationRecord } from '../../types';
import { AttendanceSuccessModal } from '../AttendanceSuccessModal';
import { BypassPresentModal } from '../BypassPresentModal';
import { MarksheetVerifyView } from '../MarksheetVerifyView';
import { TodayHolidayBanner } from '../TodayHolidayBanner';
import { getSchoolHolidayInfoForDate } from '../../lib/governmentHolidays';

interface QrScannerPageProps {
  defaultMode?: 'generator' | 'scanner';
}

type QrRejectionCode =
  | 'MARKSHEET_QR_REJECTED'
  | 'UNRECOGNIZED_FORMAT'
  | 'SCHOOL_CODE_MISMATCH'
  | 'ID_NOT_FOUND'
  | 'ALREADY_MARKED_TODAY'
  | 'OUT_OF_RANGE'
  | 'GPS_UNAVAILABLE'
  | 'INACTIVE_ACCOUNT'
  | 'HOLIDAY_CLOSED'
  | 'TIME_UP'
  | 'OUTSIDE_ATTENDANCE_TIME'
  | 'SYSTEM_ERROR';

interface QrScanFeedback {
  outcome: 'success' | 'warning' | 'verified_readonly' | 'error';
  reasonCode?: QrRejectionCode;
  headlineEn: string;
  headlineBn: string;
  detailEn?: string;
  detailBn?: string;
  campusBadgeEn?: string;
  campusBadgeBn?: string;
  entityId?: string;
  photoUrl?: string;
  isStudentTarget?: boolean;
  personName?: string;
  personIdOrRoll?: string;
  rollOrIdValue?: string;
  classOrRole?: string;
  attendanceStatus?: 'present' | 'late';
  statusLabelEn?: string;
  statusLabelBn?: string;
  scanTime?: string;
  rawCode?: string;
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
  const [showFeedbackOverlay, setShowFeedbackOverlay] = useState(false);
  const [autoResetSeconds, setAutoResetSeconds] = useState<number | null>(null);
  const lastScanSourceRef = useRef<'camera' | 'gallery'>('camera');
  const [verifiedMarksheetModal, setVerifiedMarksheetModal] = useState<{
    query: MarksheetVerifyQuery;
    initialRecord: MarksheetVerificationRecord | null;
  } | null>(null);
  const [liveHHMM, setLiveHHMM] = useState<string>(() => getCurrentHHMM());
  const [verifyingGps, setVerifyingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<{
    state: 'idle' | 'checking' | 'inside' | 'outside' | 'unavailable';
    distanceMeters?: number;
    shortReasonEn?: string;
    shortReasonBn?: string;
    detailEn?: string;
    detailBn?: string;
  }>({ state: 'idle' });

  useEffect(() => {
    const interval = window.setInterval(() => {
      setLiveHHMM(getCurrentHHMM());
    }, 10000);
    return () => window.clearInterval(interval);
  }, []);

  const officialSchoolCode =
    String(settings.schoolCode || OFFICIAL_SCHOOL_CODE).trim() || OFFICIAL_SCHOOL_CODE;
  const geofenceRadius = normalizeCampusRadiusMeters(settings.geofenceRadiusMeters);
  const cutoffState = evaluateAttendanceCutoffState(settings, liveHHMM);
  const cutoffEnabled = cutoffState.cutoffEnabled;
  const cutoffTimeStr = cutoffState.cutoffTimeStr;
  const lateThresholdStr = cutoffState.lateTimeStr;
  const cutoffMinutes = cutoffState.cutoffMin;
  const lateThresholdMinutes = cutoffState.lateMin;
  const liveNowMinutes = cutoffState.nowMin;
  const todayHolidayInfo = getSchoolHolidayInfoForDate(getTodayISO(), settings);
  const isTimeUpNow = cutoffState.isPastCutoff && !todayHolidayInfo.isHoliday;

  const { snapshot: liveGps, retryWatch: retryLiveGps } = useLiveCampusGps({
    enabled: mode === 'scanner' && !isStudent,
    schoolLat: settings.schoolLat,
    schoolLng: settings.schoolLng,
    allowedRadiusMeters: geofenceRadius,
  });

  useEffect(() => {
    if (mode !== 'scanner' || isStudent) {
      setGpsStatus({ state: 'idle' });
      return;
    }
    setGpsStatus({
      state: liveGps.state,
      distanceMeters: liveGps.distanceMeters,
      shortReasonEn: liveGps.shortReasonEn,
      shortReasonBn: liveGps.shortReasonBn,
      detailEn: liveGps.detailEn,
      detailBn: liveGps.detailBn,
    });
  }, [liveGps, mode, isStudent]);

  const probeCampusGeofence = async (forceFresh = false): Promise<LiveGeofenceCheckResult> => {
    if (!forceFresh) {
      const freshLiveGeo = snapshotToLiveGeofenceResult(liveGps);
      if (freshLiveGeo && freshLiveGeo.ok) {
        setGpsStatus({
          state: 'inside',
          distanceMeters: freshLiveGeo.distanceMeters,
          shortReasonEn: formatLiveGpsActiveEn(freshLiveGeo.distanceMeters),
          shortReasonBn: formatLiveGpsActiveBn(freshLiveGeo.distanceMeters),
        });
        return freshLiveGeo;
      }
    } else {
      retryLiveGps();
    }

    setVerifyingGps(true);
    setGpsStatus({ state: 'checking' });
    try {
      const result = await verifyLiveCampusGeofence(
        settings.schoolLat,
        settings.schoolLng,
        geofenceRadius
      );
      if (result.ok) {
        setGpsStatus({
          state: 'inside',
          distanceMeters: result.distanceMeters,
          shortReasonEn: formatLiveGpsActiveEn(result.distanceMeters),
          shortReasonBn: formatLiveGpsActiveBn(result.distanceMeters),
        });
      } else if (result.reason === 'OUTSIDE_CAMPUS') {
        setGpsStatus({
          state: 'outside',
          distanceMeters: result.distanceMeters,
          shortReasonEn: result.shortReasonEn,
          shortReasonBn: result.shortReasonBn,
          detailEn: result.detailEn,
          detailBn: result.detailBn,
        });
      } else {
        setGpsStatus({
          state: 'unavailable',
          shortReasonEn: result.shortReasonEn,
          shortReasonBn: result.shortReasonBn,
          detailEn: result.detailEn,
          detailBn: result.detailBn,
        });
      }
      return result;
    } finally {
      setVerifyingGps(false);
    }
  };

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
    ? buildStudentQrPayload(selectedStudent, officialSchoolCode)
    : selectedStaff
      ? buildStaffQrPayload(selectedStaff, officialSchoolCode)
      : JSON.stringify({ id: 'PORTAL', type: 'student', schoolCode: officialSchoolCode });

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
            lastScanSourceRef.current = 'camera';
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

  // Clean auto-reset countdown for error / read-only overlays (success uses AttendanceSuccessModal's 4s timer)
  useEffect(() => {
    if (
      !showFeedbackOverlay ||
      !scanFeedback ||
      verifiedMarksheetModal ||
      scanFeedback.outcome === 'success'
    ) {
      setAutoResetSeconds(null);
      return;
    }
    const initialSec = scanFeedback.outcome === 'error' ? 7 : 5;
    setAutoResetSeconds(initialSec);
    const timer = window.setInterval(() => {
      setAutoResetSeconds((prev) => {
        if (prev === null || prev <= 1) {
          window.clearInterval(timer);
          setShowFeedbackOverlay(false);
          processingScanRef.current = false;
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [showFeedbackOverlay, scanFeedback, verifiedMarksheetModal]);

  const presentScanFeedback = (feedback: QrScanFeedback, openOverlay = true) => {
    setScanFeedback(feedback);
    setShowFeedbackOverlay(openOverlay);
    processingScanRef.current = false;
  };

  /**
   * Complete QR Attendance Scan Handler:
   * 1. Parse JSON / official CCS ID QR format & verify schoolCode ("491957") + id
   * 2. Verify daily cutoff time strictly (Bangladesh timezone, never before Start Time)
   * 3. Verify campus geofence range dynamically (default 100m, editable by Headteacher/Admin in Settings)
   * 4. Verify member exists in students/staff database & account is active
   * 5. Prevent duplicate attendance for today (YYYY-MM-DD Bangladesh date)
   * 6. Record deterministic attendance & display clear green Attendance Successful card/toast
   */
  const validateAndProcessQr = async (rawInput: string) => {
    const raw = rawInput.trim();
    const today = getTodayISO();
    const nowHHMM = getCurrentHHMM();
    const nowTimeDisplayEn = formatTime12h(nowHHMM, 'en');
    const nowTimeDisplayBn = formatTime12h(nowHHMM, 'bn');
    const nowTimeDisplay = language === 'bn' ? nowTimeDisplayBn : nowTimeDisplayEn;
    const liveEval = evaluateAttendanceCutoffState(settings, nowHHMM);
    const liveHolidayInfo = getSchoolHolidayInfoForDate(today, settings);
    const isPastCutoffToday = liveEval.isPastCutoff && !liveHolidayInfo.isHoliday;
    const cutoffDisplayEn = formatMinutesTo12h(liveEval.cutoffMin, 'en');
    const cutoffDisplayBn = formatMinutesTo12h(liveEval.cutoffMin, 'bn');

    try {
      // 0. Official MarkSheet QR Code — open verified visual MarkSheet preview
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
        presentScanFeedback(
          {
            outcome: 'verified_readonly',
            headlineEn: 'Official MarkSheet Verified Successfully',
            headlineBn: 'অফিসিয়াল মার্কশিট সফলভাবে যাচাই হয়েছে',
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
          },
          false
        );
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

      // If opened after cutoff strictly for MarkSheet verification, block attendance IDs
      if (isPastCutoffToday && marksheetVerifyCameraMode) {
        setMarksheetVerifyCameraMode(false);
        const msgEn = `Outside School Geofence / Cutoff Time Passed: QR Scanner is locked after ${cutoffDisplayEn}.`;
        const msgBn = `সময় শেষ: ${cutoffDisplayBn}-এর পর QR স্ক্যানার লক করা হয়েছে। বিশেষ উপস্থিতির জন্য অ্যাডমিন বা প্রধান শিক্ষকের সাথে যোগাযোগ করুন।`;
        presentScanFeedback({
          outcome: 'error',
          reasonCode: 'TIME_UP',
          headlineEn: msgEn,
          headlineBn: msgBn,
          detailEn: 'Please scan an official MarkSheet QR code to verify results, or contact Admin/Headteacher for Bypass.',
          detailBn: 'ফলাফল যাচাই করতে অফিসিয়াল মার্কশিট QR কোড স্ক্যান করুন অথবা বিশেষ উপস্থিতির জন্য অ্যাডমিন/প্রধান শিক্ষকের সাথে যোগাযোগ করুন।',
          rawCode: raw,
          scanTime: nowTimeDisplay,
        });
        pushToast('error', tx(language, msgEn, msgBn));
        return;
      }

      // 1. Parse QR Data & Verify Format + School Code ("491957")
      const parsedQr = parseAttendanceQrPayload(raw, officialSchoolCode);
      if (!parsedQr.ok) {
        const invalidEn =
          'Invalid QR Code: This QR code does not belong to Council Collegiate School and College.';
        const invalidBn =
          'অবৈধ QR কোড: এই QR কোডটি কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজের নয়।';
        presentScanFeedback({
          outcome: 'error',
          reasonCode:
            parsedQr.reason === 'SCHOOL_CODE_MISMATCH'
              ? 'SCHOOL_CODE_MISMATCH'
              : 'UNRECOGNIZED_FORMAT',
          headlineEn: invalidEn,
          headlineBn: invalidBn,
          detailEn:
            parsedQr.reason === 'SCHOOL_CODE_MISMATCH'
              ? `Expected School Code: ${officialSchoolCode}. Please scan an official Council Collegiate School and College ID card.`
              : 'Please scan an official Council Collegiate School and College Student/Teacher ID Card or MarkSheet QR code.',
          detailBn:
            parsedQr.reason === 'SCHOOL_CODE_MISMATCH'
              ? `প্রত্যাশিত স্কুল কোড: ${fmtDigits(officialSchoolCode, 'bn')}। অনুগ্রহ করে কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজের অফিসিয়াল আইডি কার্ড স্ক্যান করুন।`
              : 'অনুগ্রহ করে শিক্ষার্থী অথবা শিক্ষক/কর্মচারীর সঠিক অফিসিয়াল আইডি কার্ড বা মার্কশিটের QR কোড স্ক্যান করুন।',
          rawCode: raw,
          scanTime: nowTimeDisplay,
        });
        pushToast('error', tx(language, invalidEn, invalidBn));
        return;
      }

      const parsedId = parsedQr.id;

      // 1.5. Scheduled Government / School Holiday Check
      if (liveHolidayInfo.isHoliday) {
        const holidayTitleEn = liveHolidayInfo.holidayTitle || 'Scheduled Government / School Holiday';
        const holidayTitleBn =
          liveHolidayInfo.holidayTitleBn || liveHolidayInfo.holidayTitle || 'নির্ধারিত সরকারি / বিদ্যালয় ছুটি';
        const holEn = 'Today is a Scheduled Government / School Holiday.';
        const holBn = 'আজ নির্ধারিত সরকারি / বিদ্যালয় ছুটি।';
        presentScanFeedback({
          outcome: 'error',
          reasonCode: 'HOLIDAY_CLOSED',
          headlineEn: holEn,
          headlineBn: holBn,
          detailEn: `${holidayTitleEn} (${today}) — Daily QR attendance is closed on holidays.`,
          detailBn: `${holidayTitleBn} (${fmtDigits(today, 'bn')}) — ছুটির দিনে দৈনিক QR হাজিরা বন্ধ থাকে।`,
          rawCode: raw,
          scanTime: nowTimeDisplay,
        });
        pushToast('error', tx(language, holEn, holBn));
        return;
      }

      // 2. Strict Attendance Cutoff Time Check (Bangladesh time, never before Start Time, suspended on holidays)
      if (isPastCutoffToday) {
        const msgEn = `Cutoff Time Passed: Daily attendance closed at ${cutoffDisplayEn}.`;
        const msgBn = `হাজিরার শেষ সময় অতিক্রান্ত: ${cutoffDisplayBn}-এর পর QR স্ক্যানার লক করা হয়েছে।`;
        presentScanFeedback({
          outcome: 'error',
          reasonCode: 'TIME_UP',
          headlineEn: msgEn,
          headlineBn: msgBn,
          detailEn: `Current Bangladesh time: ${nowTimeDisplayEn} · Cutoff: ${cutoffDisplayEn}. Contact Admin/Headteacher for Bypass.`,
          detailBn: `বর্তমান সময়: ${nowTimeDisplayBn} · শেষ সময়: ${cutoffDisplayBn}। বিশেষ উপস্থিতির জন্য অ্যাডমিন বা প্রধান শিক্ষকের সাথে যোগাযোগ করুন।`,
          rawCode: raw,
          scanTime: nowTimeDisplay,
        });
        pushToast('error', tx(language, msgEn, msgBn));
        return;
      }

      // 3. Strict Live High-Accuracy Campus Geofence Check (NEVER bypasses if GPS is off/denied or outside radius)
      const geoCheck = await probeCampusGeofence();
      if (!geoCheck.ok) {
        const isOutside = geoCheck.reason === 'OUTSIDE_CAMPUS';
        presentScanFeedback({
          outcome: 'error',
          reasonCode: isOutside ? 'OUT_OF_RANGE' : 'GPS_UNAVAILABLE',
          headlineEn: geoCheck.headlineEn,
          headlineBn: geoCheck.headlineBn,
          detailEn: geoCheck.detailEn,
          detailBn: geoCheck.detailBn,
          rawCode: raw,
          scanTime: nowTimeDisplay,
        });
        pushToast('error', language === 'bn' ? geoCheck.detailBn : geoCheck.detailEn);
        return;
      }

      // 4. Database Lookup (Students & Teachers/Staff)
      const findMatchingStudent = () =>
        students.find(
          (s) =>
            s.id === parsedId ||
            (s.qrCodeValue && s.qrCodeValue.trim() === raw) ||
            buildStudentQrPayload(s, officialSchoolCode) === raw
        );
      const findMatchingStaff = () =>
        staff.find(
          (m) =>
            m.id === parsedId ||
            (m.qrCodeValue && m.qrCodeValue.trim() === raw) ||
            buildStaffQrPayload(m, officialSchoolCode) === raw
        );

      const matchedStudent =
        parsedQr.type === 'staff' ? undefined : findMatchingStudent();
      const matchedStaff =
        parsedQr.type === 'student'
          ? undefined
          : !matchedStudent
            ? findMatchingStaff()
            : undefined;

      if (!matchedStudent && !matchedStaff) {
        const notFoundEn = 'Student / Teacher Account Not Found in System.';
        const notFoundBn = 'সিস্টেমে শিক্ষার্থী / শিক্ষকের অ্যাকাউন্ট পাওয়া যায়নি।';
        presentScanFeedback({
          outcome: 'error',
          reasonCode: 'ID_NOT_FOUND',
          headlineEn: notFoundEn,
          headlineBn: notFoundBn,
          detailEn: `Scanned ID "${parsedId}" did not match any registered student or teacher/staff account.`,
          detailBn: `স্ক্যান করা আইডি "${parsedId}"-এর সাথে ডাটাবেজে কোনো শিক্ষার্থী বা শিক্ষক/কর্মচারীর অ্যাকাউন্ট পাওয়া যায়নি।`,
          rawCode: raw,
          scanTime: nowTimeDisplay,
        });
        pushToast('error', tx(language, notFoundEn, notFoundBn));
        return;
      }

      const lateMin = liveEval.lateMin;
      const nowMin = parseTimeToMinutes(nowHHMM) ?? liveEval.nowMin;
      const lateDisplayEn = formatMinutesTo12h(lateMin, 'en');
      const lateDisplayBn = formatMinutesTo12h(lateMin, 'bn');

      // ======================================================================
      // STUDENT ATTENDANCE BRANCH
      // ======================================================================
      if (matchedStudent) {
        const displayName =
          language === 'bn'
            ? matchedStudent.fullNameBn || matchedStudent.fullName
            : matchedStudent.fullName;
        const classLabel = `${localizeClassName(matchedStudent.className, language)}${
          matchedStudent.section ? ` (${matchedStudent.section})` : ''
        }`;
        const idOrRollLabel = `ID: ${matchedStudent.id} · ${tx(language, 'Roll', 'রোল')} ${fmtDigits(
          matchedStudent.rollNumber,
          language
        )}`;

        // Account status guard — strictly match ONLY this student's 1:1 login account by studentId (NEVER by shared guardian phone!)
        const expectedStudentUid = `usr_stu_${String(matchedStudent.id || '')
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 64)}`;
        const linkedAccount = users.find(
          (u) =>
            u.role === 'student' &&
            (u.linkedStudentId === matchedStudent.id ||
              u.uid === expectedStudentUid ||
              u.id === expectedStudentUid)
        );
        if (
          matchedStudent.status === 'left' ||
          matchedStudent.status === 'alumni' ||
          (linkedAccount && linkedAccount.status !== 'approved')
        ) {
          const isLeft = matchedStudent.status === 'left';
          presentScanFeedback({
            outcome: 'error',
            reasonCode: 'INACTIVE_ACCOUNT',
            headlineEn: isLeft ? 'Left School / Archived Student Account.' : 'Inactive / Suspended Student Account.',
            headlineBn: isLeft ? 'স্কুল ত্যাগ (Left / Archived) শিক্ষার্থী অ্যাকাউন্ট।' : 'অ্যাকাউন্টটি নিষ্ক্রিয় অবস্থায় আছে।',
            detailEn: isLeft
              ? `${matchedStudent.fullName} has been marked as Left School and cannot record daily QR attendance.`
              : `${matchedStudent.fullName}'s student profile is currently inactive or graduated and cannot record daily attendance.`,
            detailBn: isLeft
              ? `${displayName}-কে স্কুল ত্যাগ (Left) হিসেবে সংরক্ষণ করা হয়েছে এবং দৈনিক QR হাজিরা গ্রহণযোগ্য নয়।`
              : `${displayName}-এর শিক্ষার্থী অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয় বা প্রাক্তন অবস্থায় রয়েছে।`,
            personName: displayName,
            personIdOrRoll: idOrRollLabel,
            classOrRole: classLabel,
            scanTime: nowTimeDisplay,
          });
          pushToast(
            'error',
            tx(
              language,
              isLeft ? 'Left School / Archived Student' : 'Inactive / Suspended Account',
              isLeft ? 'স্কুল ত্যাগ (Left) শিক্ষার্থী' : 'অ্যাকাউন্টটি নিষ্ক্রিয় অবস্থায় আছে'
            )
          );
          return;
        }

        // 5. Already Marked Today Check (Bangladesh YYYY-MM-DD)
        const existingToday = attendance.find(
          (a) =>
            a.date === today &&
            a.targetType === 'student' &&
            a.targetId === matchedStudent.id &&
            (a.status === 'present' || a.status === 'late')
        );
        if (existingToday) {
          const recordedTimeEn = existingToday.inTime
            ? formatTime12h(existingToday.inTime, 'en')
            : nowTimeDisplayEn;
          const recordedTimeBn = existingToday.inTime
            ? formatTime12h(existingToday.inTime, 'bn')
            : nowTimeDisplayBn;
          const dupEn = 'Duplicate Scan: Attendance already recorded for today.';
          const dupBn = 'ডুপ্লিকেট স্ক্যান: আজকের হাজিরা ইতিমধ্যে সংরক্ষিত হয়েছে।';
          presentScanFeedback({
            outcome: 'error',
            reasonCode: 'ALREADY_MARKED_TODAY',
            headlineEn: dupEn,
            headlineBn: dupBn,
            detailEn: `${matchedStudent.fullName} · Recorded at ${recordedTimeEn} (${localizeStatus(existingToday.status, 'en')}) · Date: ${today}`,
            detailBn: `${displayName} · সময়: ${recordedTimeBn} (${localizeStatus(existingToday.status, 'bn')}) · তারিখ: ${fmtDigits(today, 'bn')}`,
            personName: displayName,
            personIdOrRoll: idOrRollLabel,
            classOrRole: classLabel,
            statusLabelEn: localizeStatus(existingToday.status, 'en'),
            statusLabelBn: localizeStatus(existingToday.status, 'bn'),
            scanTime: language === 'bn' ? recordedTimeBn : recordedTimeEn,
          });
          pushToast('error', tx(language, dupEn, dupBn));
          return;
        }

        if (!canMarkAttendance) {
          presentScanFeedback({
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

        // 6. Save Student Attendance (deterministic YYYY-MM-DD_MemberID with live verified campus GPS)
        const markStatus: 'present' | 'late' = nowMin > lateMin ? 'late' : 'present';
        await markStudentAttendance(matchedStudent, today, markStatus, {
          lat: geoCheck.lat,
          lng: geoCheck.lng,
          distanceMeters: geoCheck.distanceMeters,
          withinGeofence: true,
        });
        const statusWordEn = markStatus === 'late' ? 'Late' : 'Present';
        const statusWordBn = markStatus === 'late' ? 'বিলম্ব (উপস্থিত)' : 'উপস্থিত';
        const studentClassAndSection = `${localizeClassName(matchedStudent.className, language)} · ${tx(language, 'Section', 'শাখা')} ${matchedStudent.section || 'A'}`;
        const studentRollFormatted = fmtDigits(matchedStudent.rollNumber, language);
        const studentPhoto = getAvatarUrl(matchedStudent, getLocalProfileMediaSync());
        presentScanFeedback({
          outcome: 'success',
          headlineEn: 'SUCCESSFUL',
          headlineBn: 'সফল হয়েছে',
          detailEn:
            markStatus === 'late'
              ? `${matchedStudent.fullName} · ${studentClassAndSection} · Marked Late at ${nowTimeDisplayEn} (after ${lateDisplayEn}) · ${geoCheck.badgeEn}.`
              : `${matchedStudent.fullName} · ${studentClassAndSection} · Marked Present on time at ${nowTimeDisplayEn} · ${geoCheck.badgeEn}.`,
          detailBn:
            markStatus === 'late'
              ? `${displayName} · ${studentClassAndSection} · ${nowTimeDisplayBn} সময়ে বিলম্ব হিসেবে সংরক্ষিত হয়েছে (${lateDisplayBn}-এর পরে) · ${geoCheck.badgeBn}।`
              : `${displayName} · ${studentClassAndSection} · ${nowTimeDisplayBn} সময়ে সঠিক সময়ে উপস্থিত হিসেবে সংরক্ষিত হয়েছে · ${geoCheck.badgeBn}।`,
          campusBadgeEn: geoCheck.badgeEn,
          campusBadgeBn: geoCheck.badgeBn,
          entityId: matchedStudent.id,
          photoUrl: studentPhoto,
          isStudentTarget: true,
          personName: displayName,
          personIdOrRoll: idOrRollLabel,
          rollOrIdValue: studentRollFormatted,
          classOrRole: studentClassAndSection,
          attendanceStatus: markStatus,
          statusLabelEn: statusWordEn,
          statusLabelBn: statusWordBn,
          scanTime: nowTimeDisplay,
        });
        return;
      }

      // ======================================================================
      // TEACHER / STAFF ATTENDANCE BRANCH
      // ======================================================================
      if (matchedStaff) {
        const staffName =
          language === 'bn'
            ? matchedStaff.fullNameBn || matchedStaff.fullName
            : matchedStaff.fullName;
        const roleLabel = localizeRole(matchedStaff.roleType, language);
        const staffIdLabel = `ID: ${matchedStaff.id}`;

        const linkedStaffUser = findLinkedUserForStaff(matchedStaff, users);
        if (
          matchedStaff.status === 'inactive' ||
          (linkedStaffUser && linkedStaffUser.status !== 'approved')
        ) {
          presentScanFeedback({
            outcome: 'error',
            reasonCode: 'INACTIVE_ACCOUNT',
            headlineEn: 'Inactive / Suspended Teacher or Staff Account.',
            headlineBn: 'শিক্ষক / কর্মচারীর অ্যাকাউন্টটি নিষ্ক্রিয় অবস্থায় আছে।',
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

        // 5. Already Marked Today Check (Bangladesh YYYY-MM-DD)
        const existingStaffToday = attendance.find(
          (a) =>
            a.date === today &&
            a.targetType === 'staff' &&
            (a.targetId === matchedStaff.id ||
              (linkedStaffUser && a.targetId === linkedStaffUser.uid)) &&
            (a.status === 'present' || a.status === 'late')
        );
        if (existingStaffToday) {
          const recordedTimeEn = existingStaffToday.inTime
            ? formatTime12h(existingStaffToday.inTime, 'en')
            : nowTimeDisplayEn;
          const recordedTimeBn = existingStaffToday.inTime
            ? formatTime12h(existingStaffToday.inTime, 'bn')
            : nowTimeDisplayBn;
          const dupEn = 'Duplicate Scan: Attendance already recorded for today.';
          const dupBn = 'ডুপ্লিকেট স্ক্যান: আজকের হাজিরা ইতিমধ্যে সংরক্ষিত হয়েছে।';
          presentScanFeedback({
            outcome: 'error',
            reasonCode: 'ALREADY_MARKED_TODAY',
            headlineEn: dupEn,
            headlineBn: dupBn,
            detailEn: `${matchedStaff.fullName} · Recorded at ${recordedTimeEn} (${localizeStatus(existingStaffToday.status, 'en')}) · Date: ${today}`,
            detailBn: `${staffName} · সময়: ${recordedTimeBn} (${localizeStatus(existingStaffToday.status, 'bn')}) · তারিখ: ${fmtDigits(today, 'bn')}`,
            personName: staffName,
            personIdOrRoll: staffIdLabel,
            classOrRole: roleLabel,
            statusLabelEn: localizeStatus(existingStaffToday.status, 'en'),
            statusLabelBn: localizeStatus(existingStaffToday.status, 'bn'),
            scanTime: language === 'bn' ? recordedTimeBn : recordedTimeEn,
          });
          pushToast('error', tx(language, dupEn, dupBn));
          return;
        }

        if (!canMarkAttendance) {
          presentScanFeedback({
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

        // 6. Save Staff Attendance (deterministic YYYY-MM-DD_MemberID with live verified campus GPS)
        const staffStatus: 'present' | 'late' = nowMin > lateMin ? 'late' : 'present';
        await markStaffCheckIn(
          matchedStaff.id,
          matchedStaff.fullName,
          matchedStaff.roleType,
          geoCheck.lat,
          geoCheck.lng,
          geoCheck.distanceMeters,
          true
        );
        const statusWordEn = staffStatus === 'late' ? 'Late' : 'Present';
        const statusWordBn = staffStatus === 'late' ? 'বিলম্ব (উপস্থিত)' : 'উপস্থিত';
        const staffPhoto = getAvatarUrl(matchedStaff, getLocalProfileMediaSync());
        presentScanFeedback({
          outcome: 'success',
          headlineEn: 'SUCCESSFUL',
          headlineBn: 'সফল হয়েছে',
          detailEn:
            staffStatus === 'late'
              ? `${matchedStaff.fullName} · ${roleLabel} · Marked Late at ${nowTimeDisplayEn} (after ${lateDisplayEn}) · ${geoCheck.badgeEn}.`
              : `${matchedStaff.fullName} · ${roleLabel} · Marked Present on time at ${nowTimeDisplayEn} · ${geoCheck.badgeEn}.`,
          detailBn:
            staffStatus === 'late'
              ? `${staffName} · ${roleLabel} · ${nowTimeDisplayBn} সময়ে বিলম্ব হিসেবে সংরক্ষিত হয়েছে (${lateDisplayBn}-এর পরে) · ${geoCheck.badgeBn}।`
              : `${staffName} · ${roleLabel} · ${nowTimeDisplayBn} সময়ে সঠিক সময়ে উপস্থিত হিসেবে সংরক্ষিত হয়েছে · ${geoCheck.badgeBn}।`,
          campusBadgeEn: geoCheck.badgeEn,
          campusBadgeBn: geoCheck.badgeBn,
          entityId: matchedStaff.id,
          photoUrl: staffPhoto,
          isStudentTarget: false,
          personName: staffName,
          personIdOrRoll: staffIdLabel,
          rollOrIdValue: matchedStaff.id,
          classOrRole: roleLabel,
          attendanceStatus: staffStatus,
          statusLabelEn: statusWordEn,
          statusLabelBn: statusWordBn,
          scanTime: nowTimeDisplay,
        });
      }
    } catch (err) {
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : 'System Error: Please check your GPS location and internet connection and try again.';
      const isGeofenceReject = /outside school campus|location|gps/i.test(errMsg);
      presentScanFeedback({
        outcome: 'error',
        reasonCode: isGeofenceReject ? 'OUT_OF_RANGE' : 'SYSTEM_ERROR',
        headlineEn: isGeofenceReject
          ? 'Outside School Campus'
          : 'Attendance Failed',
        headlineBn: isGeofenceReject
          ? 'বিদ্যালয় ক্যাম্পাসের বাইরে'
          : 'হাজিরা সংরক্ষণ ব্যর্থ হয়েছে',
        detailEn: errMsg,
        detailBn: errMsg,
        rawCode: raw,
        scanTime: nowTimeDisplay,
      });
      pushToast('error', errMsg);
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
    setShowFeedbackOverlay(false);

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
    lastScanSourceRef.current = 'gallery';
    setScanFeedback(null);
    setShowFeedbackOverlay(false);
    setScanningGallery(true);

    const showUnreadableError = () => {
      setScanningGallery(false);
      presentScanFeedback({
        outcome: 'error',
        reasonCode: 'UNRECOGNIZED_FORMAT',
        headlineEn: 'Invalid QR Code: No readable QR code found in the selected image.',
        headlineBn: 'অবৈধ QR কোড: নির্বাচিত ছবিতে কোনো পাঠযোগ্য QR কোড পাওয়া যায়নি।',
        detailEn:
          'Could not detect a clear QR code in the selected image. Please choose a sharper photo of an official Council Collegiate School and College ID Card or MarkSheet QR code.',
        detailBn:
          'নির্বাচিত ছবিতে স্পষ্ট কোনো QR কোড শনাক্ত করা যায়নি। অনুগ্রহ করে আইডি কার্ড বা মার্কশিটের QR কোডের আরও স্পষ্ট ছবি নির্বাচন করুন।',
        scanTime: formatTime12h(getCurrentHHMM(), language),
      });
      pushToast(
        'error',
        tx(
          language,
          'Invalid QR Code: No readable QR code found in the uploaded image',
          'অবৈধ QR কোড: আপলোড করা ছবিতে কোনো পাঠযোগ্য QR কোড পাওয়া যায়নি'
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
        ? buildStudentQrDownloadEntity(selectedStudent, officialSchoolCode)
        : buildStaffQrDownloadEntity(selectedStaff!, officialSchoolCode);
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
    <div className="space-y-4 pb-28">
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
                          {localizeRole(m.roleType, language)})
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
                disabled={!selectedStudent && !selectedStaff}
                onClick={async () => {
                  try {
                    const person = entityKind === 'student' ? selectedStudent : selectedStaff;
                    const safeName = (person?.fullName || 'ID_Card').replace(/[^a-zA-Z0-9._-]+/g, '_');
                    const outcome = await downloadPDF(
                      'smart-qr-id-card-area',
                      `Smart_ID_Card_${safeName}.pdf`,
                      {
                        orientation: 'portrait',
                        marginMm: 22,
                        minCaptureWidth: 400,
                        multiPage: false,
                        dialogTitle: 'Open or Save Smart ID Card PDF',
                      }
                    );
                    if (outcome !== 'cancelled') {
                      pushToast(
                        'success',
                        tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
                      );
                    }
                  } catch {
                    pushToast(
                      'error',
                      tx(language, 'Could not generate ID Card PDF.', 'আইডি কার্ড PDF তৈরি করা যায়নি।')
                    );
                  }
                }}
                className="flex-1 sm:flex-none min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                {tx(language, 'Download ID Card (PDF)', 'আইডি কার্ড PDF ডাউনলোড')}
              </button>
            </div>
          </div>

          {/* Printable Smart ID Card */}
          <div className="flex justify-center">
            <div
              id="smart-qr-id-card-area"
              className="w-full max-w-[350px] bg-white rounded-2xl border-2 border-[#0B3B8C] overflow-hidden shadow-md"
            >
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
                      {localizeRole(selectedStaff.roleType, language)}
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
                  {fmtDigits(settings.schoolCode || '491957', language)}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Live Camera Permission Prompt + Scanner + Cutoff Time Lock */
        <div className="space-y-4">
          {todayHolidayInfo.isHoliday && <TodayHolidayBanner compact />}
          {/* Active Attendance Cutoff Time & Campus Geofence Status Banner */}
          <div
            className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-2.5 flex-wrap ${
              isTimeUpNow
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : todayHolidayInfo.isHoliday
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {isTimeUpNow ? (
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
              ) : (
                <Clock className={`w-5 h-5 shrink-0 ${todayHolidayInfo.isHoliday ? 'text-amber-700' : 'text-emerald-600'}`} />
              )}
              <div>
                <p className="text-xs font-extrabold">
                  {isTimeUpNow
                    ? tx(
                        language,
                        'Auto-Locked — Cutoff Time Passed',
                        'স্বয়ংক্রিয় লক — হাজিরার শেষ সময় অতিক্রান্ত'
                      )
                    : todayHolidayInfo.isHoliday
                      ? tx(
                          language,
                          `Holiday: ${todayHolidayInfo.holidayTitle || 'School Holiday'} — Cutoff & Auto-Absence Suspended`,
                          `ছুটি: ${todayHolidayInfo.holidayTitleBn || todayHolidayInfo.holidayTitle || 'বিদ্যালয় ছুটি'} — কাট-অফ ও অটো-অনুপস্থিতি বন্ধ`
                        )
                      : cutoffEnabled
                        ? tx(
                            language,
                            'Scanner Active — QR Attendance Open',
                            'স্ক্যানার চালু — QR হাজিরা উন্মুক্ত আছে'
                          )
                      : tx(
                          language,
                          'Scanner Active — Cutoff Lock Disabled',
                          'স্ক্যানার চালু — সময়সীমা লক নিষ্ক্রিয়'
                        )}
                </p>
                <p className="text-[11px] opacity-90 font-mono tabular-nums">
                  {cutoffEnabled
                    ? tx(
                        language,
                        `On Time ≤ ${formatMinutesTo12h(lateThresholdMinutes, 'en')} · Cutoff: ${formatMinutesTo12h(cutoffMinutes, 'en')} · Now: ${formatMinutesTo12h(liveNowMinutes, 'en')} · Geofence: ${geofenceRadius}m`,
                        `সঠিক সময় ≤ ${formatMinutesTo12h(lateThresholdMinutes, 'bn')} · শেষ সময়: ${formatMinutesTo12h(cutoffMinutes, 'bn')} · এখন: ${formatMinutesTo12h(liveNowMinutes, 'bn')} · জিওফেন্স: ${fmtDigits(geofenceRadius, 'bn')} মি.`
                      )
                    : tx(
                        language,
                        `On Time ≤ ${formatMinutesTo12h(lateThresholdMinutes, 'en')} · Geofence: ${geofenceRadius}m`,
                        `সঠিক সময় ≤ ${formatMinutesTo12h(lateThresholdMinutes, 'bn')} · জিওফেন্স: ${fmtDigits(geofenceRadius, 'bn')} মি.`
                      )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                disabled={verifyingGps}
                onClick={() => void probeCampusGeofence(true)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  gpsStatus.state === 'outside' || gpsStatus.state === 'unavailable'
                    ? 'bg-rose-100 border-rose-300 text-rose-800'
                    : gpsStatus.state === 'inside'
                      ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                      : 'bg-white/90 border-emerald-300 text-emerald-800 hover:bg-white'
                }`}
              >
                {verifyingGps || gpsStatus.state === 'checking' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : gpsStatus.state === 'inside' ? (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                ) : (
                  <MapPin className="w-3.5 h-3.5" />
                )}
                {verifyingGps || gpsStatus.state === 'checking'
                  ? tx(language, 'Locking Live GPS...', 'লাইভ GPS সংযুক্ত হচ্ছে...')
                  : gpsStatus.state === 'inside'
                    ? language === 'bn'
                      ? formatLiveGpsActiveBn(gpsStatus.distanceMeters ?? 0)
                      : formatLiveGpsActiveEn(gpsStatus.distanceMeters ?? 0)
                    : gpsStatus.state === 'outside'
                      ? tx(
                          language,
                          gpsStatus.shortReasonEn || `Outside Campus (${gpsStatus.distanceMeters ?? 0}m away)`,
                          gpsStatus.shortReasonBn ||
                            `ক্যাম্পাসের বাইরে (${fmtDigits(gpsStatus.distanceMeters ?? 0, 'bn')} মি. দূরে)`
                        )
                      : gpsStatus.state === 'unavailable'
                        ? tx(
                            language,
                            `${gpsStatus.shortReasonEn || 'GPS Off'} · Retry`,
                            `${gpsStatus.shortReasonBn || 'GPS বন্ধ'} · আবার চেষ্টা`
                          )
                        : tx(language, 'Check Campus GPS', 'ক্যাম্পাস GPS দেখুন')}
              </button>
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold font-mono tabular-nums whitespace-nowrap ${
                  isTimeUpNow ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                }`}
              >
                {isTimeUpNow
                  ? tx(language, 'Auto-Locked', 'স্বয়ংক্রিয় লক')
                  : tx(language, 'Scanner Active', 'স্ক্যানার চালু')}
              </span>
            </div>
          </div>

          {verifyingGps && (
            <div className="rounded-2xl border border-[#D8E5FA] bg-[#E7F3FF] px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-[#1877F2]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>
                {tx(
                  language,
                  'Checking GPS... Verifying live location against Council Collegiate School and College campus boundary...',
                  'GPS যাচাই হচ্ছে... কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ ক্যাম্পাস সীমার সাথে আপনার লাইভ অবস্থান মিলিয়ে দেখা হচ্ছে...'
                )}
              </span>
            </div>
          )}

          {!verifyingGps && (gpsStatus.state === 'outside' || gpsStatus.state === 'unavailable') && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-2.5 min-w-0 flex-1 text-rose-800">
                <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold">
                    {tx(
                      language,
                      gpsStatus.shortReasonEn || 'Device GPS is turned off',
                      gpsStatus.shortReasonBn || 'ডিভাইসের GPS বন্ধ আছে'
                    )}
                  </p>
                  {(gpsStatus.detailEn || gpsStatus.detailBn) && (
                    <p className="text-[11px] font-medium text-rose-700 mt-0.5 leading-snug">
                      {language === 'bn'
                        ? gpsStatus.detailBn || gpsStatus.detailEn
                        : gpsStatus.detailEn || gpsStatus.detailBn}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void probeCampusGeofence(true)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {tx(language, 'Retry GPS', 'আবার চেষ্টা করুন')}
              </button>
            </div>
          )}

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
                    {tx(language, 'Cutoff Time Passed', 'হাজিরার শেষ সময় অতিক্রান্ত')}
                  </h3>
                  <p className="text-xs font-semibold text-rose-700 leading-relaxed">
                    {tx(
                      language,
                      `Cutoff Time Passed: QR Scanner is locked after ${formatMinutesTo12h(cutoffMinutes, 'en')}. Contact Admin/Headteacher for Bypass.`,
                      `সময় শেষ: ${formatMinutesTo12h(cutoffMinutes, 'bn')}-এর পর QR স্ক্যানার লক করা হয়েছে। বিশেষ উপস্থিতির জন্য অ্যাডমিন বা প্রধান শিক্ষকের সাথে যোগাযোগ করুন।`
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

            {/* High-Visibility Inline Scan Result Banner (persists cleanly after overlay closes) */}
            {scanFeedback && (
              <div
                className={`rounded-2xl border-2 p-4 sm:p-5 space-y-3.5 transition-all ${
                  scanFeedback.outcome === 'error'
                    ? 'bg-red-50 border-[#dc2626] text-red-700'
                    : scanFeedback.outcome === 'warning'
                      ? 'bg-amber-50 border-amber-500 text-amber-800'
                      : 'bg-green-50 border-[#16a34a] text-green-700'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3.5">
                    {scanFeedback.outcome === 'error' ? (
                      <div className="w-12 h-12 rounded-full bg-[#dc2626] text-white flex items-center justify-center shrink-0 shadow-sm ring-4 ring-red-200/80">
                        <X className="w-7 h-7 stroke-[3.5]" />
                      </div>
                    ) : scanFeedback.outcome === 'warning' ? (
                      <div className="w-12 h-12 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm ring-4 ring-amber-200/80">
                        <AlertTriangle className="w-6 h-6 stroke-[2.5]" />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[#16a34a] text-white flex items-center justify-center shrink-0 shadow-sm ring-4 ring-green-200/80">
                        <Check className="w-7 h-7 stroke-[3.5]" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-base font-black leading-snug ${
                          scanFeedback.outcome === 'error'
                            ? 'text-red-700'
                            : scanFeedback.outcome === 'warning'
                              ? 'text-amber-900'
                              : 'text-green-700'
                        }`}
                      >
                        {language === 'bn' ? scanFeedback.headlineBn : scanFeedback.headlineEn}
                      </p>
                      {(scanFeedback.detailEn || scanFeedback.detailBn) && (
                        <p
                          className={`text-xs sm:text-sm font-semibold mt-1 leading-relaxed ${
                            scanFeedback.outcome === 'error'
                              ? 'text-red-700/90'
                              : scanFeedback.outcome === 'warning'
                                ? 'text-amber-800'
                                : 'text-green-800/90'
                          }`}
                        >
                          {language === 'bn' ? scanFeedback.detailBn : scanFeedback.detailEn}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setScanFeedback(null);
                      setShowFeedbackOverlay(false);
                      if (!isTimeUpNow) {
                        void handleConfirmCameraPermission();
                      }
                    }}
                    className={`min-h-[42px] px-4 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 shrink-0 shadow-xs transition-colors ${
                      scanFeedback.outcome === 'error'
                        ? 'bg-[#dc2626] hover:bg-red-700 text-white'
                        : 'bg-[#16a34a] hover:bg-green-700 text-white'
                    }`}
                  >
                    <RefreshCw className="w-4 h-4" />
                    {tx(language, 'Scan Next', 'পরবর্তী স্ক্যান')}
                  </button>
                </div>

                {scanFeedback.personName && (
                  <div className="bg-white rounded-xl border border-black/10 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <span className="text-[#65676B] block">
                        {tx(language, 'Name', 'নাম')}
                      </span>
                      <span className="font-extrabold text-[#050505] text-sm">{scanFeedback.personName}</span>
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

      {/* Large High-Visibility SUCCESSFUL Attendance Modal (with 120x120 photo & 4s auto-dismiss) */}
      {showFeedbackOverlay && scanFeedback && scanFeedback.outcome === 'success' && !verifiedMarksheetModal && (
        <AttendanceSuccessModal
          open={true}
          language={language}
          entityId={scanFeedback.entityId}
          photoUrl={scanFeedback.photoUrl}
          personName={scanFeedback.personName || 'Member'}
          isStudent={Boolean(scanFeedback.isStudentTarget)}
          classOrRole={scanFeedback.classOrRole}
          rollOrId={scanFeedback.rollOrIdValue || scanFeedback.personIdOrRoll}
          checkInTime={scanFeedback.scanTime}
          status={scanFeedback.attendanceStatus || 'present'}
          campusBadge={language === 'bn' ? scanFeedback.campusBadgeBn : scanFeedback.campusBadgeEn}
          primaryLabelEn="Scan Next"
          primaryLabelBn="পরবর্তী স্ক্যান (Scan Next)"
          showScanIcon={true}
          autoDismissSeconds={4}
          onPrimaryAction={() => {
            setShowFeedbackOverlay(false);
            setScanFeedback(null);
            processingScanRef.current = false;
            if (!isTimeUpNow) {
              void handleConfirmCameraPermission();
            }
          }}
          onClose={() => {
            setShowFeedbackOverlay(false);
            processingScanRef.current = false;
          }}
        />
      )}

      {/* Prominent Full-Visibility QR Scan Error / Read-Only Overlay */}
      {showFeedbackOverlay && scanFeedback && scanFeedback.outcome !== 'success' && !verifiedMarksheetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className={`w-full max-w-md rounded-3xl border-[3px] shadow-2xl p-6 text-center space-y-4 ${
              scanFeedback.outcome === 'error'
                ? 'bg-red-50 border-[#dc2626] text-red-700'
                : 'bg-green-50 border-[#16a34a] text-green-700'
            }`}
          >
            {/* Large Bold Checkmark (✓) or Cross (✕) Icon */}
            <div className="flex justify-center">
              {scanFeedback.outcome === 'error' ? (
                <div className="w-24 h-24 rounded-full bg-[#dc2626] text-white flex items-center justify-center shadow-lg ring-8 ring-red-200/90">
                  <X className="w-14 h-14 stroke-[3.5]" aria-hidden="true" />
                </div>
              ) : (
                <div className="w-24 h-24 rounded-full bg-[#16a34a] text-white flex items-center justify-center shadow-lg ring-8 ring-green-200/90">
                  <Check className="w-14 h-14 stroke-[3.5]" aria-hidden="true" />
                </div>
              )}
            </div>

            {/* Bold Status Title & Exact Reason */}
            <div className="space-y-1.5">
              <p
                className={`text-xs font-extrabold uppercase tracking-wider ${
                  scanFeedback.outcome === 'error' ? 'text-red-600' : 'text-green-600'
                }`}
              >
                {scanFeedback.outcome === 'error'
                  ? tx(language, 'Scan Rejected', 'স্ক্যান ব্যর্থ হয়েছে')
                  : tx(language, 'Scan Confirmed', 'স্ক্যান সফল হয়েছে')}
              </p>
              <h3
                className={`text-xl sm:text-2xl font-black leading-tight ${
                  scanFeedback.outcome === 'error' ? 'text-red-700' : 'text-green-700'
                }`}
              >
                {language === 'bn' ? scanFeedback.headlineBn : scanFeedback.headlineEn}
              </h3>
              {(scanFeedback.campusBadgeEn || scanFeedback.campusBadgeBn) && (
                <div className="pt-1 flex justify-center">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#16a34a] text-white text-xs font-extrabold shadow-xs">
                    <MapPin className="w-3.5 h-3.5" />
                    {language === 'bn' ? scanFeedback.campusBadgeBn : scanFeedback.campusBadgeEn}
                  </span>
                </div>
              )}
              {(scanFeedback.detailEn || scanFeedback.detailBn) && (
                <p
                  className={`text-sm font-semibold leading-relaxed pt-0.5 ${
                    scanFeedback.outcome === 'error' ? 'text-red-700/90' : 'text-green-800/90'
                  }`}
                >
                  {language === 'bn' ? scanFeedback.detailBn : scanFeedback.detailEn}
                </p>
              )}
            </div>

            {/* Person Details & Exact Timestamp */}
            {(scanFeedback.personName || scanFeedback.scanTime) && (
              <div className="bg-white rounded-2xl border border-black/10 p-3.5 text-left space-y-1.5 shadow-xs">
                {scanFeedback.personName && (
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-[#65676B] font-semibold">
                      {tx(language, 'Name', 'নাম')}
                    </span>
                    <span className="font-black text-[#050505] text-right truncate">
                      {scanFeedback.personName}
                    </span>
                  </div>
                )}
                {scanFeedback.classOrRole && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#65676B] font-semibold">
                      {tx(language, 'Role / Class', 'পদবি / শ্রেণি')}
                    </span>
                    <span className="font-bold text-[#050505] text-right">
                      {scanFeedback.classOrRole}
                    </span>
                  </div>
                )}
                {scanFeedback.personIdOrRoll && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#65676B] font-semibold">
                      {tx(language, 'ID / Roll', 'আইডি / রোল')}
                    </span>
                    <span className="font-bold font-mono-num text-[#050505] text-right">
                      {scanFeedback.personIdOrRoll}
                    </span>
                  </div>
                )}
                {scanFeedback.scanTime && (
                  <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-black/5">
                    <span className="text-[#65676B] font-semibold">
                      {tx(language, 'Timestamp', 'সময়')}
                    </span>
                    <span className="font-extrabold text-[#050505] inline-flex items-center gap-1">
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

            {/* Scan Next + Dismiss Action Controls */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowFeedbackOverlay(false);
                    setScanFeedback(null);
                    if (!isTimeUpNow) {
                      void handleConfirmCameraPermission();
                    }
                  }}
                  className={`flex-1 min-h-[48px] px-5 rounded-xl text-white text-base font-black inline-flex items-center justify-center gap-2 shadow-md transition-colors ${
                    scanFeedback.outcome === 'error'
                      ? 'bg-[#dc2626] hover:bg-red-700'
                      : 'bg-[#16a34a] hover:bg-green-700'
                  }`}
                >
                  <RefreshCw className="w-5 h-5" />
                  {tx(language, 'Scan Next', 'পরবর্তী স্ক্যান')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowFeedbackOverlay(false)}
                  className="min-h-[48px] px-4 rounded-xl bg-white border border-gray-300 hover:bg-gray-50 text-gray-800 text-sm font-bold"
                >
                  {tx(language, 'Close', 'বন্ধ করুন')}
                </button>
              </div>
              {autoResetSeconds !== null && (
                <p
                  className={`text-[11px] font-semibold ${
                    scanFeedback.outcome === 'error' ? 'text-red-600/80' : 'text-green-700/80'
                  }`}
                >
                  {tx(
                    language,
                    `Auto-resetting in ${autoResetSeconds}s...`,
                    `${fmtDigits(autoResetSeconds, 'bn')} সেকেন্ডে স্বয়ংক্রিয়ভাবে রিসেট হবে...`
                  )}
                </p>
              )}
            </div>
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
