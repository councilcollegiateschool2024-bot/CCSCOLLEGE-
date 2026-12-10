import { toBanglaDigits } from './utils';
import type { UserRole } from '../types';

export type AppLang = 'en' | 'bn';

export const UI_LANG_STORAGE_KEY = 'ccs_ui_language';

export function getSavedUiLanguage(fallback: AppLang = 'en'): AppLang {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(UI_LANG_STORAGE_KEY);
    if (raw === 'bn' || raw === 'en') return raw;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function saveUiLanguage(lang: AppLang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UI_LANG_STORAGE_KEY, lang);
    document.documentElement.lang = lang === 'bn' ? 'bn' : 'en';
  } catch {
    // ignore storage errors
  }
}

/**
 * Strict single-language selector: returns 100% English when lang === 'en'
 * and 100% Bangla when lang === 'bn'.
 */
export function tx(lang: AppLang, en: string, bn: string): string {
  return lang === 'bn' ? bn : en;
}

export function fmtDigits(value: string | number, lang: AppLang): string {
  const str = String(value);
  return lang === 'bn' ? toBanglaDigits(str) : str;
}

const CLASS_NAME_BN_MAP: Record<string, string> = {
  Play: 'প্লে',
  Nursery: 'নার্সারি',
  One: 'প্রথম',
  Two: 'দ্বিতীয়',
  Three: 'তৃতীয়',
  Four: 'চতুর্থ',
  Five: 'পঞ্চম',
  'Graduated/Passed Out': 'উত্তীর্ণ / প্রাক্তন',
};

export function localizeClassName(className: string | undefined, lang: AppLang): string {
  if (!className) return lang === 'bn' ? 'শ্রেণি' : 'Class';
  if (lang === 'en') return className;
  return CLASS_NAME_BN_MAP[className] || className;
}

const ROLE_LABELS: Record<UserRole, { en: string; bn: string }> = {
  headteacher: { en: 'Headteacher', bn: 'প্রধান শিক্ষক' },
  assistant_headteacher: { en: 'Assistant Headteacher', bn: 'সহকারী প্রধান শিক্ষক' },
  admin: { en: 'Admin', bn: 'অ্যাডমিন' },
  teacher: { en: 'Teacher', bn: 'শিক্ষক' },
  staff: { en: 'Staff', bn: 'কর্মচারী' },
  accountant: { en: 'Accountant', bn: 'হিসাবরক্ষক' },
  student: { en: 'Student / Guardian', bn: 'শিক্ষার্থী / অভিভাবক' },
};

export function localizeRole(role: string | undefined, lang: AppLang): string {
  const key = (role || 'student').toLowerCase() as UserRole;
  const entry = ROLE_LABELS[key];
  if (entry) return entry[lang];
  return role || '';
}

const STATUS_LABELS: Record<string, { en: string; bn: string }> = {
  active: { en: 'Active', bn: 'সক্রিয়' },
  inactive: { en: 'Inactive', bn: 'নিষ্ক্রিয়' },
  pending: { en: 'Pending', bn: 'অপেক্ষমাণ' },
  approved: { en: 'Approved', bn: 'অনুমোদিত' },
  rejected: { en: 'Rejected', bn: 'বাতিল' },
  alumni: { en: 'Graduated', bn: 'প্রাক্তন' },
  left: { en: 'Left School', bn: 'স্কুল ত্যাগ (Left)' },
  present: { en: 'Present', bn: 'উপস্থিত' },
  late: { en: 'Late', bn: 'বিলম্ব' },
  absent: { en: 'Absent', bn: 'অনুপস্থিত' },
  leave: { en: 'Leave', bn: 'ছুটি' },
  paid: { en: 'Paid', bn: 'পরিশোধিত' },
  partial: { en: 'Partial', bn: 'আংশিক' },
  due: { en: 'Due', bn: 'বকেয়া' },
  normal: { en: 'Normal', bn: 'সাধারণ' },
  urgent: { en: 'Urgent', bn: 'জরুরি' },
};

export function localizeStatus(status: string | undefined, lang: AppLang): string {
  if (!status) return '';
  const entry = STATUS_LABELS[status.toLowerCase()];
  return entry ? entry[lang] : status;
}

