import React, { useEffect, useMemo, useState } from 'react';
import { ShieldAlert, X, UserCheck, AlertCircle } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, localizeClassName, localizeRole, tx } from '../lib/i18n';
import { compareRollAsc, formatDateDMY, sortPersonnelHeadteacherFirst } from '../lib/utils';
import { CLASS_LIST } from '../types';

export interface BypassTargetPreset {
  targetType: 'student' | 'staff';
  targetId: string;
  targetName: string;
  className?: string;
  rollNumber?: string;
  roleType?: string;
}

interface BypassPresentModalProps {
  open: boolean;
  onClose: () => void;
  date: string;
  presetTarget?: BypassTargetPreset | null;
}

export const BypassPresentModal: React.FC<BypassPresentModalProps> = ({
  open,
  onClose,
  date,
  presetTarget = null,
}) => {
  const { students, staff, markBypassPresent, language, effectiveRole } = useSchool();
  const canBypass = effectiveRole === 'headteacher' || effectiveRole === 'admin';

  const [category, setCategory] = useState<'student' | 'staff'>('student');
  const [selectedClass, setSelectedClass] = useState<string>(CLASS_LIST[0]);
  const [selectedPersonId, setSelectedPersonId] = useState<string>('');
  const [reason, setReason] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => s.status === 'active' && s.className === selectedClass)
        .sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber)),
    [students, selectedClass]
  );

  const activeStaff = useMemo(
    () => sortPersonnelHeadteacherFirst(staff.filter((s) => s.status === 'active')),
    [staff]
  );

  useEffect(() => {
    if (!open) return;
    setReason('');
    setErrorMsg('');
    if (presetTarget) {
      setCategory(presetTarget.targetType);
      if (presetTarget.className) setSelectedClass(presetTarget.className);
      setSelectedPersonId(presetTarget.targetId);
    } else {
      setCategory('student');
      setSelectedClass(CLASS_LIST[0]);
      setSelectedPersonId('');
    }
  }, [open, presetTarget]);

  useEffect(() => {
    if (presetTarget) return;
    if (category === 'student') {
      if (activeStudents.length > 0 && !activeStudents.some((s) => s.id === selectedPersonId)) {
        setSelectedPersonId(activeStudents[0].id);
      } else if (activeStudents.length === 0) {
        setSelectedPersonId('');
      }
    } else {
      if (activeStaff.length > 0 && !activeStaff.some((s) => s.id === selectedPersonId)) {
        setSelectedPersonId(activeStaff[0].id);
      } else if (activeStaff.length === 0) {
        setSelectedPersonId('');
      }
    }
  }, [activeStaff, activeStudents, category, presetTarget, selectedPersonId]);

  if (!open || !canBypass) return null;

  const resolvedTarget: BypassTargetPreset | null = (() => {
    if (presetTarget) return presetTarget;
    if (category === 'student') {
      const stu = activeStudents.find((s) => s.id === selectedPersonId);
      if (!stu) return null;
      return {
        targetType: 'student',
        targetId: stu.id,
        targetName: stu.fullName,
        className: stu.className,
        rollNumber: stu.rollNumber,
      };
    }
    const member = activeStaff.find((s) => s.id === selectedPersonId);
    if (!member) return null;
    return {
      targetType: 'staff',
      targetId: member.id,
      targetName: member.fullName,
      roleType: member.roleType,
    };
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmedReason = reason.trim();
    if (!resolvedTarget) {
      setErrorMsg(
        tx(language, 'Please select a student or staff member.', 'অনুগ্রহ করে একজন শিক্ষার্থী বা শিক্ষক/কর্মচারী নির্বাচন করুন।')
      );
      return;
    }
    if (trimmedReason.length < 2) {
      setErrorMsg(
        tx(
          language,
          'Mandatory Reason is required to mark Bypass Present.',
          'বিশেষ উপস্থিতি দেওয়ার জন্য কারণ উল্লেখ করা বাধ্যতামূলক।'
        )
      );
      return;
    }
    setSubmitting(true);
    try {
      await markBypassPresent({
        ...resolvedTarget,
        date,
        bypassReason: trimmedReason,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : tx(language, 'Failed to save Bypass Present.', 'বিশেষ উপস্থিতি সংরক্ষণ ব্যর্থ হয়েছে।'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-sm overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md max-h-[100dvh] sm:max-h-[92dvh] flex flex-col rounded-2xl border border-amber-200 bg-white shadow-2xl my-auto">
        <div className="flex items-center justify-between rounded-t-2xl border-b border-amber-100 bg-amber-50/90 px-4 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">
                {tx(language, 'Bypass Present', 'বিলম্বিত / বিশেষ উপস্থিতি')}
              </h3>
              <p className="text-[11px] font-medium text-amber-800">
                {tx(language, 'Admin & Headteacher Authorization Only', 'শুধুমাত্র অ্যাডমিন ও প্রধান শিক্ষকের অনুমতি')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-amber-100 hover:text-slate-800"
            aria-label={tx(language, 'Close', 'বন্ধ করুন')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain space-y-3.5 p-4 pb-[120px]">
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-semibold text-slate-600">
              {tx(language, 'Attendance Date', 'হাজিরার তারিখ')}
            </span>
            <span className="font-extrabold text-slate-900">{formatDateDMY(date, language)}</span>
          </div>

          {presetTarget ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
              <p className="text-[11px] font-bold text-emerald-700">
                {presetTarget.targetType === 'student'
                  ? tx(language, 'Selected Student', 'নির্বাচিত শিক্ষার্থী')
                  : tx(language, 'Selected Teacher / Staff', 'নির্বাচিত শিক্ষক / কর্মচারী')}
              </p>
              <p className="text-sm font-extrabold text-slate-900">{presetTarget.targetName}</p>
              {presetTarget.className && (
                <p className="text-[11px] text-slate-600">
                  {localizeClassName(presetTarget.className, language)}
                  {presetTarget.rollNumber
                    ? ` · ${tx(language, 'Roll', 'রোল')} ${fmtDigits(presetTarget.rollNumber, language)}`
                    : ''}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {tx(language, 'Category', 'বিভাগ')}
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as 'student' | 'staff')}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-amber-500"
                >
                  <option value="student">{tx(language, 'Student', 'শিক্ষার্থী')}</option>
                  <option value="staff">{tx(language, 'Teacher & Staff', 'শিক্ষক ও কর্মচারী')}</option>
                </select>
              </div>

              {category === 'student' && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    {tx(language, 'Class', 'শ্রেণি')}
                  </label>
                  <select
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-amber-500"
                  >
                    {CLASS_LIST.map((cls) => (
                      <option key={cls} value={cls}>
                        {localizeClassName(cls, language)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {category === 'student'
                    ? tx(language, 'Select Student', 'শিক্ষার্থী নির্বাচন করুন')
                    : tx(language, 'Select Teacher / Staff', 'শিক্ষক / কর্মচারী নির্বাচন করুন')}
                </label>
                <select
                  value={selectedPersonId}
                  onChange={(e) => setSelectedPersonId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-amber-500"
                >
                  {category === 'student' ? (
                    activeStudents.length === 0 ? (
                      <option value="">
                        {tx(language, 'No active students in this class', 'এই শ্রেণিতে কোনো শিক্ষার্থী নেই')}
                      </option>
                    ) : (
                      activeStudents.map((stu) => (
                        <option key={stu.id} value={stu.id}>
                          {tx(language, 'Roll', 'রোল')} {fmtDigits(stu.rollNumber, language)} — {stu.fullName}
                        </option>
                      ))
                    )
                  ) : activeStaff.length === 0 ? (
                    <option value="">
                      {tx(language, 'No active teachers or staff found', 'কোনো শিক্ষক বা কর্মচারী পাওয়া যায়নি')}
                    </option>
                  ) : (
                    activeStaff.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({localizeRole(m.roleType, language)})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              {tx(language, 'Mandatory Reason', 'কারণ উল্লেখ করা বাধ্যতামূলক')}{' '}
              <span className="text-rose-600">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={tx(
                language,
                'Enter the exact reason for approving late / special attendance...',
                'বিলম্বিত বা বিশেষ উপস্থিতির সঠিক কারণ লিখুন...'
              )}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-amber-500"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {tx(
                language,
                'This reason will be permanently displayed in the Attendance Report for transparency.',
                'স্বচ্ছতার জন্য এই কারণটি হাজিরা রিপোর্টে স্থায়ীভাবে প্রদর্শিত হবে।'
              )}
            </p>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              {tx(language, 'Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              disabled={submitting || !resolvedTarget}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {submitting
                ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                : tx(language, 'Confirm Bypass Present', 'বিশেষ উপস্থিতি নিশ্চিত করুন')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
