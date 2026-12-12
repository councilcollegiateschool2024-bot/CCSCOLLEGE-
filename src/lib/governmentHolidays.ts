import type {
  GovernmentHolidayEntry,
  GovernmentHolidayType,
  SchoolSettings,
} from '../types';

export interface ResolvedHolidayInfo {
  isHoliday: boolean;
  isFriday: boolean;
  isConfigured: boolean;
  holidayTitle: string;
  holidayTitleBn: string;
  holidayType: GovernmentHolidayType | 'Weekly' | null;
  holidayNote: string;
  startDate?: string;
  endDate?: string;
  entry?: GovernmentHolidayEntry;
}

function cleanISO(raw?: string): string {
  const txt = String(raw || '').trim();
  const m = txt.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

function getDayOfWeekUTC(dateISO: string): number {
  const clean = cleanISO(dateISO);
  if (!clean) return -1;
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return -1;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function countHolidayDays(startDate: string, endDate?: string): number {
  const s = cleanISO(startDate);
  const e = cleanISO(endDate || startDate) || s;
  if (!s || !e) return 1;
  const [sy, sm, sd] = s.split('-').map(Number);
  const [ey, em, ed] = e.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  if (endUtc < startUtc) return 1;
  return Math.round((endUtc - startUtc) / 86400000) + 1;
}

export function sanitizeHolidayType(raw?: unknown): GovernmentHolidayType {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'religious') return 'Religious';
  if (val === 'institutional') return 'Institutional';
  return 'National';
}

/**
 * Standard Bangladesh Primary & School Government Holiday Catalog by Academic Year.
 * Moon-dependent religious holidays include a clear note and can be freely edited/deleted
 * by Admin or Headteacher at any time.
 */
export function getDefaultBangladeshHolidaysForYear(yearInput: string): GovernmentHolidayEntry[] {
  const yrMatch = String(yearInput || '').trim().match(/\b(20\d{2})\b/);
  const year = yrMatch ? yrMatch[1] : '2026';

  const make = (
    slug: string,
    title: string,
    titleBn: string,
    startDate: string,
    endDate: string,
    holidayType: GovernmentHolidayType,
    note = ''
  ): GovernmentHolidayEntry => ({
    id: `bd_${year}_${slug}`,
    title,
    titleBn,
    startDate,
    endDate,
    holidayType,
    academicYear: year,
    ...(note ? { note } : {}),
  });

  if (year === '2025') {
    return [
      make('shab_e_barat', 'Shab-e-Barat', 'শব-ই-বরাত', '2025-02-15', '2025-02-15', 'Religious', 'Subject to moon sighting'),
      make('shaheed_day', 'Shaheed Day & International Mother Language Day', 'শহীদ দিবস ও আন্তর্জাতিক মাতৃভাষা দিবস', '2025-02-21', '2025-02-21', 'National'),
      make('independence_day', 'Independence & National Day', 'স্বাধীনতা ও জাতীয় দিবস', '2025-03-26', '2025-03-26', 'National'),
      make('eid_ul_fitr', 'Shab-e-Qadr, Jumatul Wida & Eid-ul-Fitr', 'শব-ই-কদর, জুমাতুল বিদা ও ঈদ-উল-ফিতর', '2025-03-28', '2025-04-04', 'Religious', 'Subject to moon sighting'),
      make('pohela_boishakh', 'Bengali New Year (Pohela Boishakh)', 'বাংলা নববর্ষ (পহেলা বৈশাখ)', '2025-04-14', '2025-04-14', 'National'),
      make('may_day', 'May Day (International Workers\' Day)', 'মে দিবস (আন্তর্জাতিক শ্রমিক দিবস)', '2025-05-01', '2025-05-01', 'National'),
      make('buddha_purnima', 'Buddha Purnima', 'বুদ্ধ পূর্ণিমা', '2025-05-11', '2025-05-11', 'Religious', 'Subject to lunar calendar'),
      make('eid_ul_adha', 'Eid-ul-Adha', 'ঈদ-উল-আযহা', '2025-06-05', '2025-06-10', 'Religious', 'Subject to moon sighting'),
      make('ashura', 'Ashura (10th Muharram)', 'আশুরা (১০ মহররম)', '2025-07-06', '2025-07-06', 'Religious', 'Subject to moon sighting'),
      make('janmashtami', 'Janmashtami', 'জন্মাষ্টমী', '2025-08-16', '2025-08-16', 'Religious'),
      make('eid_e_milad', 'Eid-e-Milad-un-Nabi', 'ঈদ-ই-মিলাদুন্নবী (সা.)', '2025-09-06', '2025-09-06', 'Religious', 'Subject to moon sighting'),
      make('durga_puja', 'Durga Puja (Maha Ashtami to Bijoya Dashami)', 'শারদীয় দুর্গাপূজা (অষ্টমী থেকে বিজয়া দশমী)', '2025-09-30', '2025-10-02', 'Religious'),
      make('victory_day', 'Victory Day (Bijoy Dibosh)', 'বিজয় দিবস', '2025-12-16', '2025-12-16', 'National'),
      make('christmas_day', 'Christmas Day (Boro Din)', 'বড়দিন (খ্রিষ্টমাস ডে)', '2025-12-25', '2025-12-25', 'Religious'),
    ];
  }

  if (year === '2026') {
    return [
      make('shab_e_barat', 'Shab-e-Barat', 'শব-ই-বরাত', '2026-02-04', '2026-02-04', 'Religious', 'Subject to moon sighting'),
      make('shaheed_day', 'Shaheed Day & International Mother Language Day', 'শহীদ দিবস ও আন্তর্জাতিক মাতৃভাষা দিবস', '2026-02-21', '2026-02-21', 'National'),
      make('eid_ul_fitr', 'Shab-e-Qadr, Jumatul Wida & Eid-ul-Fitr', 'শব-ই-কদর, জুমাতুল বিদা ও ঈদ-উল-ফিতর', '2026-03-17', '2026-03-24', 'Religious', 'Subject to moon sighting'),
      make('independence_day', 'Independence & National Day', 'স্বাধীনতা ও জাতীয় দিবস', '2026-03-26', '2026-03-26', 'National'),
      make('pohela_boishakh', 'Bengali New Year (Pohela Boishakh)', 'বাংলা নববর্ষ (পহেলা বৈশাখ)', '2026-04-14', '2026-04-14', 'National'),
      make('may_day', 'May Day (International Workers\' Day)', 'মে দিবস (আন্তর্জাতিক শ্রমিক দিবস)', '2026-05-01', '2026-05-01', 'National'),
      make('eid_ul_adha', 'Eid-ul-Adha', 'ঈদ-উল-আযহা', '2026-05-26', '2026-05-30', 'Religious', 'Subject to moon sighting'),
      make('buddha_purnima', 'Buddha Purnima', 'বুদ্ধ পূর্ণিমা', '2026-05-31', '2026-05-31', 'Religious', 'Subject to lunar calendar'),
      make('ashura', 'Ashura (10th Muharram)', 'আশুরা (১০ মহররম)', '2026-06-26', '2026-06-26', 'Religious', 'Subject to moon sighting'),
      make('eid_e_milad', 'Eid-e-Milad-un-Nabi', 'ঈদ-ই-মিলাদুন্নবী (সা.)', '2026-08-26', '2026-08-26', 'Religious', 'Subject to moon sighting'),
      make('janmashtami', 'Janmashtami', 'জন্মাষ্টমী', '2026-09-04', '2026-09-04', 'Religious'),
      make('durga_puja', 'Durga Puja (Maha Ashtami to Bijoya Dashami)', 'শারদীয় দুর্গাপূজা (অষ্টমী থেকে বিজয়া দশমী)', '2026-10-19', '2026-10-21', 'Religious'),
      make('victory_day', 'Victory Day (Bijoy Dibosh)', 'বিজয় দিবস', '2026-12-16', '2026-12-16', 'National'),
      make('christmas_day', 'Christmas Day (Boro Din)', 'বড়দিন (খ্রিষ্টমাস ডে)', '2026-12-25', '2026-12-25', 'Religious'),
    ];
  }

  if (year === '2027') {
    return [
      make('shab_e_barat', 'Shab-e-Barat', 'শব-ই-বরাত', '2027-01-24', '2027-01-24', 'Religious', 'Subject to moon sighting'),
      make('shaheed_day', 'Shaheed Day & International Mother Language Day', 'শহীদ দিবস ও আন্তর্জাতিক মাতৃভাষা দিবস', '2027-02-21', '2027-02-21', 'National'),
      make('eid_ul_fitr', 'Shab-e-Qadr, Jumatul Wida & Eid-ul-Fitr', 'শব-ই-কদর, জুমাতুল বিদা ও ঈদ-উল-ফিতর', '2027-03-07', '2027-03-14', 'Religious', 'Subject to moon sighting'),
      make('independence_day', 'Independence & National Day', 'স্বাধীনতা ও জাতীয় দিবস', '2027-03-26', '2027-03-26', 'National'),
      make('pohela_boishakh', 'Bengali New Year (Pohela Boishakh)', 'বাংলা নববর্ষ (পহেলা বৈশাখ)', '2027-04-14', '2027-04-14', 'National'),
      make('may_day', 'May Day (International Workers\' Day)', 'মে দিবস (আন্তর্জাতিক শ্রমিক দিবস)', '2027-05-01', '2027-05-01', 'National'),
      make('eid_ul_adha', 'Eid-ul-Adha', 'ঈদ-উল-আযহা', '2027-05-16', '2027-05-20', 'Religious', 'Subject to moon sighting'),
      make('buddha_purnima', 'Buddha Purnima', 'বুদ্ধ পূর্ণিমা', '2027-05-20', '2027-05-20', 'Religious', 'Subject to lunar calendar'),
      make('ashura', 'Ashura (10th Muharram)', 'আশুরা (১০ মহররম)', '2027-06-15', '2027-06-15', 'Religious', 'Subject to moon sighting'),
      make('eid_e_milad', 'Eid-e-Milad-un-Nabi', 'ঈদ-ই-মিলাদুন্নবী (সা.)', '2027-08-15', '2027-08-15', 'Religious', 'Subject to moon sighting'),
      make('janmashtami', 'Janmashtami', 'জন্মাষ্টমী', '2027-08-25', '2027-08-25', 'Religious'),
      make('durga_puja', 'Durga Puja (Maha Ashtami to Bijoya Dashami)', 'শারদীয় দুর্গাপূজা (অষ্টমী থেকে বিজয়া দশমী)', '2027-10-08', '2027-10-10', 'Religious'),
      make('victory_day', 'Victory Day (Bijoy Dibosh)', 'বিজয় দিবস', '2027-12-16', '2027-12-16', 'National'),
      make('christmas_day', 'Christmas Day (Boro Din)', 'বড়দিন (খ্রিষ্টমাস ডে)', '2027-12-25', '2027-12-25', 'Religious'),
    ];
  }

  if (year === '2028') {
    return [
      make('shab_e_barat', 'Shab-e-Barat', 'শব-ই-বরাত', '2028-01-13', '2028-01-13', 'Religious', 'Subject to moon sighting'),
      make('shaheed_day', 'Shaheed Day & International Mother Language Day', 'শহীদ দিবস ও আন্তর্জাতিক মাতৃভাষা দিবস', '2028-02-21', '2028-02-21', 'National'),
      make('eid_ul_fitr', 'Shab-e-Qadr, Jumatul Wida & Eid-ul-Fitr', 'শব-ই-কদর, জুমাতুল বিদা ও ঈদ-উল-ফিতর', '2028-02-25', '2028-03-03', 'Religious', 'Subject to moon sighting'),
      make('independence_day', 'Independence & National Day', 'স্বাধীনতা ও জাতীয় দিবস', '2028-03-26', '2028-03-26', 'National'),
      make('pohela_boishakh', 'Bengali New Year (Pohela Boishakh)', 'বাংলা নববর্ষ (পহেলা বৈশাখ)', '2028-04-14', '2028-04-14', 'National'),
      make('may_day', 'May Day (International Workers\' Day)', 'মে দিবস (আন্তর্জাতিক শ্রমিক দিবস)', '2028-05-01', '2028-05-01', 'National'),
      make('eid_ul_adha', 'Eid-ul-Adha', 'ঈদ-উল-আযহা', '2028-05-04', '2028-05-08', 'Religious', 'Subject to moon sighting'),
      make('buddha_purnima', 'Buddha Purnima', 'বুদ্ধ পূর্ণিমা', '2028-05-09', '2028-05-09', 'Religious', 'Subject to lunar calendar'),
      make('ashura', 'Ashura (10th Muharram)', 'আশুরা (১০ মহররম)', '2028-06-03', '2028-06-03', 'Religious', 'Subject to moon sighting'),
      make('eid_e_milad', 'Eid-e-Milad-un-Nabi', 'ঈদ-ই-মিলাদুন্নবী (সা.)', '2028-08-03', '2028-08-03', 'Religious', 'Subject to moon sighting'),
      make('janmashtami', 'Janmashtami', 'জন্মাষ্টমী', '2028-08-13', '2028-08-13', 'Religious'),
      make('durga_puja', 'Durga Puja (Maha Ashtami to Bijoya Dashami)', 'শারদীয় দুর্গাপূজা (অষ্টমী থেকে বিজয়া দশমী)', '2028-09-26', '2028-09-28', 'Religious'),
      make('victory_day', 'Victory Day (Bijoy Dibosh)', 'বিজয় দিবস', '2028-12-16', '2028-12-16', 'National'),
      make('christmas_day', 'Christmas Day (Boro Din)', 'বড়দিন (খ্রিষ্টমাস ডে)', '2028-12-25', '2028-12-25', 'Religious'),
    ];
  }

  // Fallback fixed Bangladesh national & annual holidays for any other year
  return [
    make('shaheed_day', 'Shaheed Day & International Mother Language Day', 'শহীদ দিবস ও আন্তর্জাতিক মাতৃভাষা দিবস', `${year}-02-21`, `${year}-02-21`, 'National'),
    make('independence_day', 'Independence & National Day', 'স্বাধীনতা ও জাতীয় দিবস', `${year}-03-26`, `${year}-03-26`, 'National'),
    make('pohela_boishakh', 'Bengali New Year (Pohela Boishakh)', 'বাংলা নববর্ষ (পহেলা বৈশাখ)', `${year}-04-14`, `${year}-04-14`, 'National'),
    make('may_day', 'May Day (International Workers\' Day)', 'মে দিবস (আন্তর্জাতিক শ্রমিক দিবস)', `${year}-05-01`, `${year}-05-01`, 'National'),
    make('victory_day', 'Victory Day (Bijoy Dibosh)', 'বিজয় দিবস', `${year}-12-16`, `${year}-12-16`, 'National'),
    make('christmas_day', 'Christmas Day (Boro Din)', 'বড়দিন (খ্রিষ্টমাস ডে)', `${year}-12-25`, `${year}-12-25`, 'Religious'),
  ];
}

export function sanitizeGovernmentHolidayEntry(
  raw: Partial<GovernmentHolidayEntry>,
  fallbackYear = '2026'
): GovernmentHolidayEntry | null {
  const title = String(raw.title || '').trim().slice(0, 140);
  const startDate = cleanISO(raw.startDate);
  if (!title || !startDate) return null;
  const parsedEnd = cleanISO(raw.endDate || startDate) || startDate;
  const endDate = parsedEnd >= startDate ? parsedEnd : startDate;
  const academicYear =
    String(raw.academicYear || '').trim().match(/\b(20\d{2})\b/)?.[1] ||
    startDate.slice(0, 4) ||
    fallbackYear;
  const id =
    String(raw.id || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64) || `hol_${academicYear}_${Date.now().toString(36)}`;
  const titleBn = String(raw.titleBn || '').trim().slice(0, 160);
  const note = String(raw.note || '').trim().slice(0, 240);
  return {
    id,
    title,
    ...(titleBn ? { titleBn } : {}),
    startDate,
    endDate,
    holidayType: sanitizeHolidayType(raw.holidayType),
    academicYear,
    ...(note ? { note } : {}),
  };
}

export function sanitizeGovernmentHolidayList(
  rawList: unknown,
  fallbackYear = '2026'
): GovernmentHolidayEntry[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const out: GovernmentHolidayEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const clean = sanitizeGovernmentHolidayEntry(
      item as Partial<GovernmentHolidayEntry>,
      fallbackYear
    );
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
    if (out.length >= 250) break;
  }
  return out.sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title)
  );
}