const EXACT_TOAST_MAP_BN: Record<string, string> = {
  'Signed in successfully': 'সফলভাবে লগইন সম্পন্ন হয়েছে',
  'Signed out successfully': 'সফলভাবে লগআউট সম্পন্ন হয়েছে',
  'Profile updated successfully': 'প্রোফাইল সফলভাবে হালনাগাদ হয়েছে',
  'Profile and login password updated successfully': 'প্রোফাইল ও পাসওয়ার্ড সফলভাবে হালনাগাদ হয়েছে',
  'Account role & status updated': 'অ্যাকাউন্টের পদ ও অবস্থা হালনাগাদ হয়েছে',
  'School settings saved permanently': 'বিদ্যালয়ের সেটিংস স্থায়ীভাবে সংরক্ষিত হয়েছে',
  'Notice published': 'নোটিশ প্রকাশিত হয়েছে',
  'Notice updated': 'নোটিশ হালনাগাদ হয়েছে',
  'Notice removed': 'নোটিশ মুছে ফেলা হয়েছে',
  'Admission submitted for Head Teacher approval':
    'ভর্তি আবেদন প্রধান শিক্ষকের অনুমোদনের জন্য জমা হয়েছে',
  'Exam schedule removed': 'পরীক্ষার সময়সূচি মুছে ফেলা হয়েছে',
  'Fee entry updated successfully': 'ফি এন্ট্রি সফলভাবে হালনাগাদ হয়েছে',
  'Fee receipt deleted permanently': 'ফি রসিদ স্থায়ীভাবে মুছে ফেলা হয়েছে',
  'Leave request submitted for approval': 'ছুটির আবেদন অনুমোদনের জন্য জমা হয়েছে',
  'All notifications marked as read': 'সব নোটিফিকেশন পঠিত হিসেবে চিহ্নিত হয়েছে',
  'Backup restored and synced to database': 'ব্যাকআপ পুনরুদ্ধার ও ডাটাবেজে সংরক্ষিত হয়েছে',
  'Backup restored and synced to cloud database': 'ব্যাকআপ পুনরুদ্ধার ও ক্লাউড ডাটাবেজে সংরক্ষিত হয়েছে',
  'Student record updated': 'শিক্ষার্থীর তথ্য হালনাগাদ হয়েছে',
  'Student added successfully': 'নতুন শিক্ষার্থী সফলভাবে যুক্ত হয়েছে',
  'Teacher/Staff record updated': 'শিক্ষক/কর্মচারীর তথ্য হালনাগাদ হয়েছে',
  'Teacher/Staff added successfully': 'নতুন শিক্ষক/কর্মচারী সফলভাবে যুক্ত হয়েছে',
  'Attendance saved': 'হাজিরা সংরক্ষিত হয়েছে',
  'All classes & subjects Mark System saved permanently':
    'সকল শ্রেণি ও বিষয়ের নম্বর পদ্ধতি স্থায়ীভাবে সংরক্ষিত হয়েছে',
  'Please enter an Exam Name before saving marks.':
    'নম্বর সংরক্ষণের আগে অনুগ্রহ করে পরীক্ষার নাম লিখুন।',
  'Enter marks for at least one student before saving.':
    'সংরক্ষণের আগে অন্তত একজন শিক্ষার্থীর নম্বর লিখুন।',
  'Failed to save marks': 'নম্বর সংরক্ষণ করা যায়নি',
  'Failed to save mark system': 'নম্বর পদ্ধতি সংরক্ষণ করা যায়নি',
  'Invalid mobile number or password': 'ভুল মোবাইল নম্বর বা পাসওয়ার্ড',
  'Invalid credentials': 'ভুল মোবাইল নম্বর বা পাসওয়ার্ড',
  'Password updated successfully': 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে',
  'QR Code downloaded as PNG': 'QR কোড PNG হিসেবে ডাউনলোড হয়েছে',
  'Unable to download QR code': 'QR কোড ডাউনলোড করা যায়নি',
  'Camera permission denied. Please allow camera access in browser settings.':
    'ক্যামেরা অনুমতি পাওয়া যায়নি। অনুগ্রহ করে ব্রাউজার সেটিংস থেকে ক্যামেরা চালু করুন।',
  'No QR code found in the uploaded image': 'আপলোড করা ছবিতে কোনো QR কোড পাওয়া যায়নি',
  'Check-in recorded': 'উপস্থিতি (চেক-ইন) সফলভাবে সংরক্ষিত হয়েছে',
  'Check-out recorded': 'প্রস্থান (চেক-আউট) সফলভাবে সংরক্ষিত হয়েছে',
  'Signature saved': 'স্বাক্ষর সংরক্ষিত হয়েছে',
  'Document uploaded': 'ডকুমেন্ট আপলোড সম্পন্ন হয়েছে',
};

