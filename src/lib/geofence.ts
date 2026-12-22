export const DEFAULT_CAMPUS_GEOFENCE_RADIUS_METERS = 100;
export const MIN_CAMPUS_GEOFENCE_RADIUS_METERS = 50;
export const MAX_CAMPUS_GEOFENCE_RADIUS_METERS = 50000;
export const DEFAULT_CAMPUS_MAP_URL = 'https://maps.app.goo.gl/3ek87yWJ1SBG1b9g8';
export const CAMPUS_RADIUS_PRESET_METERS = [50, 100, 150, 200, 500, 1000] as const;

export const HIGH_ACCURACY_GPS_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 5000,
};

export const STANDARD_ACCURACY_GPS_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 10000,
  maximumAge: 30000,
};

export const LIVE_GPS_OPTIONS: PositionOptions = HIGH_ACCURACY_GPS_OPTIONS;

const EN_TO_BN_DIGITS: Record<string, string> = {
  '0': '০',
  '1': '১',
  '2': '২',
  '3': '৩',
  '4': '৪',
  '5': '৫',
  '6': '৬',
  '7': '৭',
  '8': '৮',
  '9': '৯',
};

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function toBanglaDigits(value: number | string): string {
  return String(value).replace(/[0-9]/g, (d) => EN_TO_BN_DIGITS[d] || d);
}

function toAsciiDigits(value: string): string {
  return String(value || '').replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d);
}

export function isValidGpsCoordinate(lat: unknown, lng: unknown): boolean {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return false;
  if (latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) return false;
  // Reject uninitialized (0, 0) null-island placeholder coordinates
  if (Math.abs(latNum) < 0.0001 && Math.abs(lngNum) < 0.0001) return false;
  return true;
}

export function normalizeCampusRadiusMeters(rawRadius: unknown): number {
  const n = Math.round(Number(rawRadius));
  if (!Number.isFinite(n) || n < MIN_CAMPUS_GEOFENCE_RADIUS_METERS) {
    return DEFAULT_CAMPUS_GEOFENCE_RADIUS_METERS;
  }
  return Math.min(MAX_CAMPUS_GEOFENCE_RADIUS_METERS, n);
}

export function sanitizeCampusMapUrl(rawUrl: unknown): string {
  const trimmed = String(rawUrl ?? '').trim().slice(0, 500);
  if (!trimmed) return DEFAULT_CAMPUS_MAP_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    // Fallback to official campus link if malformed
  }
  return DEFAULT_CAMPUS_MAP_URL;
}

/**
 * Parses pasted GPS coordinates in common formats:
 * - "25.9234, 88.2512" / "25.9234,88.2512" / "25.9234 88.2512" / "25.9234; 88.2512"
 * - Google Maps URLs containing "@lat,lng", "q=lat,lng", "ll=lat,lng", or "!3dlat!4dlng"
 * - Supports both English and Bangla digits
 */
export function parsePastedCoordinates(rawInput: string): { lat: number; lng: number } | null {
  const normalized = toAsciiDigits(String(rawInput || '')).trim();
  if (!normalized) return null;

  const tryPair = (latStr: string, lngStr: string): { lat: number; lng: number } | null => {
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!isValidGpsCoordinate(lat, lng)) return null;
    return {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    };
  };

  // 1. Google Maps !3d<lat>!4d<lng> pattern (exact pin coordinates in Google Maps URLs)
  const bangMatch = normalized.match(/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
  if (bangMatch) {
    const res = tryPair(bangMatch[1], bangMatch[2]);
    if (res) return res;
  }

  // 2. Google Maps @lat,lng or q=lat,lng or ll=lat,lng pattern
  const urlMatch = normalized.match(/(?:@|[?&](?:q|ll|query|center)=)(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/i);
  if (urlMatch) {
    const res = tryPair(urlMatch[1], urlMatch[2]);
    if (res) return res;
  }

  // 3. Direct "lat, lng" / "lat; lng" / "lat lng" pair (optionally wrapped in parentheses or labels)
  const directMatch = normalized.match(
    /(-?\d{1,2}(?:\.\d+)?)\s*[,;\s/]+\s*(-?\d{1,3}(?:\.\d+)?)/
  );
  if (directMatch) {
    const res = tryPair(directMatch[1], directMatch[2]);
    if (res) return res;
  }

  return null;
}

/**
 * Exact Haversine great-circle distance in meters between two WGS84 coordinates.
 */
export function computeHaversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const EARTH_RADIUS_M = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const clampedA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  return Math.round(EARTH_RADIUS_M * c);
}

