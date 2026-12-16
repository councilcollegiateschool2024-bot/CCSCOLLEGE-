import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  FolderOpen,
  GraduationCap,
  Phone,
  Search,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeRole, tx } from '../lib/i18n';
import {
  formatDisplayMobile,
  isUserAssignedClassTeacherForClass,
  resolveAssignedClassTeacher,
  sortPersonnelHeadteacherFirst,
} from '../lib/utils';
import { CLASS_LIST } from '../types';
import { useDebouncedValue } from '../lib/useDebouncedValue';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onOpenClassList: (className: string) => void;
}

function digitsOnly(val?: string): string {
  return String(val || '').replace(/\D/g, '');
}

function matchesPhoneQuery(
  rawQuery: string,
  normalizedPhone?: string,
  phoneNumber?: string
): boolean {
  const qDigits = digitsOnly(rawQuery);
  if (qDigits.length < 3) return false;
  const candidates = [
    digitsOnly(normalizedPhone),
    digitsOnly(phoneNumber),
    digitsOnly(formatDisplayMobile(normalizedPhone, phoneNumber)),
  ].filter(Boolean);
  return candidates.some((c) => c.includes(qDigits));
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  onOpenClassList,
}) => {
  const {
    authUser,
    students,
    linkedStudents,
    staff,
    settings,
    language,
    effectiveRole,
    currentProfile,
    openEntityProfile,
  } = useSchool();

  const [queryText, setQueryText] = useState('');
  const debouncedQueryText = useDebouncedValue(queryText, 250);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, open]);

  // Strict role-based permission boundary
  const permissions = useMemo(() => {
    const isLeadership = ['headteacher', 'assistant_headteacher', 'admin'].includes(effectiveRole);
    const isTeacher = effectiveRole === 'teacher';
    const isAccountant = effectiveRole === 'accountant';
    const isStudentRole = effectiveRole === 'student';

    // Identify linked staff profile for Teachers / Staff
    const myStaff = staff.find(
      (m) =>
        (currentProfile?.normalizedPhone && m.normalizedPhone === currentProfile.normalizedPhone) ||
        (currentProfile?.uid && m.ownerId === currentProfile.uid && m.fullName === currentProfile.fullName)
    );

    const assignedClassSet = new Set<string>();
    if (isTeacher || effectiveRole === 'staff') {
      for (const cls of CLASS_LIST) {
        if (
          isUserAssignedClassTeacherForClass(settings, cls, authUser?.uid, currentProfile, staff)
        ) {
          assignedClassSet.add(cls);
        }
      }
      for (const cls of myStaff?.assignedClasses || []) {
        if (CLASS_LIST.includes(cls as (typeof CLASS_LIST)[number])) {
          assignedClassSet.add(cls);
        }
      }
    }

    // Permitted Students list
    let permittedStudents = students.filter((s) => s.status !== 'alumni' && s.status !== 'left');
    let permittedClasses: string[] = [...CLASS_LIST];
    let canViewMobile = true;
    let canSearchStaffPhones = true;

    if (isStudentRole) {
      // Strictly ONLY the student/guardian's own linked student records — never other students
      permittedStudents = linkedStudents;
      const ownClasses = Array.from(new Set(linkedStudents.map((s) => s.className).filter(Boolean)));
      permittedClasses = CLASS_LIST.filter((c) => ownClasses.includes(c));
      canViewMobile = false;
      canSearchStaffPhones = false;
    } else if (isTeacher) {
      // Class Teachers & Teachers see their assigned/permitted classes (or all classes if unassigned)
      if (assignedClassSet.size > 0) {
        permittedClasses = CLASS_LIST.filter((c) => assignedClassSet.has(c));
        permittedStudents = permittedStudents.filter((s) => assignedClassSet.has(s.className));
      }
    } else if (effectiveRole === 'staff') {
      // General non-teaching staff cannot browse unrestricted student private records unless assigned
      if (assignedClassSet.size > 0) {
        permittedClasses = CLASS_LIST.filter((c) => assignedClassSet.has(c));
        permittedStudents = permittedStudents.filter((s) => assignedClassSet.has(s.className));
      } else {
        permittedClasses = [];
        permittedStudents = [];
      }
    }

    // Permitted Staff / Teacher directory
    const sortedStaff = sortPersonnelHeadteacherFirst(staff.filter((m) => m.status === 'active'));
    const permittedStaff = isStudentRole
      ? sortedStaff.filter((m) =>
          ['headteacher', 'assistant_headteacher', 'teacher'].includes(m.roleType)
        )
      : sortedStaff;

    const scopeLabel = isLeadership
      ? tx(language, 'Full School Search (Admin / Leadership)', 'সম্পূর্ণ বিদ্যালয় অনুসন্ধান (অ্যাডমিন / নেতৃত্ব)')
      : isAccountant
        ? tx(language, 'Students, Teachers & Classes', 'শিক্ষার্থী, শিক্ষক ও শ্রেণি')
        : isTeacher
          ? assignedClassSet.size > 0
            ? tx(
                language,
                `Permitted Classes (${permittedClasses.join(', ')}) & Teachers`,
                `অনুমোদিত শ্রেণি (${permittedClasses.map((c) => localizeClassName(c, 'bn')).join(', ')}) ও শিক্ষক`
              )
            : tx(language, 'Classes, Students & Teachers Directory', 'শ্রেণি, শিক্ষার্থী ও শিক্ষক তালিকা')
          : isStudentRole
            ? tx(language, 'My Profile, Class & Public Teachers', 'আমার প্রোফাইল, শ্রেণি ও শিক্ষক তালিকা')
            : tx(language, 'Teachers & Staff Directory', 'শিক্ষক ও কর্মচারী তালিকা');

    return {
      isStudentRole,
      canViewMobile,
      canSearchStaffPhones,
      permittedStudents,
      permittedStaff,
      permittedClasses,
      scopeLabel,
    };
  }, [authUser?.uid, currentProfile, effectiveRole, language, linkedStudents, settings, staff, students]);

  const results = useMemo(() => {
    const raw = debouncedQueryText.trim();
    const q = raw.toLowerCase();

    const classEntries = permissions.permittedClasses.map((cls) => {
      const count = permissions.permittedStudents.filter((s) => s.className === cls).length;
      const teacher = resolveAssignedClassTeacher(settings, cls, staff);
      return {
        className: cls,
        labelBn: localizeClassName(cls, 'bn'),
        studentCount: count,
        teacherName: language === 'bn' ? teacher?.nameBn || teacher?.name || '' : teacher?.name || '',
      };
    });

    if (!q) {
      return {
        classes: classEntries.slice(0, 7),
        students: permissions.permittedStudents.slice(0, 5),
        staff: permissions.permittedStaff.slice(0, 5),
      };
    }

    const matchedClasses = classEntries.filter((c) =>
      [
        c.className,
        `class ${c.className}`,
        c.labelBn,
        c.teacherName,
      ]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(q))
    );

    const matchedStudents = permissions.permittedStudents.filter((s) => {
      const textHit = [
        s.fullName,
        s.fullNameBn,
        s.rollNumber,
        fmtDigits(s.rollNumber, 'bn'),
        s.guardianName,
        s.fatherName,
        s.fatherNameBn,
        s.motherName,
        s.motherNameBn,
        s.className,
        `class ${s.className}`,
        localizeClassName(s.className, 'bn'),
        ...(permissions.canViewMobile
          ? [s.phoneNumber, s.normalizedPhone, formatDisplayMobile(s.normalizedPhone, s.phoneNumber)]
          : []),
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));

      if (textHit) return true;
      if (permissions.canViewMobile && matchesPhoneQuery(raw, s.normalizedPhone, s.phoneNumber)) {
        return true;
      }
      return false;
    });

    const matchedStaff = permissions.permittedStaff.filter((m) => {
      const textHit = [
        m.fullName,
        m.fullNameBn,
        m.designation,
        m.qualification,
        m.roleType,
        localizeRole(m.roleType, 'bn'),
        ...(m.subjects || []),
        ...(m.assignedClasses || []),
        ...(m.assignedClasses || []).map((c) => localizeClassName(c, 'bn')),
        ...(permissions.canSearchStaffPhones
          ? [m.phoneNumber, m.normalizedPhone, formatDisplayMobile(m.normalizedPhone, m.phoneNumber)]
          : []),
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));

      if (textHit) return true;
      if (
        permissions.canSearchStaffPhones &&
        matchesPhoneQuery(raw, m.normalizedPhone, m.phoneNumber)
      ) {
        return true;
      }
      return false;
    });

    return {
      classes: matchedClasses,
      students: matchedStudents.slice(0, 25),
      staff: matchedStaff.slice(0, 25),
    };
  }, [debouncedQueryText, language, permissions, settings.classTeachers, staff]);

  if (!open) return null;

  const totalResults =
    results.classes.length + results.students.length + results.staff.length;

  const handleOpenStudent = (studentId: string) => {
    onClose();
    openEntityProfile({ kind: 'student', studentId });
  };

  const handleOpenStaff = (staffId: string) => {
    onClose();
    openEntityProfile({ kind: 'staff', staffId });
  };

  const handleOpenClass = (className: string) => {
    onClose();
    if (permissions.isStudentRole) {
      const ownStu = permissions.permittedStudents.find((s) => s.className === className);
      if (ownStu) {
        openEntityProfile({ kind: 'student', studentId: ownStu.id });
      }
      return;
    }
    onOpenClassList(className);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/45 flex flex-col items-center px-2 sm:px-4 pt-2 sm:pt-3 pb-4 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      role="dialog"
      aria-modal="true"
      aria-label={tx(language, 'Global School Search', 'বিদ্যালয় অনুসন্ধান')}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-[#E4E6EB] flex flex-col max-h-[92dvh]">
        {/* Expanded Instant Search Input Header */}
        <div className="p-3 sm:p-3.5 border-b border-[#E4E6EB] space-y-2">
          <div className="flex items-center gap-2">
            <div className="flex-1 relative">
              <Search className="w-4 h-4 text-[#1877F2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder=""
                className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#F0F2F5] text-sm font-medium text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
              {queryText && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryText('');
                    inputRef.current?.focus();
                  }}
                  className="w-7 h-7 rounded-full hover:bg-[#E4E6EB] flex items-center justify-center text-[#65676B] absolute right-2 top-1/2 -translate-y-1/2"
                  aria-label={tx(language, 'Clear search', 'অনুসন্ধান মুছুন')}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] shrink-0 transition-colors"
            >
              {tx(language, 'Close', 'বন্ধ')}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[#65676B] px-1">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1877F2] truncate">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{permissions.scopeLabel}</span>
            </span>
            <span className="font-mono-num font-bold shrink-0">
              {fmtDigits(totalResults, language)} {tx(language, 'matches', 'টি ফলাফল')}
            </span>
          </div>
        </div>

        {/* Instant Categorized Search Results */}
        <div className="flex-1 min-h-0 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain pb-[120px] divide-y divide-[#E4E6EB]">
          {totalResults === 0 ? (
            <div className="px-6 py-10 text-center space-y-1.5">
              <Search className="w-8 h-8 text-[#CED0D4] mx-auto" />
              <p className="text-sm font-bold text-[#050505]">
                {tx(language, 'No matching records found', 'কোনো মিল পাওয়া যায়নি')}
              </p>
              <p className="text-xs text-[#65676B]">
                {tx(
                  language,
                  'Try searching by English/Bangla name, roll number, guardian name, mobile number, or class name (Play–Five).',
                  'ইংরেজি/বাংলা নাম, রোল নম্বর, অভিভাবকের নাম, মোবাইল নম্বর বা শ্রেণির নাম (প্লে–পঞ্চম) দিয়ে খুঁজুন।'
                )}
              </p>
            </div>
          ) : (
            <>
              {/* 1. Classes Section (Click opens Class Student List directly) */}
              {results.classes.length > 0 && (
                <section className="p-3 sm:p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#65676B] flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                      {tx(language, 'Classes', 'শ্রেণিসমূহ')} ({fmtDigits(results.classes.length, language)})
                    </h3>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {results.classes.map((cls) => (
                      <button
                        key={cls.className}
                        type="button"
                        onClick={() => handleOpenClass(cls.className)}
                        className="p-2.5 rounded-xl bg-[#F7F8FA] hover:bg-[#E7F3FF] border border-[#E4E6EB] hover:border-[#BFD9FF] text-left transition-colors group"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-extrabold text-[#050505] group-hover:text-[#1877F2]">
                            {localizeClassName(cls.className, language)}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-[#65676B] group-hover:text-[#1877F2]" />
                        </div>
                        <p className="text-[11px] text-[#65676B] mt-0.5 font-mono-num">
                          {fmtDigits(cls.studentCount, language)}{' '}
                          {permissions.isStudentRole
                            ? tx(language, 'Linked Profile', 'নিজস্ব প্রোফাইল')
                            : tx(language, 'Students', 'জন শিক্ষার্থী')}
                        </p>
                        {cls.teacherName && (
                          <p className="text-[10px] text-[#1877F2] font-semibold truncate mt-0.5">
                            {cls.teacherName}
                          </p>
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* 2. Students Section (Click opens full Student Profile directly) */}
              {results.students.length > 0 && (
                <section className="py-2">
                  <div className="px-4 py-1.5 flex items-center justify-between">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#65676B] flex items-center gap-1.5">
                      <GraduationCap className="w-3.5 h-3.5 text-[#1877F2]" />
                      {permissions.isStudentRole
                        ? tx(language, 'My Student Profile', 'আমার শিক্ষার্থী প্রোফাইল')
                        : tx(language, 'Students & Guardians', 'শিক্ষার্থী ও অভিভাবক')}{' '}
                      ({fmtDigits(results.students.length, language)})
                    </h3>
                  </div>
                  <div className="divide-y divide-[#F0F2F5]">
                    {results.students.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleOpenStudent(s.id)}
                        className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-[#F7F8FA] text-left transition-colors"
                      >
                        {s.avatarUrl ? (
                          <img
                            src={s.avatarUrl}
                            alt={s.fullName}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center font-bold text-sm shrink-0">
                            {s.fullName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-bold text-[#050505] truncate">
                              {language === 'bn' && s.fullNameBn ? s.fullNameBn : s.fullName}
                            </p>
                            {language === 'en' && s.fullNameBn && (
                              <span className="text-xs text-[#65676B] truncate">({s.fullNameBn})</span>
                            )}
                          </div>
                          <p className="text-xs text-[#65676B] truncate">
                            {localizeClassName(s.className, language)} ·{' '}
                            {tx(language, 'Roll', 'রোল')} {fmtDigits(s.rollNumber, language)} ·{' '}
                            {tx(language, 'Guardian:', 'অভিভাবক:')} {s.guardianName}
                          </p>
                        </div>
                        {permissions.canViewMobile && (
                          <span className="hidden sm:inline-flex items-center gap-1 text-xs font-mono-num text-[#65676B] shrink-0">
                            <Phone className="w-3.5 h-3.5" />
                            {formatDisplayMobile(s.normalizedPhone, s.phoneNumber)}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-[#8A8D91] shrink-0" />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* 3. Teachers & Staff Section (Click opens full Teacher/Staff Profile directly) */}
              {results.staff.length > 0 && (
                <section className="py-2">
                  <div className="px-4 py-1.5 flex items-center justify-between">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#65676B] flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-emerald-600" />
                      {permissions.isStudentRole
                        ? tx(language, 'Teachers Directory', 'শিক্ষক তালিকা')
                        : tx(language, 'Teachers & Staff', 'শিক্ষক ও কর্মচারী')}{' '}
                      ({fmtDigits(results.staff.length, language)})
                    </h3>
                  </div>
                  <div className="divide-y divide-[#F0F2F5]">
                    {results.staff.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleOpenStaff(m.id)}
                        className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-[#F7F8FA] text-left transition-colors"
                      >
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt={m.fullName}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                          />
                        ) : (
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                              m.roleType === 'headteacher'
                                ? 'bg-[#1877F2] text-white'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            <User className="w-5 h-5" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-bold text-[#050505] truncate">
                              {language === 'bn' && m.fullNameBn ? m.fullNameBn : m.fullName}
                            </p>
                            {m.roleType === 'headteacher' && (
                              <span className="text-[10px] font-bold text-white bg-[#1877F2] px-2 py-0.5 rounded-md">
                                {localizeRole('headteacher', language)}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#65676B] truncate">
                            {localizeRole(m.roleType, language)}
                            {m.qualification ? ` · ${m.qualification}` : ''}
                          </p>
                        </div>
                        {permissions.canViewMobile && (
                          <span className="hidden sm:inline-flex items-center gap-1 text-xs font-mono-num text-[#65676B] shrink-0">
                            <Phone className="w-3.5 h-3.5" />
                            {formatDisplayMobile(m.normalizedPhone, m.phoneNumber)}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-[#8A8D91] shrink-0" />
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
