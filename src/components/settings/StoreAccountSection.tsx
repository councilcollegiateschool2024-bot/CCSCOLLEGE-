import React, { useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  GraduationCap,
  Phone,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeRole, tx } from '../../lib/i18n';
import {
  formatDateDMY,
  formatDisplayMobile,
  isStaffArchivedToStore,
  isStaffDeletedArchive,
  isStudentArchivedToStore,
  isStudentDeletedArchive,
  resolveArchiveDateISO,
  stripDeletedArchiveMarker,
} from '../../lib/utils';
import type { StaffMember, StudentRecord } from '../../types';
import { ConfirmModal } from '../ConfirmModal';

type StoreFilterTab = 'all' | 'students' | 'staff' | 'deleted' | 'left';

interface StoreAccountEntry {
  kind: 'student' | 'staff';
  id: string;
  fullName: string;
  fullNameBn?: string;
  avatarUrl?: string;
  phoneDisplay: string;
  subtitle: string;
  archiveStatus: 'deleted' | 'left';
  archiveDateISO: string;
  note: string;
  student?: StudentRecord;
  staffMember?: StaffMember;
}

export const StoreAccountSection: React.FC = () => {
  const {
    language,
    settings,
    students,
    staff,
    restoreStudentFromStore,
    restoreStaffFromStore,
    deleteStudent,
    deleteStaff,
    pushToast,
  } = useSchool();

  const [filterTab, setFilterTab] = useState<StoreFilterTab>('all');
  const [searchText, setSearchText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<StoreAccountEntry | null>(
    null
  );

  const entries = useMemo<StoreAccountEntry[]>(() => {
    const list: StoreAccountEntry[] = [];

    for (const s of students) {
      if (!isStudentArchivedToStore(s)) continue;
      const isDeleted = isStudentDeletedArchive(s);
      const sessionLabel = s.session || s.admissionYear || settings.academicSession;
      const subtitle = `${localizeClassName(s.className, language)} · ${tx(
        language,
        `Roll ${s.rollNumber}`,
        `রোল ${fmtDigits(s.rollNumber, 'bn')}`
      )} · ${tx(language, `Session ${sessionLabel}`, `সেশন ${fmtDigits(sessionLabel, 'bn')}`)}`;
      list.push({
        kind: 'student',
        id: s.id,
        fullName: s.fullName,
        fullNameBn: s.fullNameBn,
        avatarUrl: s.avatarUrl,
        phoneDisplay: formatDisplayMobile(s.normalizedPhone, s.phoneNumber),
        subtitle,
        archiveStatus: isDeleted ? 'deleted' : 'left',
        archiveDateISO: resolveArchiveDateISO(s.leftDate, s.updatedAt),
        note: stripDeletedArchiveMarker(s.leftReason),
        student: s,
      });
    }

    for (const m of staff) {
      if (!isStaffArchivedToStore(m)) continue;
      const isDeleted = isStaffDeletedArchive(m);
      list.push({
        kind: 'staff',
        id: m.id,
        fullName: m.fullName,
        fullNameBn: m.fullNameBn,
        avatarUrl: m.avatarUrl,
        phoneDisplay: formatDisplayMobile(m.normalizedPhone, m.phoneNumber),
        subtitle: localizeRole(m.roleType, language),
        archiveStatus: isDeleted ? 'deleted' : 'left',
        archiveDateISO: resolveArchiveDateISO(m.resignationDate, m.updatedAt),
        note: stripDeletedArchiveMarker(m.resignationReason),
        staffMember: m,
      });
    }

    return list.sort((a, b) => b.archiveDateISO.localeCompare(a.archiveDateISO));
  }, [language, settings.academicSession, staff, students]);

  const counts = useMemo(() => {
    let studentCount = 0;
    let staffCount = 0;
    let deletedCount = 0;
    let leftCount = 0;
    for (const item of entries) {
      if (item.kind === 'student') studentCount += 1;
      else staffCount += 1;
      if (item.archiveStatus === 'deleted') deletedCount += 1;
      else leftCount += 1;
    }
    return {
      all: entries.length,
      students: studentCount,
      staff: staffCount,
      deleted: deletedCount,
      left: leftCount,
    };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return entries.filter((item) => {
      if (filterTab === 'students' && item.kind !== 'student') return false;
      if (filterTab === 'staff' && item.kind !== 'staff') return false;
      if (filterTab === 'deleted' && item.archiveStatus !== 'deleted') return false;
      if (filterTab === 'left' && item.archiveStatus !== 'left') return false;
      if (!q) return true;
      return [
        item.fullName,
        item.fullNameBn,
        item.subtitle,
        item.phoneDisplay,
        item.note,
        item.archiveStatus === 'deleted' ? 'deleted' : 'left school',
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [entries, filterTab, searchText]);

  const handleRestore = async (entry: StoreAccountEntry) => {
    setBusyId(entry.id);
    try {
      if (entry.kind === 'student' && entry.student) {
        await restoreStudentFromStore(entry.student);
      } else if (entry.kind === 'staff' && entry.staffMember) {
        await restoreStaffFromStore(entry.staffMember);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to restore account', 'অ্যাকাউন্ট পুনরুদ্ধার করা যায়নি')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!permanentDeleteTarget) return;
    setBusyId(permanentDeleteTarget.id);
    try {
      if (permanentDeleteTarget.kind === 'student' && permanentDeleteTarget.student) {
        await deleteStudent(permanentDeleteTarget.student);
      } else if (permanentDeleteTarget.kind === 'staff' && permanentDeleteTarget.staffMember) {
        await deleteStaff(permanentDeleteTarget.staffMember);
      }
      setPermanentDeleteTarget(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to permanently delete account', 'অ্যাকাউন্ট স্থায়ীভাবে মুছা যায়নি')
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Summary Card */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-[#050505]">
                {tx(language, 'Store Account (Deleted & Left School)', 'স্টোর অ্যাকাউন্ট (ডিলিটেড ও স্কুল ত্যাগ)')}
              </h2>
              <p className="text-xs text-[#65676B] mt-0.5 leading-relaxed">
                {tx(
                  language,
                  'Every deleted account and Left School / Transferred Out student or teacher is stored here. These accounts are excluded from active lists, attendance sheets, mark entry, and Total Students.',
                  'ডিলিট করা ও স্কুল ত্যাগকারী সকল শিক্ষার্থী ও শিক্ষকের অ্যাকাউন্ট এখানে সংরক্ষিত থাকে। এগুলো সক্রিয় তালিকা, হাজিরা, নম্বর এন্ট্রি ও মোট শিক্ষার্থীর হিসাব থেকে বাদ থাকে।'
                )}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#F0F2F5] text-xs font-extrabold font-mono-num text-[#050505]">
            {fmtDigits(counts.all, language)} {tx(language, 'Stored', 'সংরক্ষিত')}
          </span>
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { key: 'all', labelEn: `All (${counts.all})`, labelBn: `সব (${fmtDigits(counts.all, 'bn')})` },
              { key: 'students', labelEn: `Students (${counts.students})`, labelBn: `শিক্ষার্থী (${fmtDigits(counts.students, 'bn')})` },
              { key: 'staff', labelEn: `Teachers & Staff (${counts.staff})`, labelBn: `শিক্ষক ও কর্মচারী (${fmtDigits(counts.staff, 'bn')})` },
              { key: 'deleted', labelEn: `Deleted (${counts.deleted})`, labelBn: `ডিলিটেড (${fmtDigits(counts.deleted, 'bn')})` },
              { key: 'left', labelEn: `Left School (${counts.left})`, labelBn: `স্কুল ত্যাগ (${fmtDigits(counts.left, 'bn')})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterTab(tab.key)}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition-colors ${
                filterTab === tab.key
                  ? 'bg-[#1877F2] text-white'
                  : 'bg-[#F0F2F5] text-[#65676B] hover:bg-[#E4E6EB] hover:text-[#050505]'
              }`}
            >
              {language === 'bn' ? tab.labelBn : tab.labelEn}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={tx(
              language,
              'Search by name, class, roll, or mobile...',
              'নাম, শ্রেণি, রোল বা মোবাইল নম্বর দিয়ে খুঁজুন...'
            )}
            className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
          />
        </div>
      </div>

      {/* Stored Accounts List */}
      {filteredEntries.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center space-y-2">
          <Archive className="w-8 h-8 text-[#BCC0C4] mx-auto" />
          <p className="text-sm font-bold text-[#050505]">
            {tx(language, 'No archived accounts found', 'কোনো সংরক্ষিত অ্যাকাউন্ট পাওয়া যায়নি')}
          </p>
          <p className="text-xs text-[#65676B]">
            {tx(
              language,
              'Deleted accounts and students or teachers marked as Left School will appear here.',
              'ডিলিট করা বা স্কুল ত্যাগকারী শিক্ষার্থী ও শিক্ষকদের অ্যাকাউন্ট এখানে দেখা যাবে।'
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredEntries.map((entry) => {
            const isBusy = busyId === entry.id;
            const primaryName = entry.fullNameBn || entry.fullName;
            const secondaryName = entry.fullNameBn && entry.fullName ? entry.fullName : '';
            return (
              <div
                key={`${entry.kind}:${entry.id}`}
                className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border border-[#E4E6EB] p-4 space-y-3"
              >
                <div className="flex items-start gap-3">
                  {entry.avatarUrl ? (
                    <img
                      src={entry.avatarUrl}
                      alt={primaryName}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover border border-[#E4E6EB] shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-[#F0F2F5] text-[#65676B] flex items-center justify-center shrink-0">
                      {entry.kind === 'student' ? (
                        <GraduationCap className="w-6 h-6 text-[#1877F2]" />
                      ) : (
                        <Users className="w-6 h-6 text-emerald-600" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-[#050505] truncate">
                          {primaryName}
                        </p>
                        {secondaryName && (
                          <p className="text-xs font-semibold text-[#65676B] truncate">
                            {secondaryName}
                          </p>
                        )}
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-extrabold shrink-0 border ${
                          entry.archiveStatus === 'deleted'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {entry.archiveStatus === 'deleted'
                          ? tx(language, 'Deleted', 'ডিলিটেড')
                          : tx(language, 'Left School', 'স্কুল ত্যাগ')}
                      </span>
                    </div>

                    <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-xs text-[#65676B]">
                      <span className="font-semibold text-[#050505]">{entry.subtitle}</span>
                      {entry.phoneDisplay && (
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Phone className="w-3 h-3 text-[#65676B]" />
                          {fmtDigits(entry.phoneDisplay, language)}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <Calendar className="w-3 h-3 text-[#65676B]" />
                        {tx(language, 'Archived:', 'সংরক্ষণের তারিখ:')}{' '}
                        {formatDateDMY(entry.archiveDateISO, language)}
                      </span>
                    </div>

                    {entry.note && (
                      <p className="text-[11px] text-[#65676B] bg-[#F8FAFC] border border-[#E4E6EB] rounded-lg px-2.5 py-1.5">
                        {entry.note}
                      </p>
                    )}
                  </div>
                </div>

                {/* Exactly Two Clear Action Buttons: Restore + Permanently Delete */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#F0F2F5]">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRestore(entry)}
                    className="min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>{tx(language, 'Restore', 'পুনরুদ্ধার করুন')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setPermanentDeleteTarget(entry)}
                    className="min-h-[40px] px-3 rounded-xl bg-[#E41E3F] hover:bg-[#C81936] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{tx(language, 'Permanently Delete', 'স্থায়ীভাবে মুছুন')}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(permanentDeleteTarget)}
        title={tx(language, 'Permanently Delete Account?', 'অ্যাকাউন্ট স্থায়ীভাবে মুছবেন?')}
        message={tx(
          language,
          'Are you sure? This account will be permanently deleted and cannot be restored.',
          'আপনি কি নিশ্চিত? এই অ্যাকাউন্টটি স্থায়ীভাবে মুছে যাবে এবং আর কখনো পুনরুদ্ধার করা যাবে না।'
        )}
        confirmLabel={tx(language, 'Permanently Delete', 'স্থায়ীভাবে মুছুন')}
        destructive
        busy={Boolean(permanentDeleteTarget && busyId === permanentDeleteTarget.id)}
        onCancel={() => !busyId && setPermanentDeleteTarget(null)}
        onConfirm={handleConfirmPermanentDelete}
      />
    </div>
  );
};