export interface CampusGeofenceEvaluation {
  validCoordinates: boolean;
  withinGeofence: boolean;
  distanceMeters: number;
  allowedRadiusMeters: number;
  messageEn: string;
  messageBn: string;
}

export function formatOutsideCampusMessageEn(
  distanceMeters: number,
  allowedRadiusMeters?: number
): string {
  const radiusSuffix =
    typeof allowedRadiusMeters === 'number' && Number.isFinite(allowedRadiusMeters)
      ? ` (allowed radius: ${allowedRadiusMeters}m)`
      : '';
  return `Outside School Campus: Attendance is only allowed inside Council Collegiate School and College. You are currently ${distanceMeters} meters away from the campus${radiusSuffix}.`;
}

export function formatOutsideCampusMessageBn(
  distanceMeters: number,
  allowedRadiusMeters?: number
): string {
  const radiusSuffix =
    typeof allowedRadiusMeters === 'number' && Number.isFinite(allowedRadiusMeters)
      ? ` (অনুমোদিত সীমা: ${toBanglaDigits(allowedRadiusMeters)} মিটার)`
      : '';
  return `বিদ্যালয় ক্যাম্পাসের বাইরে: শুধুমাত্র কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ ক্যাম্পাসের ভেতর থেকেই হাজিরা দেওয়া যাবে। আপনি বর্তমানে ক্যাম্পাস থেকে ${toBanglaDigits(distanceMeters)} মিটার দূরে অবস্থান করছেন${radiusSuffix}।`;
}

export function formatInsideCampusBadgeEn(distanceMeters: number): string {
  return `Inside Campus (${distanceMeters}m)`;
}

export function formatInsideCampusBadgeBn(distanceMeters: number): string {
  return `ক্যাম্পাসের ভেতরে (${toBanglaDigits(distanceMeters)} মি.)`;
}

export function evaluateCampusGeofence(
  userLat: unknown,
  userLng: unknown,
  schoolLat: unknown,
  schoolLng: unknown,
  rawAllowedRadiusMeters: unknown
): CampusGeofenceEvaluation {
  const allowedRadiusMeters = normalizeCampusRadiusMeters(rawAllowedRadiusMeters);
  if (!isValidGpsCoordinate(schoolLat, schoolLng)) {
    return {
      validCoordinates: false,
      withinGeofence: false,
      distanceMeters: 0,
      allowedRadiusMeters,
      messageEn:
        'School campus GPS coordinates are not configured yet. Please contact the Headteacher to set the campus location in Settings.',
      messageBn:
        'বিদ্যালয়ের ক্যাম্পাস জিপিএস অবস্থান এখনো নির্ধারিত হয়নি। অনুগ্রহ করে প্রধান শিক্ষকের সাথে যোগাযোগ করে সেটিংসে ক্যাম্পাস লোকেশন সেট করুন।',
    };
  }
  if (!isValidGpsCoordinate(userLat, userLng)) {
    return {
      validCoordinates: false,
      withinGeofence: false,
      distanceMeters: 0,
      allowedRadiusMeters,
      messageEn:
        'Device GPS is turned off. Please turn on device Location/GPS, allow location access, and try again.',
      messageBn:
        'ডিভাইসের জিপিএস বন্ধ আছে। অনুগ্রহ করে আপনার ফোনের লোকেশন/জিপিএস চালু করুন, লোকেশন অনুমতি দিন এবং আবার চেষ্টা করুন।',
    };
  }

  const distanceMeters = computeHaversineDistanceMeters(
    Number(userLat),
    Number(userLng),
    Number(schoolLat),
    Number(schoolLng)
  );
  const withinGeofence = distanceMeters <= allowedRadiusMeters;

  return {
    validCoordinates: true,
    withinGeofence,
    distanceMeters,
    allowedRadiusMeters,
    messageEn: withinGeofence
      ? formatInsideCampusBadgeEn(distanceMeters)
      : formatOutsideCampusMessageEn(distanceMeters, allowedRadiusMeters),
    messageBn: withinGeofence
      ? formatInsideCampusBadgeBn(distanceMeters)
      : formatOutsideCampusMessageBn(distanceMeters, allowedRadiusMeters),
  };
}

