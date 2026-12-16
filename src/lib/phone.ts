/**
 * Shared phone normalization helpers used across both Web/Express backend (`server.ts`)
 * and Client/Capacitor frontend (`src/`).
 *
 * Guarantees every Bangladeshi mobile number—regardless of spaces, dashes,
 * parentheses, Bangla digits, `+880`, `880`, `00880`, `+8800`, or missing leading `0`—
 * normalizes consistently to its clean 11-digit local format (`01XXXXXXXXX`)
 * and matching canonical E.164 format (`+8801XXXXXXXXX`).
 */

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

export function toAsciiPhoneDigits(raw: unknown): string {
  return String(raw ?? '').replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d);
}

/**
 * Strips all spaces, dashes, `+880`, `00880`, or leading `880` country prefixes
 * and normalizes every Bangladeshi mobile number to its clean 11-digit local format
 * (`01XXXXXXXXX`, e.g., `+8801712345678`, `8801712345678`, `01712-345678`, and `1712345678`
 * all normalize to `01712345678`).
 *
 * For non-Bangladeshi international numbers (when `phoneCode` is non-`+880` or an explicit
 * foreign `+<code...>` prefix is supplied), preserves the cleaned digits cleanly.
 */
export function normalizePhone(phone: unknown, phoneCode?: unknown): string {
  const rawInput = toAsciiPhoneDigits(phone).trim();
  if (!rawInput) return '';

  const cleanCodeDigits = toAsciiPhoneDigits(phoneCode ?? '')
    .replace(/\D/g, '');
  const isBdCode = !cleanCodeDigits || cleanCodeDigits === '880' || cleanCodeDigits === '88';
  const isNonBdCode = !isBdCode;

  let digits = rawInput.replace(/\D/g, '');
  if (!digits) return '';

  // Strip international dialing prefix `00` (e.g. 008801712345678 -> 8801712345678)
  if (digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
  }

  // Handle explicit Bangladesh prefixes (`+880...`, `880...`, `88001...`, `+88 01...`, `+881...`, `881...`)
  if (digits.startsWith('8800') && digits.length >= 13 && digits[4] === '1') {
    return `0${digits.slice(4)}`;
  }
  if (digits.startsWith('880') && digits.length >= 12 && digits[3] === '1') {
    return `0${digits.slice(3)}`;
  }
  if (digits.startsWith('881') && digits.length >= 11 && digits.length <= 12) {
    return `0${digits.slice(2)}`;
  }

  // If a non-Bangladesh country code was explicitly selected and no BD prefix was typed
  if (isNonBdCode) {
    if (rawInput.startsWith('+')) {
      return digits;
    }
    if (digits.startsWith(cleanCodeDigits) && digits.length >= cleanCodeDigits.length + 7) {
      return digits;
    }
    const sub = digits.replace(/^0+/, '');
    return sub ? `${cleanCodeDigits}${sub}` : '';
  }

  // Already clean local BD mobile (`01XXXXXXXXX` or legacy `01XXXXXXXX`)
  if (digits.startsWith('01') && digits.length >= 10 && digits.length <= 11) {
    return digits;
  }

  // Local BD subscriber without leading trunk zero (`1XXXXXXXXX` -> `01XXXXXXXXX`)
  if (digits.startsWith('1') && digits.length >= 9 && digits.length <= 10) {
    return `0${digits}`;
  }

  // Handle extra leading zeros before `1` or `88` (e.g. `001712345678` -> `01712345678`)
  const strippedLeadingZeros = digits.replace(/^0+/, '');
  if (strippedLeadingZeros.startsWith('880') && strippedLeadingZeros.length >= 12 && strippedLeadingZeros[3] === '1') {
    return `0${strippedLeadingZeros.slice(3)}`;
  }
  if (strippedLeadingZeros.startsWith('881') && strippedLeadingZeros.length >= 11 && strippedLeadingZeros.length <= 12) {
    return `0${strippedLeadingZeros.slice(2)}`;
  }
  if (strippedLeadingZeros.startsWith('1') && strippedLeadingZeros.length >= 9 && strippedLeadingZeros.length <= 10) {
    return `0${strippedLeadingZeros}`;
  }

  return digits;
}

/**
 * Converts any phone input into canonical E.164 format (`+8801XXXXXXXXX` for Bangladesh)
 * for storage compatibility with existing E.164 fields, SMS gateways, and Firestore rules.
 */
export function toE164Phone(phone: unknown, phoneCode?: unknown): string {
  const rawInput = toAsciiPhoneDigits(phone).trim();
  if (!rawInput) return '';

  const rawCodeDigits = toAsciiPhoneDigits(phoneCode ?? '+880').replace(/\D/g, '') || '880';
  const cleanCodeDigits = rawCodeDigits === '88' ? '880' : rawCodeDigits;

  // If rawInput explicitly begins with a `+` country code
  if (rawInput.startsWith('+')) {
    const allDigits = rawInput.replace(/\D/g, '');
    if (!allDigits) return '';
    if (allDigits.startsWith('8800') && allDigits.length >= 13 && allDigits[4] === '1') {
      return `+880${allDigits.slice(4)}`;
    }
    if (allDigits.startsWith('880') && allDigits.length >= 12 && allDigits[3] === '1') {
      return `+${allDigits}`;
    }
    if (allDigits.startsWith('881') && allDigits.length >= 11 && allDigits.length <= 12) {
      return `+880${allDigits.slice(2)}`;
    }
    return `+${allDigits}`;
  }

  const normalized = normalizePhone(rawInput, cleanCodeDigits === '880' ? undefined : `+${cleanCodeDigits}`);
  if (!normalized) return '';

  if (cleanCodeDigits === '880' && normalized.startsWith('01') && normalized.length >= 10 && normalized.length <= 11) {
    return `+880${normalized.slice(1)}`;
  }

  if (cleanCodeDigits !== '880') {
    return `+${normalized}`;
  }

  const sub = normalized.replace(/^0+/, '');
  if (!sub) return '';
  if (sub.startsWith('880') && sub.length >= 12) {
    return `+${sub}`;
  }
  if (sub.startsWith('881') && sub.length >= 11 && sub.length <= 12) {
    return `+880${sub.slice(2)}`;
  }
  return `+880${sub}`;
}

/**
 * Extracts the clean local subscriber number without leading `0` (e.g. `1712345678`)
 * for forms paired with a `+880` country code selector, or full digits for foreign codes.
 */
export function toSubscriberNumber(phone: unknown, phoneCode?: unknown): string {
  const rawCodeDigits = toAsciiPhoneDigits(phoneCode ?? '+880').replace(/\D/g, '') || '880';
  const cleanCodeDigits = rawCodeDigits === '88' ? '880' : rawCodeDigits;
  const norm = normalizePhone(phone, cleanCodeDigits === '880' ? undefined : `+${cleanCodeDigits}`);
  if (!norm) return '';
  if (cleanCodeDigits === '880' && norm.startsWith('01')) {
    return norm.slice(1);
  }
  if (cleanCodeDigits !== '880' && norm.startsWith(cleanCodeDigits)) {
    return norm.slice(cleanCodeDigits.length);
  }
  return norm.replace(/^0+/, '');
}

/**
 * Compares two phone strings (in any format: `01712345678`, `8801712345678`, `881712345678`,
 * `+8801712345678`, `+88 01712-345678`, `1712345678`, or Bangla digits)
 * by normalizing both to their clean canonical 11-digit local format.
 */
export function isSamePhone(a: unknown, b: unknown): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  return Boolean(na && nb && na === nb);
}
