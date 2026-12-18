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
 * Canonical Bangladesh Phone Number Normalizer (`normalizeBdPhone(rawPhone)`):
 * - Converts Bangla digits (০-৯) to ASCII digits and strips all non-digit characters
 *   (spaces, dashes, brackets, `+`).
 * - Strips leading Bangladesh country code prefixes:
 *   - `00880...` / `00881...` -> strips leading `00`
 *   - `88001XXXXXXXXX` (14 digits) -> `01XXXXXXXXX`
 *   - `8801XXXXXXXXX` (13 digits starting with `880`) -> removes `88` -> `01XXXXXXXXX` (11 digits)
 *   - `88...` (12 or 13 digits starting with `88`) -> removes `88` -> ensures leading `0` (`01XXXXXXXXX`)
 *   - `1XXXXXXXXX` (10 digits starting with `1`) -> prepends `0` -> `01XXXXXXXXX`
 * - Treats `+8801781017481`, `8801781017481`, `+881781017481`, `881781017481`,
 *   `01781017481`, and `1781017481` as the exact same canonical phone number (`01781017481`).
 */
export function normalizeBdPhone(rawPhone: unknown): string {
  const ascii = toAsciiPhoneDigits(rawPhone).trim();
  if (!ascii) return '';

  let digits = ascii.replace(/\D/g, '');
  if (!digits) return '';

  // Strip international dialing prefix `00` when followed by Bangladesh country code `88`
  if (digits.startsWith('0088') && digits.length >= 14) {
    digits = digits.slice(2);
  }

  // Handle redundant trunk zero after `880` (e.g. `+880 01781017481` -> `88001781017481`)
  if (digits.startsWith('8800') && digits.length === 14 && digits[4] === '1') {
    return `0${digits.slice(4)}`;
  }

  // If digits start with `880` and length is 13, remove `88` -> keep `01XXXXXXXXX` (11 digits)
  if (digits.startsWith('880') && digits.length === 13) {
    return digits.slice(2);
  }

  // If digits start with `88` and length is 12 or 13, remove `88` -> ensure leading `0` (`01XXXXXXXXX`)
  if (digits.startsWith('88') && (digits.length === 12 || digits.length === 13)) {
    const rest = digits.slice(2);
    return rest.startsWith('0') ? rest : `0${rest}`;
  }

  // Already canonical 11-digit local BD number (`01XXXXXXXXX`)
  if (digits.length === 11 && digits.startsWith('01')) {
    return digits;
  }

  // If digits are 10 digits starting with `1` (e.g. `1781017481`), prepend `0` -> `01781017481`
  if (digits.length === 10 && digits.startsWith('1')) {
    return `0${digits}`;
  }

  // Handle extra leading zeros before `88`/`1` (e.g. `001781017481` or `08801781017481`)
  const strippedLeadingZeros = digits.replace(/^0+/, '');
  if (strippedLeadingZeros.startsWith('8800') && strippedLeadingZeros.length === 14 && strippedLeadingZeros[4] === '1') {
    return `0${strippedLeadingZeros.slice(4)}`;
  }
  if (strippedLeadingZeros.startsWith('880') && strippedLeadingZeros.length === 13) {
    return strippedLeadingZeros.slice(2);
  }
  if (
    strippedLeadingZeros.startsWith('88') &&
    (strippedLeadingZeros.length === 12 || strippedLeadingZeros.length === 13)
  ) {
    const rest = strippedLeadingZeros.slice(2);
    return rest.startsWith('0') ? rest : `0${rest}`;
  }
  if (strippedLeadingZeros.length === 10 && strippedLeadingZeros.startsWith('1')) {
    return `0${strippedLeadingZeros}`;
  }

  return digits;
}

/**
 * Strips all spaces, dashes, `+88`, `+880`, `00880`, or leading `88`/`880` country prefixes
 * and normalizes every Bangladeshi mobile number via `normalizeBdPhone` to its clean
 * 11-digit local format (`01XXXXXXXXX`).
 *
 * For non-Bangladeshi international numbers (when `phoneCode` is non-`+880`/`+88`),
 * preserves the cleaned international digits cleanly.
 */