export type LiveGeofenceFailureReason =
  | 'OUTSIDE_CAMPUS'
  | 'GPS_PERMISSION_DENIED'
  | 'GPS_UNAVAILABLE'
  | 'GPS_TIMEOUT'
  | 'GPS_UNSUPPORTED'
  | 'CAMPUS_NOT_CONFIGURED';

export type LiveGeofenceCheckResult =
  | {
      ok: true;
      inside: true;
      lat: number;
      lng: number;
      accuracyMeters: number;
      distanceMeters: number;
      allowedRadiusMeters: number;
      badgeEn: string;
      badgeBn: string;
    }
  | {
      ok: false;
      inside: false;
      reason: LiveGeofenceFailureReason;
      lat?: number;
      lng?: number;
      accuracyMeters?: number;
      distanceMeters?: number;
      allowedRadiusMeters: number;
      shortReasonEn: string;
      shortReasonBn: string;
      headlineEn: string;
      headlineBn: string;
      detailEn: string;
      detailBn: string;
    };

export interface CapturedGpsPosition {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

type SinglePositionAttempt =
  | { ok: true; position: CapturedGpsPosition }
  | { ok: false; code: number; invalidCoords?: boolean };

function requestPositionOnce(options: PositionOptions): Promise<SinglePositionAttempt> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: SinglePositionAttempt) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          const accuracyMeters = Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : 0;
          if (!isValidGpsCoordinate(lat, lng)) {
            finish({ ok: false, code: 2, invalidCoords: true });
            return;
          }
          finish({
            ok: true,
            position: { lat, lng, accuracyMeters },
          });
        },
        (err) => {
          finish({ ok: false, code: typeof err?.code === 'number' ? err.code : 2 });
        },
        options
      );
    } catch {
      finish({ ok: false, code: 2 });
    }
  });
}

/**
 * Two-step WebView & Browser geolocation capture:
 * 1. First tries High Accuracy (`enableHighAccuracy: true, timeout: 10000, maximumAge: 5000`).
 * 2. If High Accuracy times out or fails indoors (code 3 or 2), automatically retries with
 *    Standard Accuracy (`enableHighAccuracy: false, timeout: 10000, maximumAge: 30000`)
 *    before returning a clear error reason.
 */
export async function captureLiveHighAccuracyPosition(): Promise<
  | { ok: true; position: CapturedGpsPosition }
  | {
      ok: false;
      reason: Exclude<LiveGeofenceFailureReason, 'OUTSIDE_CAMPUS' | 'CAMPUS_NOT_CONFIGURED'>;
      shortReasonEn: string;
      shortReasonBn: string;
      headlineEn: string;
      headlineBn: string;
      detailEn: string;
      detailBn: string;
    }
> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return {
      ok: false,
      reason: 'GPS_UNSUPPORTED',
      shortReasonEn: 'Device GPS is unavailable',
      shortReasonBn: 'ডিভাইসে জিপিএস সমর্থিত নয়',
      headlineEn: 'Location / GPS Unavailable',
      headlineBn: 'লোকেশন / জিপিএস পাওয়া যায়নি',
      detailEn:
        'Your browser or device does not support GPS location. Please enable device Location/GPS on a supported browser or mobile app and try again.',
      detailBn:
        'এই ব্রাউজার বা ডিভাইসে জিপিএস লোকেশন সমর্থিত নয়। অনুগ্রহ করে ডিভাইসের লোকেশন/জিপিএস চালু করে সমর্থিত ব্রাউজার বা মোবাইল অ্যাপে আবার চেষ্টা করুন।',
    };
  }

  // Step 1: Try High Accuracy GPS first
  const highAcc = await requestPositionOnce(HIGH_ACCURACY_GPS_OPTIONS);
  if (highAcc.ok) {
    return { ok: true, position: highAcc.position };
  }

  // Permission explicitly denied — do not stall retrying
  if (highAcc.code === 1) {
    return {
      ok: false,
      reason: 'GPS_PERMISSION_DENIED',
      shortReasonEn: 'Location permission denied',
      shortReasonBn: 'লোকেশন অনুমতি বাতিল',
      headlineEn: 'Location permission denied',
      headlineBn: 'লোকেশন অনুমতি বাতিল করা হয়েছে',
      detailEn:
        'Location permission denied. Please allow Location access for this app in your phone or browser settings, turn on GPS, and tap Retry.',
      detailBn:
        'লোকেশন অনুমতি বাতিল করা হয়েছে। অনুগ্রহ করে ফোন বা ব্রাউজার সেটিংস থেকে এই অ্যাপের লোকেশন অনুমতি চালু করুন, জিপিএস অন করুন এবং আবার চেষ্টা করুন।',
    };
  }

  // Step 2: Automatic fallback to Standard Accuracy (network/Wi-Fi/cell) when High Accuracy times out or struggles indoors
  const stdAcc = await requestPositionOnce(STANDARD_ACCURACY_GPS_OPTIONS);
  if (stdAcc.ok) {
    return { ok: true, position: stdAcc.position };
  }

  if (stdAcc.code === 1) {
    return {
      ok: false,
      reason: 'GPS_PERMISSION_DENIED',
      shortReasonEn: 'Location permission denied',
      shortReasonBn: 'লোকেশন অনুমতি বাতিল',
      headlineEn: 'Location permission denied',
      headlineBn: 'লোকেশন অনুমতি বাতিল করা হয়েছে',
      detailEn:
        'Location permission denied. Please allow Location access for this app in your phone or browser settings, turn on GPS, and tap Retry.',
      detailBn:
        'লোকেশন অনুমতি বাতিল করা হয়েছে। অনুগ্রহ করে ফোন বা ব্রাউজার সেটিংস থেকে এই অ্যাপের লোকেশন অনুমতি চালু করুন, জিপিএস অন করুন এবং আবার চেষ্টা করুন।',
    };
  }

  if (stdAcc.code === 3) {
    return {
      ok: false,
      reason: 'GPS_TIMEOUT',
      shortReasonEn: 'Device GPS is turned off',
      shortReasonBn: 'ডিভাইসের GPS বন্ধ বা সিগন্যাল নেই',
      headlineEn: 'Device GPS is turned off or timed out',
      headlineBn: 'ডিভাইসের জিপিএস বন্ধ অথবা সময় শেষ',
      detailEn:
        'Unable to read your location after high-accuracy and standard-accuracy attempts. Please make sure device Location/GPS is turned ON and tap Retry.',
      detailBn:
        'হাই-অ্যাকিউরেসি ও স্ট্যান্ডার্ড উভয় চেষ্টায় লোকেশন পাওয়া যায়নি। অনুগ্রহ করে আপনার ফোনের লোকেশন/জিপিএস চালু আছে কিনা নিশ্চিত করে আবার চেষ্টা করুন।',
    };
  }

  return {
    ok: false,
    reason: 'GPS_UNAVAILABLE',
    shortReasonEn: 'Device GPS is turned off',
    shortReasonBn: 'ডিভাইসের GPS বন্ধ আছে',
    headlineEn: 'Device GPS is turned off',
    headlineBn: 'ডিভাইসের জিপিএস বন্ধ আছে',
    detailEn:
      'Device GPS is turned off or location signal is unavailable. Please turn on your phone Location/GPS and tap Retry.',
    detailBn:
      'ডিভাইসের জিপিএস বন্ধ আছে অথবা লোকেশন সিগন্যাল পাওয়া যাচ্ছে না। অনুগ্রহ করে ফোনের লোকেশন/জিপিএস চালু করে আবার চেষ্টা করুন।',
  };
}

/**
 * Fetches live device location (High Accuracy with automatic Standard Accuracy fallback)
 * and validates whether the user is physically inside the saved school campus boundary.
 */