/**
 * Resolves the authoritative Government Leave / Holiday List for a specific Academic Year.
 * - If Admin/Headteacher has customized that year (listed in `governmentHolidaysCustomizedYears`)
 *   OR saved entries already exist for that year, returns those exact saved entries (respecting edits & deletions).
 * - Otherwise returns the pre-loaded Bangladesh Primary/School Government Holidays for that year,
 *   plus any legacy single-date `schoolHolidays` entries from that year.
 */
export function getEffectiveGovernmentHolidaysForYear(
  yearInput: string,
  settings?: Pick<
    SchoolSettings,
    'governmentHolidays' | 'governmentHolidaysCustomizedYears' | 'schoolHolidays'
  > | null
): GovernmentHolidayEntry[] {
  const year = String(yearInput || '').trim().match(/\b(20\d{2})\b/)?.[1] || '2026';
  const savedAll = Array.isArray(settings?.governmentHolidays)
    ? settings.governmentHolidays
    : [];
  const customizedYears = new Set(
    Array.isArray(settings?.governmentHolidaysCustomizedYears)
      ? settings.governmentHolidaysCustomizedYears.map((y) => String(y).trim())
      : []
  );

  const savedForYear = savedAll.filter(
    (h) =>
      h.academicYear === year ||
      String(h.startDate || '').startsWith(`${year}-`) ||
      String(h.endDate || '').startsWith(`${year}-`)
  );

  let base: GovernmentHolidayEntry[];
  if (customizedYears.has(year) || savedForYear.length > 0) {
    base = savedForYear;
  } else {
    base = getDefaultBangladeshHolidaysForYear(year);
  }

  // Merge any legacy single-date `schoolHolidays` that aren't already covered by a structured entry
  const legacyDates = Array.isArray(settings?.schoolHolidays) ? settings.schoolHolidays : [];
  const merged = [...base];
  for (const rawDate of legacyDates) {
    const d = cleanISO(rawDate);
    if (!d || !d.startsWith(`${year}-`)) continue;
    const alreadyCovered = merged.some((h) => d >= h.startDate && d <= h.endDate);
    if (!alreadyCovered) {
      merged.push({
        id: `legacy_${d}`,
        title: 'Configured School Holiday',
        titleBn: 'নির্ধারিত বিদ্যালয় ছুটি',
        startDate: d,
        endDate: d,
        holidayType: 'Institutional',
        academicYear: year,
      });
    }
  }

  return merged.sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title)
  );
}

