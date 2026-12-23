import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock, MapPin, RefreshCw } from 'lucide-react';
import { type AppLang, fmtDigits, tx } from '../lib/i18n';
import { getAvatarFromIndexedDb, getLocalProfileMediaSync } from '../lib/markSystemStorage';
import { getAvatarUrl, sanitizePermanentPhotoUrl } from '../lib/utils';

export interface AttendanceSuccessModalProps {
  open: boolean;
  language: AppLang;
  /** Strictly unique student.id or staff.id (NEVER phone/name/sibling). */
  entityId?: string;
  /** Direct photoUrl/photoDataUrl already resolved for this exact entityId. */
  photoUrl?: string;
  personName: string;
  /** True when the person is a student; false for teacher/staff. */
  isStudent: boolean;
  /** Student "Class & Section" (e.g., "Class Four · Section A") or Staff Role. */
  classOrRole?: string;
  /** Student Roll Number (e.g., "01") or Staff ID. */
  rollOrId?: string;
  /** Check-In / Check-Out time display (e.g., "08:15 AM"). */
  checkInTime?: string;
  /** Present (green), Late (amber/orange), or Checked Out (blue). */
  status: 'present' | 'late' | 'checked_out';
  /** Optional campus distance badge text. */
  campusBadge?: string;
  /** Primary button label: "Scan Next" for QR Scanner, "OK" for Self Check-In. */
  primaryLabelEn: string;
  primaryLabelBn: string;
  showScanIcon?: boolean;
  /** Auto-dismiss countdown in seconds (defaults to 4 seconds). */
  autoDismissSeconds?: number;
  onPrimaryAction: () => void;
  onClose: () => void;
}