export async function verifyLiveCampusGeofence(
  schoolLat: unknown,
  schoolLng: unknown,
  rawAllowedRadiusMeters: unknown
): Promise<LiveGeofenceCheckResult> {
  const allowedRadiusMeters = normalizeCampusRadiusMeters(rawAllowedRadiusMeters);

  if (!isValidGpsCoordinate(schoolLat, schoolLng)) {
    return {
      ok: false,
      inside: false,
      reason: 'CAMPUS_NOT_CONFIGURED',
      allowedRadiusMeters,
      shortReasonEn: 'Campus GPS not set',
      shortReasonBn: 'ক্যাম্পাস GPS সেট করা নেই',
      headlineEn: 'School Campus Location Not Set',
      headlineBn: 'স্কুল ক্যাম্পাসের অবস্থান নির্ধারিত নয়',
      detailEn:
        'School campus GPS coordinates are not configured. Please ask the Headteacher (Md. Sohel Rana) to lock the campus location in Settings -> School Campus / Geofence.',
      detailBn:
        'স্কুল ক্যাম্পাসের জিপিএস অবস্থান নির্ধারিত হয়নি। অনুগ্রহ করে প্রধান শিক্ষককে (মোঃ সোহেল রানা) সেটিংস থেকে ক্যাম্পাস লোকেশন সেট করতে বলুন।',
    };
  }

  const fix = await captureLiveHighAccuracyPosition();
  if (!fix.ok) {
    return {
      ok: false,
      inside: false,
      reason: fix.reason,
      allowedRadiusMeters,
      shortReasonEn: fix.shortReasonEn,
      shortReasonBn: fix.shortReasonBn,
      headlineEn: fix.headlineEn,
      headlineBn: fix.headlineBn,
      detailEn: fix.detailEn,
      detailBn: fix.detailBn,
    };
  }

  const { lat, lng, accuracyMeters } = fix.position;
  const evaluation = evaluateCampusGeofence(
    lat,
    lng,
    schoolLat,
    schoolLng,
    allowedRadiusMeters
  );

  if (!evaluation.withinGeofence) {
    return {
      ok: false,
      inside: false,
      reason: 'OUTSIDE_CAMPUS',
      lat,
      lng,
      accuracyMeters,
      distanceMeters: evaluation.distanceMeters,
      allowedRadiusMeters: evaluation.allowedRadiusMeters,
      shortReasonEn: `Outside Campus (${evaluation.distanceMeters}m away)`,
      shortReasonBn: `ক্যাম্পাসের বাইরে (${toBanglaDigits(evaluation.distanceMeters)} মি. দূরে)`,
      headlineEn: 'Outside School Campus',
      headlineBn: 'বিদ্যালয় ক্যাম্পাসের বাইরে',
      detailEn: evaluation.messageEn,
      detailBn: evaluation.messageBn,
    };
  }

  return {
    ok: true,
    inside: true,
    lat,
    lng,
    accuracyMeters,
    distanceMeters: evaluation.distanceMeters,
    allowedRadiusMeters: evaluation.allowedRadiusMeters,
    badgeEn: formatInsideCampusBadgeEn(evaluation.distanceMeters),
    badgeBn: formatInsideCampusBadgeBn(evaluation.distanceMeters),
  };
}

export const LIVE_GPS_FRESH_WINDOW_MS = 15000;
export const LOCATION_PERMISSION_GRANTED_EVENT = 'ccsc-location-permission-granted';

export interface LiveGpsWatchSnapshot {
  state: 'checking' | 'inside' | 'outside' | 'unavailable';
  mode: 'high' | 'standard';
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  distanceMeters?: number;
  allowedRadiusMeters: number;
  updatedAtMs?: number;
  reason?: LiveGeofenceFailureReason;
  badgeEn?: string;
  badgeBn?: string;
  shortReasonEn?: string;
  shortReasonBn?: string;
  headlineEn?: string;
  headlineBn?: string;
  detailEn?: string;
  detailBn?: string;
}

export function formatLiveGpsActiveEn(distanceMeters: number): string {
  return `Live GPS Active — ${Math.max(0, Math.round(distanceMeters))}m from Campus`;
}