const PATTERN_TOAST_MAP_BN: Array<[RegExp, (...args: string[]) => string]> = [
  [
    /^Receipt (.+) issued \(৳(.+)\)$/i,
    (_m, rNo, amt) => `রসিদ ${rNo} ইস্যু করা হয়েছে (৳${toBanglaDigits(amt)})`,
  ],
  [
    /^Certificate (.+) issued$/i,
    (_m, certNo) => `সনদপত্র ${certNo} ইস্যু করা হয়েছে`,
  ],
  [
    /^Leave approved for (.+)$/i,
    (_m, name) => `${name}-এর ছুটি অনুমোদিত হয়েছে`,
  ],
  [
    /^Leave request for (.+) rejected and permanently deleted$/i,
    (_m, name) => `${name}-এর ছুটির আবেদন বাতিল ও স্থায়ীভাবে মুছে ফেলা হয়েছে`,
  ],
  [
    /^(.+) approved and enrolled(?: \(Roll (.+)\))?$/i,
    (_m, name, roll) =>
      roll
        ? `${name} অনুমোদিত ও ভর্তি সম্পন্ন হয়েছে (রোল ${toBanglaDigits(roll)})`
        : `${name} অনুমোদিত ও ভর্তি সম্পন্ন হয়েছে`,
  ],
  [
    /^Application for "(.+)" rejected and permanently deleted$/i,
    (_m, name) => `"${name}"-এর আবেদন বাতিল ও স্থায়ীভাবে মুছে ফেলা হয়েছে`,
  ],
  [
    /^Exam routine added: (.+)$/i,
    (_m, sub) => `পরীক্ষার রুটিন যুক্ত হয়েছে: ${sub}`,
  ],
  [
    /^Marked (.+) as (present|absent|late|leave)$/i,
    (_m, name, st) => `${name}-এর হাজিরা "${localizeStatus(st, 'bn')}" হিসেবে সংরক্ষিত হয়েছে`,
  ],
  [
    /^Saved (.+) marks for (\d+) students?$/i,
    (_m, sub, count) => `${sub}-এর নম্বর ${toBanglaDigits(count)} জন শিক্ষার্থীর জন্য সংরক্ষিত হয়েছে`,
  ],
  [
    /^(.+) checked in at (.+)$/i,
    (_m, name, time) => `${name} চেক-ইন করেছেন (${toBanglaDigits(time)})`,
  ],
  [
    /^(.+) checked out at (.+)$/i,
    (_m, name, time) => `${name} চেক-আউট করেছেন (${toBanglaDigits(time)})`,
  ],
];

/**
 * Translates common English context/system toasts into Bangla when language === 'bn'.
 * If the message already contains Bangla characters or lang === 'en', returns as-is.
 */
export function localizeToastMessage(message: string, lang: AppLang): string {
  if (!message) return message;
  if (lang === 'en') return message;
  // Already Bangla
  if (/[\u0980-\u09FF]/.test(message)) return message;
  const trimmed = message.trim();
  if (EXACT_TOAST_MAP_BN[trimmed]) return EXACT_TOAST_MAP_BN[trimmed];
  for (const [regex, formatter] of PATTERN_TOAST_MAP_BN) {
    const match = trimmed.match(regex);
    if (match) {
      return formatter(...match);
    }
  }
  return message;
}