export function normalizePhone(phone: unknown, phoneCode?: unknown): string {
  const rawInput = toAsciiPhoneDigits(phone).trim();
  if (!rawInput) return '';

  const cleanCodeDigits = toAsciiPhoneDigits(phoneCode ?? '').replace(/\D/g, '');
  const isBdCode = !cleanCodeDigits || cleanCodeDigits === '880' || cleanCodeDigits === '88';

  if (isBdCode) {
    return normalizeBdPhone(rawInput);
  }

  // Non-Bangladesh country code explicitly selected: check if rawInput itself carries a BD prefix first
  const digits = rawInput.replace(/\D/g, '');
  if (!digits) return '';

  if (
    (digits.startsWith('880') && digits.length === 13) ||
    (digits.startsWith('8800') && digits.length === 14 && digits[4] === '1') ||
    (digits.startsWith('881') && digits.length === 12)
  ) {
    return normalizeBdPhone(rawInput);
  }

  if (rawInput.startsWith('+')) {
    return digits;
  }
  if (digits.startsWith(cleanCodeDigits) && digits.length >= cleanCodeDigits.length + 7) {
    return digits;
  }
  const sub = digits.replace(/^0+/, '');
  return sub ? `${cleanCodeDigits}${sub}` : '';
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

  // Check canonical Bangladesh normalization first whenever BD code is selected or input has BD prefix
  const bdCanonical = normalizeBdPhone(rawInput);
  if (cleanCodeDigits === '880') {
    if (bdCanonical.startsWith('01') && bdCanonical.length === 11) {
      return `+880${bdCanonical.slice(1)}`;
    }
    if (bdCanonical.startsWith('01') && bdCanonical.length === 10) {
      return `+880${bdCanonical.slice(1)}`;
    }
    if (rawInput.startsWith('+')) {
      const allDigits = rawInput.replace(/\D/g, '');
      return allDigits ? `+${allDigits}` : '';
    }
    const sub = bdCanonical.replace(/^0+/, '');
    if (!sub) return '';
    return `+880${sub}`;
  }

  // Explicit foreign country code
  if (rawInput.startsWith('+')) {
    const allDigits = rawInput.replace(/\D/g, '');
    if (!allDigits) return '';
    if (
      (allDigits.startsWith('880') && allDigits.length === 13) ||
      (allDigits.startsWith('8800') && allDigits.length === 14 && allDigits[4] === '1') ||
      (allDigits.startsWith('881') && allDigits.length === 12)
    ) {
      return `+880${bdCanonical.slice(1)}`;
    }
    return `+${allDigits}`;
  }

  const normalized = normalizePhone(rawInput, `+${cleanCodeDigits}`);
  return normalized ? `+${normalized}` : '';
}

/**
 * Extracts the clean local subscriber number without leading `0` (e.g. `1781017481`)
 * for forms paired with a `+880` country code selector, or full subscriber digits for foreign codes.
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
 * Compares two phone strings (in any format: `01781017481`, `8801781017481`, `881781017481`,
 * `+8801781017481`, `+88 01781-017481`, `1781017481`, or Bangla digits)
 * using `normalizeBdPhone(a) === normalizeBdPhone(b)`.
 */
export function isSamePhone(a: unknown, b: unknown): boolean {
  const na = normalizeBdPhone(a);
  const nb = normalizeBdPhone(b);
  return Boolean(na && nb && na === nb);
}

/**
 * Matches a user search query against one or more stored phone strings so searching
 * `+8801781017481`, `8801781017481`, `+881781017481`, `01781017481`, `1781017481`,
 * `01781-017481`, Bangla digits, or a partial prefix like `+8801781` always matches.
 */
export function matchesPhoneSearchQuery(rawQuery: unknown, ...phones: unknown[]): boolean {
  const qDigits = toAsciiPhoneDigits(rawQuery).replace(/\D/g, '');
  if (qDigits.length < 3) return false;

  const qNorm = normalizeBdPhone(rawQuery);
  const qPartial = qDigits.startsWith('008800')
    ? qDigits.slice(5)
    : qDigits.startsWith('00880')
      ? qDigits.slice(4)
      : qDigits.startsWith('00881')
        ? `0${qDigits.slice(4)}`
        : qDigits.startsWith('8800')
          ? qDigits.slice(3)
          : qDigits.startsWith('880')
            ? qDigits.slice(2)
            : qDigits.startsWith('881')
              ? `0${qDigits.slice(2)}`
              : qDigits;

  for (const phone of phones) {
    const pDigits = toAsciiPhoneDigits(phone).replace(/\D/g, '');
    if (!pDigits) continue;
    const pNorm = normalizeBdPhone(phone);
    if (
      (pNorm &&
        ((qNorm && (pNorm === qNorm || pNorm.includes(qNorm))) ||
          (qPartial && pNorm.includes(qPartial)))) ||
      pDigits.includes(qDigits)
    ) {
      return true;
    }
  }
  return false;
}