export function formatLiveGpsActiveBn(distanceMeters: number): string {
  return `লাইভ GPS সক্রিয় — ক্যাম্পাস থেকে ${toBanglaDigits(Math.max(0, Math.round(distanceMeters)))} মি.`;
}

/**
 * Converts a fresh, locked live GPS watcher snapshot into a verified LiveGeofenceCheckResult
 * so QR scanning and Self Check-In work instantaneously while inside campus bounds.
 * Returns null if the snapshot is stale, missing, or outside campus.
 */
export function snapshotToLiveGeofenceResult(
  snapshot: LiveGpsWatchSnapshot | null | undefined,
  maxAgeMs = LIVE_GPS_FRESH_WINDOW_MS
): LiveGeofenceCheckResult | null {
  if (!snapshot || snapshot.state !== 'inside') return null;
  if (
    typeof snapshot.lat !== 'number' ||
    typeof snapshot.lng !== 'number' ||
    typeof snapshot.distanceMeters !== 'number' ||
    typeof snapshot.updatedAtMs !== 'number'
  ) {
    return null;
  }
  if (!isValidGpsCoordinate(snapshot.lat, snapshot.lng)) return null;
  if (Date.now() - snapshot.updatedAtMs > maxAgeMs) return null;

  return {
    ok: true,
    inside: true,
    lat: snapshot.lat,
    lng: snapshot.lng,
    accuracyMeters: typeof snapshot.accuracyMeters === 'number' ? snapshot.accuracyMeters : 0,
    distanceMeters: snapshot.distanceMeters,
    allowedRadiusMeters: snapshot.allowedRadiusMeters,
    badgeEn: formatInsideCampusBadgeEn(snapshot.distanceMeters),
    badgeBn: formatInsideCampusBadgeBn(snapshot.distanceMeters),
  };
}

/**
 * Starts continuous live GPS tracking with watchPosition:
 * - First pass: High Accuracy ({ enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 })
 * - Automatic fallback on timeout / indoor unavailability: Standard Accuracy ({ enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 })
 * - Automatically restarts if Android native permission is granted or user returns from Settings.
 * - Always cleans up via navigator.geolocation.clearWatch when the returned cleanup function is called.
 */
