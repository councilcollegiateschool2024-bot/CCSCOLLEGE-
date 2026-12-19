import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  GitMerge,
  Phone,
  ShieldAlert,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  getMatchedFieldLabel,
  type AccountMatchField,
  type MatchedAccountSnapshot,
} from '../lib/accountMatchDetector';
import { normalizeBdPhone, toSubscriberNumber } from '../lib/phone';

const CLASS_OPTIONS = [
  'Play',
  'Nursery',
  'KG',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
];

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const AccountMatchReviewModal: React.FC = () => {
  const {
    language,
    effectiveRole,
    accountMatchPairs,
    activeAccountMatchPairKey,
    openAccountMatchReview,
    closeAccountMatchReview,
    keepBothMatchedAccounts,
    manualMergeOrRemoveDuplicateAccount,
    updateStudent,
    updateStaff,
    updateUserAccount,
    updateAdmission,
    pushToast,
  } = useSchool();

  const isBn = language === 'bn';
  const isHeadteacherOrAdmin = effectiveRole === 'headteacher' || effectiveRole === 'admin';

  const pair = useMemo(
    () => accountMatchPairs.find((p) => p.pairKey === activeAccountMatchPairKey) || null,
    [accountMatchPairs, activeAccountMatchPairKey]
  );

  const [panelMode, setPanelMode] = useState<'none' | 'edit' | 'merge_remove'>('none');
  const [editTarget, setEditTarget] = useState<'A' | 'B'>('A');
  const [keepChoice, setKeepChoice] = useState<'A' | 'B'>('A');
  const [mergeMode, setMergeMode] = useState<'merge' | 'remove'>('merge');
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  // Edit form fields
  const [editFullName, setEditFullName] = useState('');
  const [editFullNameBn, setEditFullNameBn] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editClassName, setEditClassName] = useState('');
  const [editSection, setEditSection] = useState('');
  const [editRollNumber, setEditRollNumber] = useState('');
  const [editFatherName, setEditFatherName] = useState('');
  const [editMotherName, setEditMotherName] = useState('');
  const [editIdentityNo, setEditIdentityNo] = useState('');
  const [editDesignation, setEditDesignation] = useState('');

  // Reset sub-panels whenever active pair changes
  useEffect(() => {
    setPanelMode('none');
    setEditTarget('A');
    setKeepChoice('A');
    setConfirmChecked(false);
    setBusy(false);
    if (pair) {
      const canMergeKinds =
        pair.accountA.kind === pair.accountB.kind &&
        (pair.accountA.kind === 'student' || pair.accountA.kind === 'staff');
      setMergeMode(canMergeKinds ? 'merge' : 'remove');
    }
  }, [activeAccountMatchPairKey, pair?.pairKey]);

  // Populate edit form when opening edit panel or switching A/B
  useEffect(() => {
    if (!pair || panelMode !== 'edit') return;
    const target = editTarget === 'A' ? pair.accountA : pair.accountB;
    setEditFullName(target.fullName || '');
    setEditFullNameBn(target.fullNameBn || '');
    setEditPhone(target.phoneDisplay || '');
    setEditClassName(target.className || '');
    setEditSection(target.section || 'A');
    setEditRollNumber(target.rollNumber || '');
    setEditFatherName(target.fatherName || '');
    setEditMotherName(target.motherName || '');
    setEditIdentityNo(target.identityNumber || '');
    setEditDesignation(target.designation || '');
  }, [editTarget, pair, panelMode]);

  if (!activeAccountMatchPairKey) return null;

  const matchedFieldSet = new Set<AccountMatchField>(
    pair ? pair.matchedFields.map((m) => m.field) : []
  );

  const canMergeSameKind = Boolean(
    pair &&
      pair.accountA.kind === pair.accountB.kind &&
      (pair.accountA.kind === 'student' || pair.accountA.kind === 'staff')
  );

  const handleKeepBoth = async () => {
    if (!pair || busy) return;
    setBusy(true);
    try {
      await keepBothMatchedAccounts(pair.pairKey);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pair || busy) return;
    const target = editTarget === 'A' ? pair.accountA : pair.accountB;
    const trimmedName = editFullName.trim();
    if (!trimmedName) {
      pushToast('error', isBn ? 'নাম খালি রাখা যাবে না।' : 'Full name cannot be empty.');
      return;
    }

    const cleanBdPhone = normalizeBdPhone(editPhone);
    const subscriber = cleanBdPhone ? toSubscriberNumber(cleanBdPhone, '+880') : editPhone.trim();

    setBusy(true);
    try {
      if (target.kind === 'student') {
        await updateStudent(target.id, {
          fullName: trimmedName,
          fullNameBn: editFullNameBn.trim() || undefined,
          className: editClassName.trim() || target.className || 'Play',
          section: editSection.trim() || target.section || 'A',
          rollNumber: editRollNumber.trim() || target.rollNumber || '',
          fatherName: editFatherName.trim() || undefined,
          motherName: editMotherName.trim() || undefined,
          birthCertificateNo: editIdentityNo.trim() || undefined,
          ...(subscriber
            ? {
                phoneCode: '+880',
                phoneNumber: subscriber,
              }
            : {}),
        });
      } else if (target.kind === 'staff') {
        await updateStaff(target.id, {
          fullName: trimmedName,
          fullNameBn: editFullNameBn.trim() || undefined,
          designation: editDesignation.trim() || target.designation,
          fatherName: editFatherName.trim() || undefined,
          motherName: editMotherName.trim() || undefined,
          nidNumber: editIdentityNo.trim() || undefined,
          ...(subscriber
            ? {
                phoneCode: '+880',
                phoneNumber: subscriber,
              }
            : {}),
        });
      } else if (target.kind === 'user') {
        await updateUserAccount(target.id, {
          fullName: trimmedName,
          fullNameBn: editFullNameBn.trim() || undefined,
          designation: editDesignation.trim() || target.designation,
          studentClass: editClassName.trim() || target.className,
          studentRoll: editRollNumber.trim() || target.rollNumber,
          fatherName: editFatherName.trim() || undefined,
          motherName: editMotherName.trim() || undefined,
          nidNumber: editIdentityNo.trim() || undefined,
          ...(subscriber
            ? {
                phoneCode: '+880',
                phoneNumber: subscriber,
              }
            : {}),
        });
      } else if (target.kind === 'admission') {
        await updateAdmission(target.id, {
          applicantName: trimmedName,
          applicantNameBn: editFullNameBn.trim() || undefined,
          appliedClass: editClassName.trim() || target.className || 'Play',
          fatherName: editFatherName.trim() || undefined,
          motherName: editMotherName.trim() || undefined,
          birthCertificateNo: editIdentityNo.trim() || undefined,
          ...(subscriber
            ? {
                guardianPhoneCode: '+880',
                guardianPhoneNumber: subscriber,
              }
            : {}),
        });
      }
      pushToast(
        'success',
        isBn ? 'অ্যাকাউন্টের তথ্য সফলভাবে আপডেট হয়েছে।' : 'Account details updated successfully.'
      );
      setPanelMode('none');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : isBn ? 'তথ্য আপডেট করতে ব্যর্থ।' : 'Failed to update account details.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmManualMergeOrRemove = async () => {
    if (!pair || busy || !confirmChecked) return;
    const keepAccount = keepChoice === 'A' ? pair.accountA : pair.accountB;
    const removeAccount = keepChoice === 'A' ? pair.accountB : pair.accountA;
    const effectiveMode = canMergeSameKind ? mergeMode : 'remove';

    setBusy(true);
    try {
      await manualMergeOrRemoveDuplicateAccount({
        mode: effectiveMode,
        keep: { kind: keepAccount.kind, id: keepAccount.id },
        remove: { kind: removeAccount.kind, id: removeAccount.id },
        confirmedByHeadteacher: true,
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : isBn
            ? 'অ্যাকাউন্ট মার্জ/মুছে ফেলতে ব্যর্থ হয়েছে।'
            : 'Failed to merge or remove duplicate account.'
      );
    } finally {
      setBusy(false);
    }
  };

  const renderAccountCard = (label: 'A' | 'B', acc: MatchedAccountSnapshot) => {
    const isNameMatched = matchedFieldSet.has('name');
    const isPhoneMatched = matchedFieldSet.has('phone');
    const isClassRollMatched = matchedFieldSet.has('class_roll');
    const isIdMatched = matchedFieldSet.has('identity_doc');
    const isDobMatched = matchedFieldSet.has('dob');

    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            {acc.avatarUrl ? (
              <img
                src={acc.avatarUrl}
                alt={acc.fullName}
                className="h-12 w-12 rounded-xl object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-base font-bold text-slate-700 border border-slate-200">
                {(acc.fullName || label).charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                  {isBn ? `অ্যাকাউন্ট ${label}` : `Account ${label}`}
                </span>
                <span className="inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                  {isBn ? acc.roleLabelBn : acc.roleLabel}
                </span>
                {acc.status && (
                  <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 capitalize">
                    {acc.status}
                  </span>
                )}
              </div>
              <h4
                className={`mt-1 text-sm font-bold truncate ${
                  isNameMatched
                    ? 'text-amber-900 bg-amber-100/80 px-1.5 py-0.5 rounded inline-block'
                    : 'text-slate-900'
                }`}
              >
                {acc.fullName || '—'}
              </h4>
              {acc.fullNameBn && (
                <p className="text-xs text-slate-500 truncate">{acc.fullNameBn}</p>
              )}
            </div>
          </div>
        </div>

        <dl className="mt-3 space-y-2 text-xs">
          <div
            className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
              isPhoneMatched ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50'
            }`}
          >
            <dt className="text-slate-500 font-medium flex items-center gap-1">
              <Phone className="h-3.5 w-3.5" />
              {isBn ? 'মোবাইল' : 'Phone'}
            </dt>
            <dd className={`font-semibold ${isPhoneMatched ? 'text-amber-900' : 'text-slate-800'}`}>
              {acc.phoneDisplay || '—'}
            </dd>
          </div>

          {(acc.className || acc.rollNumber || acc.kind === 'student' || acc.kind === 'admission') && (
            <div
              className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
                isClassRollMatched ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50'
              }`}
            >
              <dt className="text-slate-500 font-medium">
                {isBn ? 'শ্রেণি / রোল / সেশন' : 'Class / Roll / Session'}
              </dt>
              <dd
                className={`font-semibold text-right ${
                  isClassRollMatched ? 'text-amber-900' : 'text-slate-800'
                }`}
              >
                {acc.className || '—'}
                {acc.section ? ` (${acc.section})` : ''}
                {acc.rollNumber ? ` · Roll ${acc.rollNumber}` : ''}
                {acc.session ? ` · ${acc.session}` : ''}
              </dd>
            </div>
          )}

          {acc.designation && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
              <dt className="text-slate-500 font-medium">{isBn ? 'পদবি' : 'Designation'}</dt>
              <dd className="font-semibold text-slate-800 text-right">{acc.designation}</dd>
            </div>
          )}

          {(acc.fatherName || acc.motherName || acc.guardianName) && (
            <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 space-y-1">
              {acc.fatherName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">{isBn ? 'পিতার নাম' : "Father's Name"}</span>
                  <span className="font-medium text-slate-800 text-right">{acc.fatherName}</span>
                </div>
              )}
              {acc.motherName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">{isBn ? 'মাতার নাম' : "Mother's Name"}</span>
                  <span className="font-medium text-slate-800 text-right">{acc.motherName}</span>
                </div>
              )}
              {acc.guardianName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">{isBn ? 'অভিভাবক' : 'Guardian'}</span>
                  <span className="font-medium text-slate-800 text-right">{acc.guardianName}</span>
                </div>
              )}
            </div>
          )}

          <div
            className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
              isIdMatched ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50'
            }`}
          >
            <dt className="text-slate-500 font-medium">
              {acc.identityDocLabel || (isBn ? 'জন্ম নিবন্ধন / এনআইডি' : 'Birth Cert / NID')}
            </dt>
            <dd className={`font-semibold ${isIdMatched ? 'text-amber-900' : 'text-slate-800'}`}>
              {acc.identityNumber || '—'}
            </dd>
          </div>

          {acc.dateOfBirth && (
            <div
              className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
                isDobMatched ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50'
              }`}
            >
              <dt className="text-slate-500 font-medium">{isBn ? 'জন্ম তারিখ' : 'Date of Birth'}</dt>
              <dd className={`font-semibold ${isDobMatched ? 'text-amber-900' : 'text-slate-800'}`}>
                {acc.dateOfBirth}
              </dd>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
            <dt className="text-slate-500 font-medium">{isBn ? 'রেকর্ড আইডি' : 'Record ID'}</dt>
            <dd className="font-mono text-[11px] text-slate-600 truncate max-w-[160px]" title={acc.id}>
              {acc.id}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
            <dt className="text-slate-500 font-medium">{isBn ? 'সর্বশেষ আপডেট' : 'Last Updated'}</dt>
            <dd className="text-slate-700">{formatShortDate(acc.updatedAt || acc.createdAt)}</dd>
          </div>
        </dl>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-200 bg-slate-50 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-amber-600 to-orange-600 px-5 py-4 text-white">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20">
              <ShieldAlert className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold leading-snug">
                {isBn
                  ? 'সম্ভাব্য মিল / ডুপ্লিকেট অ্যাকাউন্ট পর্যালোচনা'
                  : 'Duplicate / Match Review (Headteacher Decision Only)'}
              </h2>
              <p className="mt-0.5 text-xs text-amber-50">
                {isBn
                  ? 'কোনো অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে মুছে ফেলা বা মার্জ করা হয়নি। শুধুমাত্র আপনার চূড়ান্ত সিদ্ধান্ত কার্যকর হবে।'
                  : 'No account was auto-deleted or auto-merged. Both accounts remain safely intact until you decide.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAccountMatchReview}
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/20 transition"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {!pair ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center space-y-3">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
              <h3 className="text-base font-bold text-emerald-950">
                {isBn ? 'এই সতর্কতাটি ইতিমধ্যে সমাধান হয়েছে' : 'This match alert has already been resolved'}
              </h3>
              <p className="text-xs text-emerald-800 max-w-md mx-auto">
                {isBn
                  ? 'উভয় অ্যাকাউন্ট রাখা হয়েছে অথবা তথ্য সংশোধন/সমাধান করা হয়েছে।'
                  : 'The matched accounts were already marked to keep both, edited, or resolved.'}
              </p>
              <div className="flex items-center justify-center gap-2 pt-2">
                {accountMatchPairs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openAccountMatchReview(accountMatchPairs[0].pairKey)}
                    className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700"
                  >
                    {isBn
                      ? `পরবর্তী মিল দেখুন (${accountMatchPairs.length})`
                      : `Review Next Match (${accountMatchPairs.length})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeAccountMatchReview}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {isBn ? 'বন্ধ করুন' : 'Close'}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Matched fields summary */}
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    {isBn
                      ? 'যে তথ্যগুলোতে মিল পাওয়া গেছে:'
                      : 'Matched Information Detected:'}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {pair.matchedFields.map((mf) => (
                    <span
                      key={`${mf.field}:${mf.value}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950 shadow-2xs"
                    >
                      <span className="text-amber-700">
                        {getMatchedFieldLabel(mf.field, isBn ? 'bn' : 'en')}:
                      </span>
                      <span>{mf.value}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Side-by-side comparison */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {renderAccountCard('A', pair.accountA)}
                {renderAccountCard('B', pair.accountB)}
              </div>

              {/* Three Manual Action Buttons (Headteacher / Admin only) */}
              {isHeadteacherOrAdmin ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {/* 1. Keep Both Accounts */}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleKeepBoth()}
                      className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60 transition"
                    >
                      <UserCheck className="h-4 w-4 shrink-0" />
                      <span>{isBn ? 'উভয় অ্যাকাউন্ট রাখুন' : 'Keep Both Accounts'}</span>
                    </button>

                    {/* 2. Edit Details */}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPanelMode((curr) => (curr === 'edit' ? 'none' : 'edit'))}
                      className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs sm:text-sm font-bold shadow-sm transition ${
                        panelMode === 'edit'
                          ? 'bg-indigo-700 text-white ring-2 ring-indigo-300'
                          : 'bg-indigo-600 text-white hover:bg-indigo-700'
                      }`}
                    >
                      <Edit3 className="h-4 w-4 shrink-0" />
                      <span>{isBn ? 'তথ্য সংশোধন করুন' : 'Edit Details'}</span>
                    </button>

                    {/* 3. Manually Remove / Merge Duplicate */}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setConfirmChecked(false);
                        setPanelMode((curr) => (curr === 'merge_remove' ? 'none' : 'merge_remove'));
                      }}
                      className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs sm:text-sm font-bold shadow-sm transition ${
                        panelMode === 'merge_remove'
                          ? 'bg-rose-700 text-white ring-2 ring-rose-300'
                          : 'bg-rose-600 text-white hover:bg-rose-700'
                      }`}
                    >
                      <GitMerge className="h-4 w-4 shrink-0" />
                      <span>
                        {isBn ? 'ম্যানুয়ালি মার্জ / মুছুন' : 'Manually Remove / Merge'}
                      </span>
                    </button>
                  </div>

                  {/* Helper hint for siblings */}
                  {panelMode === 'none' && matchedFieldSet.has('phone') && (
                    <p className="text-[11px] text-slate-500 text-center">
                      {isBn
                        ? 'টিপস: সহোদর ভাই-বোন একই অভিভাবকের মোবাইল নম্বর ব্যবহার করলে "উভয় অ্যাকাউন্ট রাখুন" চাপুন — সতর্কতাটি সরে যাবে।'
                        : 'Tip: If these are siblings sharing a guardian mobile number, click "Keep Both Accounts" to clear the warning safely.'}
                    </p>
                  )}

                  {/* Inline Edit Details Panel */}
                  {panelMode === 'edit' && (
                    <form
                      onSubmit={(e) => void handleSaveEdit(e)}
                      className="rounded-2xl border border-indigo-200 bg-white p-4 space-y-3 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <h4 className="text-sm font-bold text-indigo-950">
                          {isBn ? 'কোন অ্যাকাউন্টের তথ্য সংশোধন করবেন?' : 'Edit Account Details'}
                        </h4>
                        <div className="inline-flex rounded-lg bg-slate-100 p-1">
                          <button
                            type="button"
                            onClick={() => setEditTarget('A')}
                            className={`rounded-md px-3 py-1 text-xs font-bold transition ${
                              editTarget === 'A'
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {isBn ? 'অ্যাকাউন্ট A' : 'Account A'}: {pair.accountA.fullName}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditTarget('B')}
                            className={`rounded-md px-3 py-1 text-xs font-bold transition ${
                              editTarget === 'B'
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {isBn ? 'অ্যাকাউন্ট B' : 'Account B'}: {pair.accountB.fullName}
                          </button>
                        </div>
                      </div>

                      {(() => {
                        const target = editTarget === 'A' ? pair.accountA : pair.accountB;
                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">
                                {isBn ? 'পূর্ণ নাম (ইংরেজি)' : 'Full Name (English)'}
                              </label>
                              <input
                                type="text"
                                value={editFullName}
                                onChange={(e) => setEditFullName(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                                required
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">
                                {isBn ? 'পূর্ণ নাম (বাংলা)' : 'Full Name (Bangla)'}
                              </label>
                              <input
                                type="text"
                                value={editFullNameBn}
                                onChange={(e) => setEditFullNameBn(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">
                                {isBn ? 'মোবাইল নম্বর' : 'Mobile Number'}
                              </label>
                              <input
                                type="text"
                                value={editPhone}
                                onChange={(e) => setEditPhone(e.target.value)}
                                placeholder="01XXXXXXXXX"
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">
                                {target.kind === 'staff'
                                  ? isBn
                                    ? 'এনআইডি নম্বর'
                                    : 'NID Number'
                                  : isBn
                                    ? 'জন্ম নিবন্ধন / এনআইডি'
                                    : 'Birth Certificate / NID'}
                              </label>
                              <input
                                type="text"
                                value={editIdentityNo}
                                onChange={(e) => setEditIdentityNo(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                              />
                            </div>

                            {(target.kind === 'student' || target.kind === 'admission' || target.kind === 'user') && (
                              <>
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-1">
                                    {isBn ? 'শ্রেণি' : 'Class'}
                                  </label>
                                  <select
                                    value={editClassName}
                                    onChange={(e) => setEditClassName(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                                  >
                                    <option value="">{isBn ? 'শ্রেণি নির্বাচন করুন' : 'Select Class'}</option>
                                    {CLASS_OPTIONS.map((cls) => (
                                      <option key={cls} value={cls}>
                                        {cls}
                                      </option>
                                    ))}
                                    {editClassName && !CLASS_OPTIONS.includes(editClassName) && (
                                      <option value={editClassName}>{editClassName}</option>
                                    )}
                                  </select>
                                </div>
                                {target.kind !== 'admission' && (
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-1">
                                        {isBn ? 'রোল নং' : 'Roll No.'}
                                      </label>
                                      <input
                                        type="text"
                                        value={editRollNumber}
                                        onChange={(e) => setEditRollNumber(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                                      />
                                    </div>
                                    <div>
                                      <label className="block font-semibold text-slate-700 mb-1">
                                        {isBn ? 'শাখা' : 'Section'}
                                      </label>
                                      <input
                                        type="text"
                                        value={editSection}
                                        onChange={(e) => setEditSection(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                                      />
                                    </div>
                                  </div>
                                )}
                              </>
                            )}

                            {target.kind === 'staff' && (
                              <div>
                                <label className="block font-semibold text-slate-700 mb-1">
                                  {isBn ? 'পদবি' : 'Designation'}
                                </label>
                                <input
                                  type="text"
                                  value={editDesignation}
                                  onChange={(e) => setEditDesignation(e.target.value)}
                                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                                />
                              </div>
                            )}

                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">
                                {isBn ? 'পিতার নাম' : "Father's Name"}
                              </label>
                              <input
                                type="text"
                                value={editFatherName}
                                onChange={(e) => setEditFatherName(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">
                                {isBn ? 'মাতার নাম' : "Mother's Name"}
                              </label>
                              <input
                                type="text"
                                value={editMotherName}
                                onChange={(e) => setEditMotherName(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                              />
                            </div>
                          </div>
                        );
                      })()}

                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setPanelMode('none')}
                          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {isBn ? 'বাতিল' : 'Cancel'}
                        </button>
                        <button
                          type="submit"
                          disabled={busy}
                          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                        >
                          {busy
                            ? isBn
                              ? 'সংরক্ষণ হচ্ছে...'
                              : 'Saving...'
                            : isBn
                              ? 'পরিবর্তন সংরক্ষণ করুন'
                              : 'Save Changes'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Explicit 2-Step Confirmation Panel for Manual Merge / Remove */}
                  {panelMode === 'merge_remove' && (
                    <div className="rounded-2xl border-2 border-rose-200 bg-rose-50/70 p-4 space-y-3.5">
                      <div className="flex items-start gap-2.5">
                        <Trash2 className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-sm font-bold text-rose-950">
                            {isBn
                              ? 'প্রধান শিক্ষকের নিশ্চিতকরণ: কোন অ্যাকাউন্টটি রাখবেন?'
                              : 'Headteacher Confirmation: Choose Which Account to KEEP'}
                          </h4>
                          <p className="text-xs text-rose-800 mt-0.5">
                            {isBn
                              ? 'নিচে যে অ্যাকাউন্টটি নির্বাচন করবেন সেটি সংরক্ষিত থাকবে এবং অন্য ডুপ্লিকেট অ্যাকাউন্টটি স্থায়ীভাবে সরানো হবে।'
                              : 'The account you select to KEEP remains intact; the other duplicate account will be permanently removed.'}
                          </p>
                        </div>
                      </div>

                      {/* Choose which account to keep */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label
                          className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition ${
                            keepChoice === 'A'
                              ? 'border-emerald-500 bg-white ring-2 ring-emerald-200'
                              : 'border-slate-200 bg-white/70 hover:bg-white'
                          }`}
                        >
                          <input
                            type="radio"
                            name="keepAccount"
                            checked={keepChoice === 'A'}
                            onChange={() => setKeepChoice('A')}
                            className="mt-1"
                          />
                          <div className="text-xs">
                            <p className="font-bold text-slate-900">
                              {isBn ? 'অ্যাকাউন্ট A রাখুন' : 'KEEP Account A'}: {pair.accountA.fullName}
                            </p>
                            <p className="text-rose-700 font-medium mt-0.5">
                              {isBn ? 'মুছে ফেলা হবে' : 'Will remove'}: Account B ({pair.accountB.fullName})
                            </p>
                          </div>
                        </label>

                        <label
                          className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition ${
                            keepChoice === 'B'
                              ? 'border-emerald-500 bg-white ring-2 ring-emerald-200'
                              : 'border-slate-200 bg-white/70 hover:bg-white'
                          }`}
                        >
                          <input
                            type="radio"
                            name="keepAccount"
                            checked={keepChoice === 'B'}
                            onChange={() => setKeepChoice('B')}
                            className="mt-1"
                          />
                          <div className="text-xs">
                            <p className="font-bold text-slate-900">
                              {isBn ? 'অ্যাকাউন্ট B রাখুন' : 'KEEP Account B'}: {pair.accountB.fullName}
                            </p>
                            <p className="text-rose-700 font-medium mt-0.5">
                              {isBn ? 'মুছে ফেলা হবে' : 'Will remove'}: Account A ({pair.accountA.fullName})
                            </p>
                          </div>
                        </label>
                      </div>

                      {/* Choose Merge vs Remove Only */}
                      {canMergeSameKind && (
                        <div className="flex flex-wrap gap-3 text-xs">
                          <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer">
                            <input
                              type="radio"
                              name="mergeMode"
                              checked={mergeMode === 'merge'}
                              onChange={() => setMergeMode('merge')}
                            />
                            <span className="font-semibold text-slate-800">
                              {isBn
                                ? 'খালি তথ্য ও ফলাফল/হাজিরা মার্জ করে ডুপ্লিকেট মুছুন'
                                : 'Merge missing info & records into kept account, then remove duplicate'}
                            </span>
                          </label>
                          <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 cursor-pointer">
                            <input
                              type="radio"
                              name="mergeMode"
                              checked={mergeMode === 'remove'}
                              onChange={() => setMergeMode('remove')}
                            />
                            <span className="font-semibold text-slate-800">
                              {isBn ? 'শুধু ডুপ্লিকেট অ্যাকাউন্ট মুছুন' : 'Remove duplicate account only'}
                            </span>
                          </label>
                        </div>
                      )}

                      {/* Mandatory Confirmation Checkbox */}
                      <label className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-white p-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={confirmChecked}
                          onChange={(e) => setConfirmChecked(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-rose-400 text-rose-600 focus:ring-rose-500"
                        />
                        <span className="text-xs font-semibold text-rose-950">
                          {isBn
                            ? `আমি প্রধান শিক্ষক / অ্যাডমিন হিসেবে নিশ্চিত করছি যে "${
                                keepChoice === 'A' ? pair.accountB.fullName : pair.accountA.fullName
                              }" অ্যাকাউন্টটি ম্যানুয়ালি ${
                                canMergeSameKind && mergeMode === 'merge' ? 'মার্জ ও অপসারণ' : 'অপসারণ'
                              } করা হবে।`
                            : `I confirm as Headteacher / Admin to manually ${
                                canMergeSameKind && mergeMode === 'merge' ? 'merge and remove' : 'remove'
                              } "${
                                keepChoice === 'A' ? pair.accountB.fullName : pair.accountA.fullName
                              }".`}
                        </span>
                      </label>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmChecked(false);
                            setPanelMode('none');
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {isBn ? 'বাতিল করুন' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          disabled={!confirmChecked || busy}
                          onClick={() => void handleConfirmManualMergeOrRemove()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>
                            {busy
                              ? isBn
                                ? 'সম্পন্ন হচ্ছে...'
                                : 'Processing...'
                              : canMergeSameKind && mergeMode === 'merge'
                                ? isBn
                                  ? 'ম্যানুয়াল মার্জ নিশ্চিত করুন'
                                  : 'Confirm Manual Merge'
                                : isBn
                                  ? 'ম্যানুয়াল অপসারণ নিশ্চিত করুন'
                                  : 'Confirm Manual Removal'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-3 text-center text-xs text-slate-600">
                  {isBn
                    ? 'শুধুমাত্র প্রধান শিক্ষক Md Sohel Rana বা অ্যাডমিন অ্যাকাউন্ট মার্জ বা অপসারণ করতে পারবেন।'
                    : 'Only Headteacher Md Sohel Rana or Admin can decide whether to keep, edit, or merge matching accounts.'}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AccountMatchReviewModal;
