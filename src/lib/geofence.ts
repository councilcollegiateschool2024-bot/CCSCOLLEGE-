export const DEFAULT_CAMPUS_GEOFENCE_RADIUS_METERS = 100;
export const MIN_CAMPUS_GEOFENCE_RADIUS_METERS = 50;
export const MAX_CAMPUS_GEOFENCE_RADIUS_METERS = 50000;

export const LIVE_GPS_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 0,
};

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

function toBanglaDigits(value: number | string): string {
  return String(value).replace(/[0-9]/g, (d) => EN_TO_BN_DIGITS[d] || d);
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

export function formatOutsideCampusMessageEn(distanceMeters: number): string {
  return `Outside School Campus: Attendance is only allowed inside Council Collegiate School and College. You are currently ${distanceMeters} meters away from the campus.`;
}

export function formatOutsideCampusMessageBn(distanceMeters: number): string {
  return `বিদ্যালয় ক্যাম্পাসের বাইরে: শুধুমাত্র কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ ক্যাম্পাসের ভেতর থেকেই হাজিরা দেওয়া যাবে। আপনি বর্তমানে ক্যাম্পাস থেকে ${toBanglaDigits(distanceMeters)} মিটার দূরে অবস্থান করছেন।`;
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
        'Location / GPS Required: Please turn on device Location/GPS, allow location access, and try again.',
      messageBn:
        'লোকেশন / জিপিএস প্রয়োজন: অনুগ্রহ করে আপনার ফোনের লোকেশন/জিপিএস চালু করুন, লোকেশন অনুমতি দিন এবং আবার চেষ্টা করুন।',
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
      : formatOutsideCampusMessageEn(distanceMeters),
    messageBn: withinGeofence
      ? formatInsideCampusBadgeBn(distanceMeters)
      : formatOutsideCampusMessageBn(distanceMeters),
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

export async function captureLiveHighAccuracyPosition(): Promise<
  | { ok: true; position: CapturedGpsPosition }
  | {
      ok: false;
      reason: Exclude<LiveGeofenceFailureReason, 'OUTSIDE_CAMPUS' | 'CAMPUS_NOT_CONFIGURED'>;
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
      headlineEn: 'Location / GPS Unavailable',
      headlineBn: 'লোকেশন / জিপিএস পাওয়া যায়নি',
      detailEn:
        'Your browser or device does not support GPS location. Please enable device Location/GPS on a supported browser or mobile app and try again.',
      detailBn:
        'এই ব্রাউজার বা ডিভাইসে জিপিএস লোকেশন সমর্থিত নয়। অনুগ্রহ করে ডিভাইসের লোকেশন/জিপিএস চালু করে সমর্থিত ব্রাউজার বা মোবাইল অ্যাপে আবার চেষ্টা করুন।',
    };
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const accuracyMeters = Number.isFinite(pos.coords.accuracy)
          ? Math.round(pos.coords.accuracy)
          : 0;
        if (!isValidGpsCoordinate(lat, lng)) {
          resolve({
            ok: false,
            reason: 'GPS_UNAVAILABLE',
            headlineEn: 'Location / GPS Signal Unavailable',
            headlineBn: 'লোকেশন / জিপিএস সিগন্যাল পাওয়া যায়নি',
            detailEn:
              'Could not read valid GPS coordinates. Please turn on device Location/GPS (High Accuracy mode) and try again.',
            detailBn:
              'সঠিক জিপিএস অবস্থান পাওয়া যায়নি। অনুগ্রহ করে ফোনের লোকেশন/জিপিএস (High Accuracy মোড) চালু করে আবার চেষ্টা করুন।',
          });
          return;
        }
        resolve({
          ok: true,
          position: { lat, lng, accuracyMeters },
        });
      },
      (err) => {
        if (err && err.code === 1) {
          resolve({
            ok: false,
            reason: 'GPS_PERMISSION_DENIED',
            headlineEn: 'Location Permission Required',
            headlineBn: 'লোকেশন অনুমতি প্রয়োজন',
            detailEn:
              'Location access was denied. Please turn on device Location/GPS, allow location permission for this app in your phone/browser settings, and try again.',
            detailBn:
              'লোকেশন অনুমতি বাতিল করা হয়েছে। অনুগ্রহ করে ফোনের লোকেশন/জিপিএস চালু করুন, অ্যাপ/ব্রাউজার সেটিংস থেকে লোকেশন অনুমতি দিন এবং আবার চেষ্টা করুন।',
          });
          return;
        }
        if (err && err.code === 3) {
          resolve({
            ok: false,
            reason: 'GPS_TIMEOUT',
            headlineEn: 'GPS Location Timed Out',
            headlineBn: 'জিপিএস লোকেশন সময় শেষ',
            detailEn:
              'Unable to acquire a live GPS fix within 10 seconds. Please turn on device Location/GPS, move to an open spot inside the campus, and try again.',
            detailBn:
              '১০ সেকেন্ডের মধ্যে লাইভ জিপিএস সিগন্যাল পাওয়া যায়নি। অনুগ্রহ করে ফোনের লোকেশন/জিপিএস চালু করুন এবং ক্যাম্পাসের খোলা স্থানে এসে আবার চেষ্টা করুন।',
          });
          return;
        }
        resolve({
          ok: false,
          reason: 'GPS_UNAVAILABLE',
          headlineEn: 'Location / GPS Turned Off or Unavailable',
          headlineBn: 'লোকেশন / জিপিএস বন্ধ বা পাওয়া যায়নি',
          detailEn:
            'Please turn on your device Location/GPS and try again. Attendance cannot be recorded without live campus GPS verification.',
          detailBn:
            'অনুগ্রহ করে আপনার ডিভাইসের লোকেশন/জিপিএস চালু করে আবার চেষ্টা করুন। লাইভ ক্যাম্পাস জিপিএস যাচাই ছাড়া হাজিরা সংরক্ষণ করা যাবে না।',
        });
      },
      LIVE_GPS_OPTIONS
    );
  });
}

/**
 * Strictly fetches live high-accuracy GPS (no stale cache) and validates
 * whether the user is physically inside the saved school campus boundary.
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