export function startLiveCampusGpsWatch(params: {
  schoolLat: unknown;
  schoolLng: unknown;
  allowedRadiusMeters: unknown;
  onUpdate: (snapshot: LiveGpsWatchSnapshot) => void;
}): () => void {
  const { schoolLat, schoolLng, onUpdate } = params;
  const allowedRadiusMeters = normalizeCampusRadiusMeters(params.allowedRadiusMeters);

  if (!isValidGpsCoordinate(schoolLat, schoolLng)) {
    onUpdate({
      state: 'unavailable',
      mode: 'high',
      allowedRadiusMeters,
      reason: 'CAMPUS_NOT_CONFIGURED',
      shortReasonEn: 'Campus GPS not set',
      shortReasonBn: 'ক্যাম্পাস GPS সেট করা নেই',
      headlineEn: 'School Campus Location Not Set',
      headlineBn: 'স্কুল ক্যাম্পাসের অবস্থান নির্ধারিত নয়',
      detailEn:
        'School campus GPS coordinates are not configured. Please ask the Headteacher (Md. Sohel Rana) to lock the campus location in Settings -> School Campus / Geofence.',
      detailBn:
        'স্কুল ক্যাম্পাসের জিপিএস অবস্থান নির্ধারিত হয়নি। অনুগ্রহ করে প্রধান শিক্ষককে (মোঃ সোহেল রানা) সেটিংস থেকে ক্যাম্পাস লোকেশন সেট করতে বলুন।',
    });
    return () => {};
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onUpdate({
      state: 'unavailable',
      mode: 'high',
      allowedRadiusMeters,
      reason: 'GPS_UNSUPPORTED',
      shortReasonEn: 'Device GPS is unavailable',
      shortReasonBn: 'ডিভাইসে জিপিএস সমর্থিত নয়',
      headlineEn: 'Location / GPS Unavailable',
      headlineBn: 'লোকেশন / জিপিএস পাওয়া যায়নি',
      detailEn:
        'Your browser or device does not support GPS location. Please enable device Location/GPS on a supported browser or mobile app and try again.',
      detailBn:
        'এই ব্রাউজার বা ডিভাইসে জিপিএস লোকেশন সমর্থিত নয়। অনুগ্রহ করে ডিভাইসের লোকেশন/জিপিএস চালু করে সমর্থিত ব্রাউজার বা মোবাইল অ্যাপে আবার চেষ্টা করুন।',
    });
    return () => {};
  }

  let stopped = false;
  let watchId: number | null = null;
  let currentMode: 'high' | 'standard' = 'high';
  let lastValidFixAtMs = 0;
  let lastState: LiveGpsWatchSnapshot['state'] = 'checking';

  const emit = (snapshot: LiveGpsWatchSnapshot) => {
    if (stopped) return;
    lastState = snapshot.state;
    onUpdate(snapshot);
  };

  const clearActiveWatch = () => {
    if (watchId !== null) {
      try {
        navigator.geolocation.clearWatch(watchId);
      } catch {
        // Ignore clearWatch errors on WebView teardown
      }
      watchId = null;
    }
  };

  const beginWatch = (mode: 'high' | 'standard') => {
    if (stopped) return;
    clearActiveWatch();
    currentMode = mode;

    if (lastValidFixAtMs === 0) {
      emit({
        state: 'checking',
        mode,
        allowedRadiusMeters,
      });
    }

    const options = mode === 'high' ? HIGH_ACCURACY_GPS_OPTIONS : STANDARD_ACCURACY_GPS_OPTIONS;

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (stopped) return;
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          if (!isValidGpsCoordinate(lat, lng)) return;

          const accuracyMeters = Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : 0;
          const updatedAtMs = Date.now();
          lastValidFixAtMs = updatedAtMs;

          const evaluation = evaluateCampusGeofence(
            lat,
            lng,
            schoolLat,
            schoolLng,
            allowedRadiusMeters
          );

          if (evaluation.withinGeofence) {
            const activeEn = formatLiveGpsActiveEn(evaluation.distanceMeters);
            const activeBn = formatLiveGpsActiveBn(evaluation.distanceMeters);
            emit({
              state: 'inside',
              mode: currentMode,
              lat,
              lng,
              accuracyMeters,
              distanceMeters: evaluation.distanceMeters,
              allowedRadiusMeters: evaluation.allowedRadiusMeters,
              updatedAtMs,
              badgeEn: activeEn,
              badgeBn: activeBn,
              shortReasonEn: activeEn,
              shortReasonBn: activeBn,
            });
          } else {
            emit({
              state: 'outside',
              mode: currentMode,
              lat,
              lng,
              accuracyMeters,
              distanceMeters: evaluation.distanceMeters,
              allowedRadiusMeters: evaluation.allowedRadiusMeters,
              updatedAtMs,
              reason: 'OUTSIDE_CAMPUS',
              shortReasonEn: `Outside Campus (${evaluation.distanceMeters}m away)`,
              shortReasonBn: `ক্যাম্পাসের বাইরে (${toBanglaDigits(evaluation.distanceMeters)} মি. দূরে)`,
              headlineEn: 'Outside School Campus',
              headlineBn: 'বিদ্যালয় ক্যাম্পাসের বাইরে',
              detailEn: evaluation.messageEn,
              detailBn: evaluation.messageBn,
            });
          }
        },
        (err) => {
          if (stopped) return;

          // Code 1: Explicit permission denial — wait for native grant event or manual retry
          if (err && err.code === 1) {
            clearActiveWatch();
            emit({
              state: 'unavailable',
              mode: currentMode,
              allowedRadiusMeters,
              reason: 'GPS_PERMISSION_DENIED',
              shortReasonEn: 'Location permission denied',
              shortReasonBn: 'লোকেশন অনুমতি বাতিল',
              headlineEn: 'Location permission denied',
              headlineBn: 'লোকেশন অনুমতি বাতিল করা হয়েছে',
              detailEn:
                'Location permission denied. Please allow Location access for this app in your phone or browser settings, turn on GPS, and tap Retry.',
              detailBn:
                'লোকেশন অনুমতি বাতিল করা হয়েছে। অনুগ্রহ করে ফোন বা ব্রাউজার সেটিংস থেকে এই অ্যাপের লোকেশন অনুমতি চালু করুন, জিপিএস অন করুন এবং আবার চেষ্টা করুন।',
            });
            return;
          }

          // Code 2 (unavailable) or Code 3 (timeout) during High Accuracy pass -> switch seamlessly to Standard Accuracy
          if (currentMode === 'high') {
            beginWatch('standard');
            return;
          }

          // Avoid flickering away a recent valid lock on transient indoor timeouts
          if (lastValidFixAtMs > 0 && Date.now() - lastValidFixAtMs <= 30000) {
            return;
          }

          if (err && err.code === 3) {
            emit({
              state: 'unavailable',
              mode: currentMode,
              allowedRadiusMeters,
              reason: 'GPS_TIMEOUT',
              shortReasonEn: 'Device GPS is turned off',
              shortReasonBn: 'ডিভাইসের GPS বন্ধ বা সিগন্যাল নেই',
              headlineEn: 'Device GPS is turned off or timed out',
              headlineBn: 'ডিভাইসের জিপিএস বন্ধ অথবা সময় শেষ',
              detailEn:
                'Unable to read your location after high-accuracy and standard-accuracy attempts. Please make sure device Location/GPS is turned ON and tap Retry.',
              detailBn:
                'হাই-অ্যাকিউরেসি ও স্ট্যান্ডার্ড উভয় চেষ্টায় লোকেশন পাওয়া যায়নি। অনুগ্রহ করে আপনার ফোনের লোকেশন/জিপিএস চালু আছে কিনা নিশ্চিত করে আবার চেষ্টা করুন।',
            });
          } else {
            emit({
              state: 'unavailable',
              mode: currentMode,
              allowedRadiusMeters,
              reason: 'GPS_UNAVAILABLE',
              shortReasonEn: 'Device GPS is turned off',
              shortReasonBn: 'ডিভাইসের GPS বন্ধ আছে',
              headlineEn: 'Device GPS is turned off',
              headlineBn: 'ডিভাইসের জিপিএস বন্ধ আছে',
              detailEn:
                'Device GPS is turned off or location signal is unavailable. Please turn on your phone Location/GPS and tap Retry.',
              detailBn:
                'ডিভাইসের জিপিএস বন্ধ আছে অথবা লোকেশন সিগন্যাল পাওয়া যাচ্ছে না। অনুগ্রহ করে ফোনের লোকেশন/জিপিএস চালু করে আবার চেষ্টা করুন।',
            });
          }
        },
        options
      );
    } catch {
      emit({
        state: 'unavailable',
        mode: currentMode,
        allowedRadiusMeters,
        reason: 'GPS_UNAVAILABLE',
        shortReasonEn: 'Device GPS is turned off',
        shortReasonBn: 'ডিভাইসের GPS বন্ধ আছে',
        headlineEn: 'Device GPS is turned off',
        headlineBn: 'ডিভাইসের জিপিএস বন্ধ আছে',
        detailEn:
          'Device GPS is turned off or location signal is unavailable. Please turn on your phone Location/GPS and tap Retry.',
        detailBn:
          'ডিভাইসের জিপিএস বন্ধ আছে অথবা লোকেশন সিগন্যাল পাওয়া যাচ্ছে না। অনুগ্রহ করে ফোনের লোকেশন/জিপিএস চালু করে আবার চেষ্টা করুন।',
      });
    }
  };

  const handlePermissionGranted = () => {
    if (stopped) return;
    if (watchId === null || lastState === 'unavailable') {
      lastValidFixAtMs = 0;
      beginWatch('high');
    }
  };

  const handleVisibilityChange = () => {
    if (stopped) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (watchId === null || lastState === 'unavailable') {
        lastValidFixAtMs = 0;
        beginWatch('high');
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(LOCATION_PERMISSION_GRANTED_EVENT, handlePermissionGranted);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  beginWatch('high');

  return () => {
    stopped = true;
    clearActiveWatch();
    if (typeof window !== 'undefined') {
      window.removeEventListener(LOCATION_PERMISSION_GRANTED_EVENT, handlePermissionGranted);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };
}

