import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Pencil, Send, ShieldAlert, X } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, localizeClassName, tx } from '../lib/i18n';
import { scoreToGrade } from '../lib/utils';
import type { ClassSubjectMarkRule } from '../types';
import type { AdminApprovalEditExamMarkPayload } from '../lib/adminApproval';

export interface MarkEditRequestModalProps {
  open: boolean;
  onClose: () => void;
  student: {
    id: string;
    fullName: string;
    fullNameBn?: string;
    rollNumber: string;
  };
  className: string;
  examKey: string;
  examName: string;
  session: string;
  tutorialDate?: string;
  rule: ClassSubjectMarkRule;
  previousMark: {
    writtenMarks: number;
    oralMarks: number;
    practicalMarks: number;
    obtainedMarks: number;
    grade: string;
    gpa: number;
  };
}

function parseOptionalMark(raw: string): number {
  if (raw.trim() === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

export const MarkEditRequestModal: React.FC<MarkEditRequestModalProps> = ({
  open,
  onClose,
  student,
  className,
  examKey,
  examName,
  session,
  tutorialDate,
  rule,
  previousMark,
}) => {
  const { language, markSystem, submitAdminApprovalRequest, pushToast } = useSchool();

  const showWritten = rule.writtenMarks > 0;
  const showOral = rule.oralMarks > 0;
  const showPractical = rule.practicalMarks > 0;
  const isSingleComponent =
    (showWritten ? 1 : 0) + (showOral ? 1 : 0) + (showPractical ? 1 : 0) === 1;

  const [writtenInput, setWrittenInput] = useState<string>('');
  const [oralInput, setOralInput] = useState<string>('');
  const [practicalInput, setPracticalInput] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReason('');
    if (isSingleComponent) {
      setWrittenInput(showWritten ? String(previousMark.obtainedMarks) : '');
      setOralInput(showOral ? String(previousMark.obtainedMarks) : '');
      setPracticalInput(showPractical ? String(previousMark.obtainedMarks) : '');
    } else {
      setWrittenInput(showWritten ? String(previousMark.writtenMarks) : '');
      setOralInput(showOral ? String(previousMark.oralMarks) : '');
      setPracticalInput(showPractical ? String(previousMark.practicalMarks) : '');
    }
  }, [
    isSingleComponent,
    open,
    previousMark.obtainedMarks,
    previousMark.oralMarks,
    previousMark.practicalMarks,
    previousMark.writtenMarks,
    showOral,
    showPractical,
    showWritten,
  ]);

  const evaluation = useMemo(() => {
    const hasInput =
      (showWritten && writtenInput.trim() !== '') ||
      (showOral && oralInput.trim() !== '') ||
      (showPractical && practicalInput.trim() !== '');

    const wNum = showWritten ? parseOptionalMark(writtenInput) : 0;
    const oNum = showOral ? parseOptionalMark(oralInput) : 0;
    const pNum = showPractical ? parseOptionalMark(practicalInput) : 0;

    let errorMessage = '';
    if (!hasInput) {
      errorMessage = tx(
        language,
        'Please enter the proposed new mark.',
        'অনুগ্রহ করে প্রস্তাবিত নতুন নম্বর লিখুন।'
      );
    } else if (
      Number.isNaN(wNum) ||
      Number.isNaN(oNum) ||
      Number.isNaN(pNum) ||
      wNum < 0 ||
      oNum < 0 ||
      pNum < 0
    ) {
      errorMessage = tx(
        language,
        'Marks must be valid non-negative numbers.',
        'নম্বর অবশ্যই ০ বা তার বেশি সঠিক সংখ্যা হতে হবে।'
      );
    } else if (showWritten && wNum > rule.writtenMarks) {
      errorMessage = tx(
        language,
        `Written mark cannot exceed ${rule.writtenMarks}.`,
        `লিখিত নম্বর ${fmtDigits(rule.writtenMarks, 'bn')}-এর বেশি হতে পারবে না।`
      );
    } else if (showOral && oNum > rule.oralMarks) {
      errorMessage = tx(
        language,
        `Oral mark cannot exceed ${rule.oralMarks}.`,
        `মৌখিক নম্বর ${fmtDigits(rule.oralMarks, 'bn')}-এর বেশি হতে পারবে না।`
      );
    } else if (showPractical && pNum > rule.practicalMarks) {
      errorMessage = tx(
        language,
        `Practical mark cannot exceed ${rule.practicalMarks}.`,
        `ব্যবহারিক নম্বর ${fmtDigits(rule.practicalMarks, 'bn')}-এর বেশি হতে পারবে না।`
      );
    }

    const totalObtained = Math.max(
      0,
      (Number.isFinite(wNum) ? wNum : 0) +
        (Number.isFinite(oNum) ? oNum : 0) +
        (Number.isFinite(pNum) ? pNum : 0)
    );

    if (!errorMessage && totalObtained > rule.fullMarks) {
      errorMessage = tx(
        language,
        `Total obtained mark (${totalObtained}) cannot exceed Full Marks (${rule.fullMarks}).`,
        `মোট প্রাপ্ত নম্বর (${fmtDigits(totalObtained, 'bn')}) পূর্ণমান (${fmtDigits(rule.fullMarks, 'bn')})-এর বেশি হতে পারবে না।`
      );
    }

    const isUnchanged =
      !errorMessage &&
      totalObtained === previousMark.obtainedMarks &&
      (isSingleComponent ||
        (wNum === previousMark.writtenMarks &&
          oNum === previousMark.oralMarks &&
          pNum === previousMark.practicalMarks));

    if (!errorMessage && isUnchanged) {
      errorMessage = tx(
        language,
        'Proposed mark is identical to the currently saved mark. Enter a new value to request an edit.',
        'প্রস্তাবিত নম্বরটি বর্তমান সংরক্ষিত নম্বরের সমান। পরিবর্তনের জন্য নতুন নম্বর লিখুন।'
      );
    }

    const gradeInfo =
      !errorMessage && hasInput
        ? scoreToGrade(totalObtained, rule.fullMarks, rule.passMarks, markSystem.gradeScale)
        : null;

    return {
      wNum,
      oNum,
      pNum,
      totalObtained,
      errorMessage,
      gradeInfo,
    };
  }, [
    isSingleComponent,
    language,
    markSystem.gradeScale,
    oralInput,
    practicalInput,
    previousMark.obtainedMarks,
    previousMark.oralMarks,
    previousMark.practicalMarks,
    previousMark.writtenMarks,
    rule.fullMarks,
    rule.oralMarks,
    rule.passMarks,
    rule.practicalMarks,
    rule.writtenMarks,
    showOral,
    showPractical,
    showWritten,
    writtenInput,
  ]);

  if (!open) return null;

  const cleanReason = reason.trim();
  const canSubmit =
    !submitting &&
    !evaluation.errorMessage &&
    Boolean(evaluation.gradeInfo) &&
    cleanReason.length >= 3;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evaluation.gradeInfo || evaluation.errorMessage) {
      pushToast('error', evaluation.errorMessage || 'Invalid mark values.');
      return;
    }
    if (cleanReason.length < 3) {
      pushToast(
        'error',
        tx(
          language,
          'Please enter a clear reason for editing this mark (at least 3 characters).',
          'নম্বর পরিবর্তনের সুস্পষ্ট কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload: AdminApprovalEditExamMarkPayload = {
        kind: 'EDIT_EXAM_MARK',
        examKey,
        examName,
        session,
        ...(tutorialDate ? { tutorialDate } : {}),
        className,
        studentId: student.id,
        studentName: student.fullName,
        ...(student.fullNameBn ? { studentNameBn: student.fullNameBn } : {}),
        rollNumber: student.rollNumber,
        subjectCode: rule.code,
        subject: rule.name,
        fullMarks: rule.fullMarks,
        passMarks: rule.passMarks,
        writtenFull: rule.writtenMarks,
        oralFull: rule.oralMarks,
        practicalFull: rule.practicalMarks,
        previousWrittenMarks: previousMark.writtenMarks,
        previousOralMarks: previousMark.oralMarks,
        previousPracticalMarks: previousMark.practicalMarks,
        previousObtainedMarks: previousMark.obtainedMarks,
        previousGrade: previousMark.grade,
        previousGpa: previousMark.gpa,
        proposedWrittenMarks: showWritten ? evaluation.wNum : 0,
        proposedOralMarks: showOral ? evaluation.oNum : 0,
        proposedPracticalMarks: showPractical ? evaluation.pNum : 0,
        proposedObtainedMarks: Math.min(rule.fullMarks, evaluation.totalObtained),
        proposedGrade: evaluation.gradeInfo.grade,
        proposedGpa: evaluation.gradeInfo.gpa,
        reason: cleanReason.slice(0, 400),
      };

      const details = `${student.fullName} (${className}, Roll ${student.rollNumber}) · ${rule.name} (${examName}): ${previousMark.obtainedMarks} → ${payload.proposedObtainedMarks}/${rule.fullMarks} | Reason: ${cleanReason.slice(0, 180)}`;

      await submitAdminApprovalRequest({
        actionType: 'EDIT_EXAM_MARK',
        targetId: `${student.id}_${rule.code}`,
        details: details.slice(0, 580),
        payload,
      });
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to submit mark edit request.', 'নম্বর পরিবর্তনের অনুরোধ পাঠানো যায়নি।')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mark-edit-req-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[#E4E6EB] overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#F7FAFF] border-b border-[#E4E6EB] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Pencil className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="mark-edit-req-title" className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                {tx(language, 'Request Mark Edit Approval', 'নম্বর পরিবর্তনের অনুমোদন অনুরোধ')}
              </h3>
              <p className="text-[11px] font-semibold text-[#65676B] truncate">
                {examName} · {localizeClassName(className, language)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx(language, 'Close', 'বন্ধ করুন')}
            className="w-8 h-8 rounded-full bg-[#E4E6EB]/70 hover:bg-[#E4E6EB] text-[#050505] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Student + Current Saved Mark Summary */}
          <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-sm font-extrabold text-[#050505]">
                  {language === 'bn' && student.fullNameBn ? student.fullNameBn : student.fullName}
                </p>
                <p className="text-xs text-[#65676B] font-semibold">
                  {tx(language, 'Roll', 'রোল')}:{' '}
                  <span className="font-mono-num font-bold text-[#1877F2]">
                    {fmtDigits(student.rollNumber, language)}
                  </span>{' '}
                  · {fmtDigits(rule.code, language)} - {rule.name}
                </p>
              </div>
              <div className="px-2.5 py-1 rounded-lg bg-slate-200/80 text-slate-800 text-xs font-extrabold font-mono-num">
                {tx(language, 'Saved:', 'সংরক্ষিত:')}{' '}
                {fmtDigits(previousMark.obtainedMarks, language)}/{fmtDigits(rule.fullMarks, language)}{' '}
                ({previousMark.grade})
              </div>
            </div>
          </div>

          {/* Headteacher Approval Info */}
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 flex items-start gap-2 text-xs text-amber-950">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="leading-snug font-semibold">
              {tx(
                language,
                'Your proposed change will be sent to Headteacher Md. Sohel Rana for approval. The currently saved mark will remain unchanged until approved.',
                'আপনার প্রস্তাবিত পরিবর্তনটি প্রধান শিক্ষক Md. Sohel Rana-এর অনুমোদনের জন্য পাঠানো হবে। অনুমোদন না হওয়া পর্যন্ত বর্তমান সংরক্ষিত নম্বর অপরিবর্তিত থাকবে।'
              )}
            </p>
          </div>

          {/* Proposed New Mark Inputs */}
          <div className="space-y-2">
            <p className="text-xs font-extrabold text-[#050505]">
              {tx(language, 'Proposed New Mark', 'প্রস্তাবিত নতুন নম্বর')}
            </p>
            <div className={`grid gap-2.5 ${isSingleComponent ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'}`}>
              {showWritten && (
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#65676B]">
                    {isSingleComponent
                      ? tx(
                          language,
                          `Obtained Mark (Max ${rule.fullMarks})`,
                          `প্রাপ্ত নম্বর (সর্বোচ্চ ${fmtDigits(rule.fullMarks, 'bn')})`
                        )
                      : tx(
                          language,
                          `Written (Max ${rule.writtenMarks})`,
                          `লিখিত (সর্বোচ্চ ${fmtDigits(rule.writtenMarks, 'bn')})`
                        )}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={isSingleComponent ? rule.fullMarks : rule.writtenMarks}
                    step="any"
                    inputMode="decimal"
                    value={writtenInput}
                    onChange={(e) => setWrittenInput(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-white border-2 border-[#1877F2]/40 focus:border-[#1877F2] text-base font-extrabold font-mono-num text-[#050505] focus:outline-none"
                  />
                </div>
              )}

              {showOral && (
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#65676B]">
                    {isSingleComponent
                      ? tx(
                          language,
                          `Obtained Mark (Max ${rule.fullMarks})`,
                          `প্রাপ্ত নম্বর (সর্বোচ্চ ${fmtDigits(rule.fullMarks, 'bn')})`
                        )
                      : tx(
                          language,
                          `Oral (Max ${rule.oralMarks})`,
                          `মৌখিক (সর্বোচ্চ ${fmtDigits(rule.oralMarks, 'bn')})`
                        )}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={isSingleComponent ? rule.fullMarks : rule.oralMarks}
                    step="any"
                    inputMode="decimal"
                    value={oralInput}
                    onChange={(e) => setOralInput(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-white border-2 border-[#1877F2]/40 focus:border-[#1877F2] text-base font-extrabold font-mono-num text-[#050505] focus:outline-none"
                  />
                </div>
              )}

              {showPractical && (
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#65676B]">
                    {isSingleComponent
                      ? tx(
                          language,
                          `Obtained Mark (Max ${rule.fullMarks})`,
                          `প্রাপ্ত নম্বর (সর্বোচ্চ ${fmtDigits(rule.fullMarks, 'bn')})`
                        )
                      : tx(
                          language,
                          `Practical (Max ${rule.practicalMarks})`,
                          `ব্যবহারিক (সর্বোচ্চ ${fmtDigits(rule.practicalMarks, 'bn')})`
                        )}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={isSingleComponent ? rule.fullMarks : rule.practicalMarks}
                    step="any"
                    inputMode="decimal"
                    value={practicalInput}
                    onChange={(e) => setPracticalInput(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-white border-2 border-[#1877F2]/40 focus:border-[#1877F2] text-base font-extrabold font-mono-num text-[#050505] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {evaluation.errorMessage ? (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 flex items-center gap-2 text-xs font-bold text-rose-700">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{evaluation.errorMessage}</span>
              </div>
            ) : evaluation.gradeInfo ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-center justify-between gap-2 text-xs font-extrabold text-emerald-800">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {tx(language, 'Change Preview:', 'পরিবর্তনের প্রিভিউ:')}
                </span>
                <span className="font-mono-num">
                  {fmtDigits(previousMark.obtainedMarks, language)} ({previousMark.grade}) →{' '}
                  {fmtDigits(evaluation.totalObtained, language)} ({evaluation.gradeInfo.grade} · GP{' '}
                  {evaluation.gradeInfo.gpa.toFixed(2)})
                </span>
              </div>
            ) : null}
          </div>

          {/* Mandatory Reason for Edit */}
          <div className="space-y-1.5">
            <label htmlFor="mark-edit-reason" className="block text-xs font-extrabold text-[#050505]">
              {tx(language, 'Reason for Edit', 'নম্বর পরিবর্তনের কারণ')}{' '}
              <span className="text-[#E41E3F]">*</span>
            </label>
            <textarea
              id="mark-edit-reason"
              required
              rows={3}
              maxLength={400}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={tx(
                language,
                'Explain clearly why this mark needs to be updated (e.g., Rechecking found 4 marks missed in Q3)...',
                'নম্বর কেন পরিবর্তন করা প্রয়োজন তা স্পষ্টভাবে লিখুন (যেমন: খাতা পুনঃনিরীক্ষণে ৩নং প্রশ্নে ৪ নম্বর যোগ হয়নি)...'
              )}
              className="w-full p-3 rounded-xl bg-white border border-[#CED0D4] focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 text-sm text-[#050505] focus:outline-none resize-none"
            />
            <p className="text-[11px] text-[#65676B]">
              {tx(
                language,
                'Mandatory — Headteacher Md. Sohel Rana will review this reason before approving.',
                'বাধ্যতামূলক — অনুমোদনের আগে প্রধান শিক্ষক Md. Sohel Rana এই কারণটি পর্যালোচনা করবেন।'
              )}
            </p>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4E6EB]">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[42px] px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs sm:text-sm font-bold cursor-pointer"
            >
              {tx(language, 'Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {submitting
                ? tx(language, 'Sending Request...', 'অনুরোধ পাঠানো হচ্ছে...')
                : tx(language, 'Submit for Approval', 'অনুমোদনের জন্য পাঠান')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