/**
 * Checks whether a given date (`YYYY-MM-DD`) falls inside any Government Leave / Holiday range,
 * legacy schoolHolidays date, or weekly Friday holiday, returning full metadata for banners & reports.
 */
export function getSchoolHolidayInfoForDate(
  dateISO: string,
  settings?: Pick<
    SchoolSettings,
    'governmentHolidays' | 'governmentHolidaysCustomizedYears' | 'schoolHolidays'
  > | null
): ResolvedHolidayInfo {
  const clean = cleanISO(dateISO);
  if (!clean) {
    return {
      isHoliday: false,
      isFriday: false,
      isConfigured: false,
      holidayTitle: '',
      holidayTitleBn: '',
      holidayType: null,
      holidayNote: '',
    };
  }

  const year = clean.slice(0, 4);
  const isFriday = getDayOfWeekUTC(clean) === 5;
  const yearHolidays = getEffectiveGovernmentHolidaysForYear(year, settings);

  const matchedEntry = yearHolidays.find((h) => clean >= h.startDate && clean <= h.endDate);

  if (matchedEntry) {
    return {
      isHoliday: true,
      isFriday,
      isConfigured: true,
      holidayTitle: matchedEntry.title,
      holidayTitleBn: matchedEntry.titleBn || matchedEntry.title,
      holidayType: matchedEntry.holidayType,
      holidayNote: matchedEntry.note || '',
      startDate: matchedEntry.startDate,
      endDate: matchedEntry.endDate,
      entry: matchedEntry,
    };
  }

  if (isFriday) {
    return {
      isHoliday: true,
      isFriday: true,
      isConfigured: false,
      holidayTitle: 'Weekly Holiday (Friday)',
      holidayTitleBn: 'সাপ্তাহিক ছুটি (শুক্রবার)',
      holidayType: 'Weekly',
      holidayNote: 'Weekly school holiday in Bangladesh',
      startDate: clean,
      endDate: clean,
    };
  }

  return {
    isHoliday: false,
    isFriday: false,
    isConfigured: false,
    holidayTitle: '',
    holidayTitleBn: '',
    holidayType: null,
    holidayNote: '',
  };
}