function getInitials(name: string): string {
  const clean = String(name || '').trim();
  if (!clean) return 'U';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export const AttendanceSuccessModal: React.FC<AttendanceSuccessModalProps> = ({
  open,
  language,
  entityId,
  photoUrl,
  personName,
  isStudent,
  classOrRole,
  rollOrId,
  checkInTime,
  status,
  campusBadge,
  primaryLabelEn,
  primaryLabelBn,
  showScanIcon = false,
  autoDismissSeconds = 4,
  onPrimaryAction,
  onClose,
}) => {
  const [resolvedPhoto, setResolvedPhoto] = useState<string>('');
  const [imgFailed, setImgFailed] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(autoDismissSeconds);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Strictly resolve avatar ONLY by unique entityId (avatar_${entityId} or own photoDataUrl)
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setImgFailed(false);

    const directSafe = sanitizePermanentPhotoUrl(photoUrl);
    if (directSafe) {
      setResolvedPhoto(directSafe);
      return;
    }

    const cleanId = String(entityId || '').trim();
    if (!cleanId) {
      setResolvedPhoto('');
      return;
    }

    // 1. Synchronous check against localStorage profile media keyed strictly by avatar_${entityId}
    const localMedia = getLocalProfileMediaSync();
    const fromLocal = getAvatarUrl({ id: cleanId }, localMedia);
    if (fromLocal) {
      setResolvedPhoto(fromLocal);
      return;
    }

    setResolvedPhoto('');

    // 2. Async fallback to per-ID IndexedDB key `avatar_${entityId}`
    void getAvatarFromIndexedDb(cleanId).then((idbPhoto) => {
      if (!cancelled && idbPhoto) {
        setResolvedPhoto(idbPhoto);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [open, entityId, photoUrl]);

  // Automatic 4-second dismissal if not tapped
  useEffect(() => {
    if (!open) return;
    const total = Math.max(1, Math.round(autoDismissSeconds));
    setRemainingSeconds(total);

    const interval = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          onCloseRef.current();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [open, autoDismissSeconds, entityId, checkInTime, personName]);

  if (!open) return null;

  const showPhoto = Boolean(resolvedPhoto) && !imgFailed;
  const initials = getInitials(personName);

  const isLate = status === 'late';
  const isCheckedOut = status === 'checked_out';

  const statusBadgeClasses = isLate
    ? 'bg-amber-100 border-amber-300 text-amber-800'
    : isCheckedOut
      ? 'bg-sky-100 border-sky-300 text-sky-800'
      : 'bg-emerald-100 border-emerald-300 text-emerald-800';

  const statusDotClasses = isLate
    ? 'bg-amber-500'
    : isCheckedOut
      ? 'bg-sky-500'
      : 'bg-emerald-500';

  const statusLabel = isLate
    ? tx(language, 'Late', 'বিলম্ব (Late)')
    : isCheckedOut
      ? tx(language, 'Checked Out', 'প্রস্থান সম্পন্ন')
      : tx(language, 'Present', 'উপস্থিত (Present)');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[3px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Attendance Successful"
    >
      <div className="w-full max-w-md rounded-3xl border-[3px] border-[#16a34a] bg-white shadow-2xl overflow-hidden">
        {/* Top High-Visibility Green Success Header */}
        <div className="bg-gradient-to-b from-emerald-50 via-green-50/90 to-white px-6 pt-6 pb-4 text-center space-y-2.5">
          <div className="flex items-center justify-center gap-3">
            <div className="w-14 h-14 rounded-full bg-[#16a34a] text-white flex items-center justify-center shadow-md ring-4 ring-green-200 shrink-0">
              <Check className="w-9 h-9 stroke-[3.5]" aria-hidden="true" />
            </div>
            <div className="text-left">
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-wide text-green-700 leading-none">
                SUCCESSFUL
              </h2>
              <p className="text-xs font-bold text-green-700/90 mt-1">
                {isCheckedOut
                  ? tx(language, 'Campus Check-Out Recorded', 'ক্যাম্পাস প্রস্থান সংরক্ষিত হয়েছে')
                  : tx(language, 'Attendance Confirmed', 'হাজিরা সফলভাবে সম্পন্ন হয়েছে')}
              </p>
            </div>
          </div>

          {/* Large 120px x 120px Student / Teacher Profile Photo */}
          <div className="pt-2 flex justify-center">
            {showPhoto ? (
              <img
                src={resolvedPhoto}
                alt={personName}
                onError={() => setImgFailed(true)}
                className="w-[120px] h-[120px] rounded-full object-cover border-4 border-[#16a34a] shadow-lg bg-white"
              />
            ) : (
              <div
                aria-label={personName}
                className="w-[120px] h-[120px] rounded-full bg-emerald-100 text-emerald-800 border-4 border-[#16a34a] shadow-lg flex items-center justify-center text-4xl font-extrabold select-none"
              >
                {initials}
              </div>
            )}
          </div>

          {/* Full Name & Prominent Present / Late Status Badge */}
          <div className="space-y-2 pt-1">
            <h3 className="text-xl sm:text-2xl font-black text-[#050505] leading-tight break-words">
              {personName}
            </h3>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-1.5 px-4 py-1 rounded-full border text-sm font-extrabold shadow-xs ${statusBadgeClasses}`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${statusDotClasses}`} />
                {statusLabel}
              </span>
              {campusBadge && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-green-600 text-white text-[11px] font-bold shadow-xs">
                  <MapPin className="w-3 h-3 shrink-0" />
                  {campusBadge}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Clean Structured Details Box */}
        <div className="px-6 pb-6 space-y-4">
          <div className="rounded-2xl bg-[#F7F9FB] border border-[#E4E6EB] p-4 space-y-2.5 text-sm">
            {classOrRole && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#65676B] font-semibold">
                  {isStudent
                    ? tx(language, 'Class & Section', 'শ্রেণি ও শাখা')
                    : tx(language, 'Designation', 'পদবি')}
                </span>
                <span className="font-extrabold text-[#050505] text-right">{classOrRole}</span>
              </div>
            )}
            {rollOrId && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#65676B] font-semibold">
                  {isStudent
                    ? tx(language, 'Roll Number', 'রোল নম্বর')
                    : tx(language, 'Staff ID', 'স্টাফ আইডি')}
                </span>
                <span className="font-extrabold font-mono-num text-[#050505] text-right">
                  {rollOrId}
                </span>
              </div>
            )}
            {checkInTime && (
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E4E6EB]">
                <span className="text-[#65676B] font-semibold">
                  {isCheckedOut
                    ? tx(language, 'Check-Out Time', 'প্রস্থানের সময়')
                    : tx(language, 'Check-In Time', 'উপস্থিতির সময়')}
                </span>
                <span className="font-extrabold font-mono-num text-[#050505] inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#16a34a] shrink-0" />
                  {checkInTime}
                </span>
              </div>
            )}
          </div>

          {/* Prominent Scan Next / OK Button + 4s Auto-Dismiss Indicator */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={onPrimaryAction}
              className="w-full min-h-[50px] px-5 rounded-xl bg-[#16a34a] hover:bg-green-700 text-white text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-md transition-colors"
            >
              {showScanIcon && <RefreshCw className="w-5 h-5" />}
              {language === 'bn' ? primaryLabelBn : primaryLabelEn}
            </button>
            <p className="text-center text-[11px] font-semibold text-[#65676B]">
              {tx(
                language,
                `Auto-closing in ${remainingSeconds}s...`,
                `${fmtDigits(remainingSeconds, 'bn')} সেকেন্ডে স্বয়ংক্রিয়ভাবে বন্ধ হবে...`
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
