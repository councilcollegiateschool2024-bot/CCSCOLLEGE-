import React, { useMemo, useState } from 'react';
import { BarChart3, CalendarClock, CheckCircle2, Download, Loader2, Trash2 } from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeRole, localizeStatus, tx } from '../../lib/i18n';
import { downloadPDF } from '../../lib/universalDownload';
import { formatDateDMY, getTodayISO } from '../../lib/utils';
import type { LeaveRecord } from '../../types';
import { ConfirmModal } from '../ConfirmModal';

export const LeavesPage: React.FC = () => {
  const { effectiveRole, language, leaves, submitLeave, approveLeave, rejectAndDeleteLeave, pushToast } =
    useSchool();
  const [view, setView] = useState<'requests' | 'report'>('requests');
  const [leaveMode, setLeaveMode] = useState<LeaveRecord['leaveMode']>('full_day');
  const [startDate, setStartDate] = useState(getTodayISO());
  const [endDate, setEndDate] = useState(getTodayISO());
  const [customHours, setCustomHours] = useState(2);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<LeaveRecord | null>(null);

  const [reportScope, setReportScope] = useState<'monthly' | 'yearly'>('monthly');
  const [reportMonth, setReportMonth] = useState(getTodayISO().slice(0, 7));
  const [reportYear, setReportYear] = useState(getTodayISO().slice(0, 4));
  const [downloadingReport, setDownloadingReport] = useState(false);

  const canApprove = effectiveRole === 'headteacher' || effectiveRole === 'admin';

  const computedDuration = useMemo(() => {
    if (leaveMode === 'hourly') {
      const hrs = Math.max(0.5, Number(customHours) || 1);
      return { days: Number((hrs / 6).toFixed(2)), hours: hrs };
    }
    if (leaveMode === 'half_day') {
      return { days: 0.5, hours: 3 };
    }
    const s = new Date(startDate);
    const e = new Date(endDate);
    const diff = Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000) + 1);
    return { days: diff, hours: diff * 6 };
  }, [customHours, endDate, leaveMode, startDate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setBusy(true);
    try {
      await submitLeave({
        leaveMode,
        startDate,
        endDate: leaveMode === 'full_day' ? endDate : startDate,
        days: computedDuration.days,
        hours: computedDuration.hours,
        reason,
      });
      setReason('');
    } finally {
      setBusy(false);
    }
  };

  const leaveSummaryRows = useMemo(() => {
    const approved = leaves.filter((l) => {
      if (l.status !== 'approved') return false;
      if (reportScope === 'monthly') return l.startDate.startsWith(reportMonth);
      return l.startDate.startsWith(reportYear);
    });
    const byPerson = new Map<
      string,
      { name: string; role: string; count: number; totalDays: number; totalHours: number }
    >();
    approved.forEach((l) => {
      const prev = byPerson.get(l.applicantId) || {
        name: l.applicantName,
        role: l.applicantRole,
        count: 0,
        totalDays: 0,
        totalHours: 0,
      };
      prev.count += 1;
      prev.totalDays = Number((prev.totalDays + (Number(l.days) || 0)).toFixed(2));
      prev.totalHours = Number((prev.totalHours + (Number(l.hours) || 0)).toFixed(2));
      byPerson.set(l.applicantId, prev);
    });
    return Array.from(byPerson.values());
  }, [leaves, reportMonth, reportScope, reportYear]);

  return (
    <div className="space-y-4 pb-28">
      {/* Mode Switch */}
      <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 flex gap-1.5">
        <button
          type="button"
          onClick={() => setView('requests')}
          className={`flex-1 min-h-[42px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
            view === 'requests' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <CalendarClock className="w-4 h-4" />
          {tx(language, 'Leave Requests', 'ছুটির আবেদন')} ({fmtDigits(leaves.length, language)})
        </button>
        <button
          type="button"
          onClick={() => setView('report')}
          className={`flex-1 min-h-[42px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
            view === 'report' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          {tx(language, 'Days & Hours Report', 'দিন ও ঘণ্টার রিপোর্ট')}
        </button>
      </div>

      {view === 'requests' ? (
        <>
          {/* Submit Leave Request Form */}
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3.5"
          >
            <h3 className="text-base font-bold text-[#050505]">
              {tx(language, 'Apply for Leave', 'ছুটির জন্য আবেদন করুন')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                  {tx(language, 'Leave Type', 'ছুটির ধরন')}
                </label>
                <select
                  value={leaveMode}
                  onChange={(e) => setLeaveMode(e.target.value as LeaveRecord['leaveMode'])}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                >
                  <option value="full_day">{tx(language, 'Full Day(s)', 'পূর্ণ দিন')}</option>
                  <option value="half_day">{tx(language, 'Half Day (3 hrs)', 'অর্ধ দিবস (৩ ঘণ্টা)')}</option>
                  <option value="hourly">{tx(language, 'Short Hourly Leave', 'স্বল্পকালীন (ঘণ্টা)')}</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                  {tx(language, 'Start Date', 'শুরুর তারিখ')}
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                />
              </div>

              {leaveMode === 'full_day' ? (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                    {tx(language, 'End Date', 'শেষ তারিখ')}
                  </label>
                  <input
                    type="date"
                    required
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                  />
                </div>
              ) : leaveMode === 'hourly' ? (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                    {tx(language, 'Hours', 'ঘণ্টা')}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="8"
                    value={customHours}
                    onChange={(e) => setCustomHours(Number(e.target.value))}
                    placeholder=""
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                    {tx(language, 'Duration', 'সময়কাল')}
                  </label>
                  <div className="h-11 px-3.5 rounded-xl bg-[#F7F8FA] flex items-center text-xs font-semibold text-[#65676B]">
                    {tx(language, '0.5 Day · 3 Hours', '০.৫ দিন · ৩ ঘণ্টা')}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                {tx(language, 'Reason for Leave', 'ছুটির কারণ')}
              </label>
              <textarea
                required
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder=""
                className="w-full p-3.5 rounded-xl bg-[#F0F2F5] text-sm"
              />
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#65676B] font-mono-num">
                {tx(language, 'Calculated:', 'হিসাবকৃত:')}{' '}
                {fmtDigits(computedDuration.days, language)} {tx(language, 'Day(s)', 'দিন')} ·{' '}
                {fmtDigits(computedDuration.hours, language)} {tx(language, 'Hour(s)', 'ঘণ্টা')}
              </span>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold"
              >
                {busy
                  ? tx(language, 'Submitting...', 'জমা দেওয়া হচ্ছে...')
                  : tx(language, 'Submit Leave Request', 'ছুটির আবেদন জমা দিন')}
              </button>
            </div>
          </form>

          {/* Leave Queue */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E4E6EB] text-sm font-bold text-[#050505]">
              {tx(language, 'All Leave Applications', 'সকল ছুটির আবেদন')}
            </div>
            {leaves.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#65676B]">
                {tx(language, 'No leave requests yet.', 'এখনো কোনো ছুটির আবেদন নেই।')}
              </div>
            ) : (
              <div className="divide-y divide-[#E4E6EB]">
                {leaves.map((lv) => (
                  <div
                    key={lv.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#050505]">
                        {lv.applicantName}{' '}
                        <span className="text-xs font-semibold text-[#65676B]">
                          ({localizeRole(lv.applicantRole, language)})
                        </span>
                      </p>
                      <p className="text-xs text-[#65676B] font-mono-num mt-0.5">
                        {formatDateDMY(lv.startDate, language)} {tx(language, 'to', 'থেকে')}{' '}
                        {formatDateDMY(lv.endDate, language)} ·{' '}
                        <strong className="text-[#050505]">
                          {fmtDigits(lv.days, language)} {tx(language, 'day(s)', 'দিন')} /{' '}
                          {fmtDigits(lv.hours, language)} {tx(language, 'hr(s)', 'ঘণ্টা')}
                        </strong>{' '}
                        ·{' '}
                        <span
                          className={
                            lv.status === 'approved'
                              ? 'font-bold text-emerald-700'
                              : 'font-bold text-amber-700'
                          }
                        >
                          {localizeStatus(lv.status, language)}
                        </span>
                      </p>
                      <p className="text-xs text-[#050505]/85 mt-1">{lv.reason}</p>
                    </div>

                    {canApprove && lv.status === 'pending' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void approveLeave(lv)}
                          className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {tx(language, 'Approve', 'অনুমোদন')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectTarget(lv)}
                          className="min-h-[38px] px-3.5 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-4 h-4" />
                          {tx(language, 'Reject', 'বাতিল')}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        /* Monthly & Yearly Leave Days & Hours Report */
        <div
          id="leave-summary-report-area"
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4"
        >
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={reportScope}
                onChange={(e) => setReportScope(e.target.value as 'monthly' | 'yearly')}
                className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
              >
                <option value="monthly">{tx(language, 'Monthly Report', 'মাসিক রিপোর্ট')}</option>
                <option value="yearly">{tx(language, 'Yearly Report', 'বার্ষিক রিপোর্ট')}</option>
              </select>
              {reportScope === 'monthly' ? (
                <input
                  type="month"
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                />
              ) : (
                <input
                  type="number"
                  min={2020}
                  max={2035}
                  value={reportYear}
                  onChange={(e) => setReportYear(e.target.value)}
                  className="h-10 w-28 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num"
                />
              )}
            </div>

            <button
              type="button"
              disabled={downloadingReport}
              onClick={async () => {
                if (downloadingReport) return;
                setDownloadingReport(true);
                try {
                  const period = reportScope === 'monthly' ? reportMonth : reportYear;
                  const outcome = await downloadPDF(
                    'leave-summary-report-area',
                    `Leave_Summary_Report_${period}.pdf`,
                    {
                      orientation: 'portrait',
                      marginMm: 10,
                      dialogTitle: 'Open or Save Leave Report PDF',
                    }
                  );
                  if (outcome !== 'cancelled') {
                    pushToast(
                      'success',
                      tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
                    );
                  }
                } catch {
                  pushToast(
                    'error',
                    tx(language, 'Could not generate report PDF.', 'রিপোর্ট PDF তৈরি করা যায়নি।')
                  );
                } finally {
                  setDownloadingReport(false);
                }
              }}
              className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {downloadingReport ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {downloadingReport
                ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                : tx(language, 'Download Report (PDF)', 'রিপোর্ট ডাউনলোড (PDF)')}
            </button>
          </div>

          <h3 className="text-base font-bold text-[#050505]">
            {tx(language, 'Approved Leave Days & Hours Summary', 'অনুমোদিত ছুটির দিন ও ঘণ্টার সারসংক্ষেপ')}{' '}
            ({fmtDigits(reportScope === 'monthly' ? reportMonth : reportYear, language)})
          </h3>

          {leaveSummaryRows.length === 0 ? (
            <p className="text-sm text-[#65676B] py-6 text-center">
              {tx(
                language,
                'No approved leave entries recorded for this period.',
                'এই সময়ের জন্য কোনো অনুমোদিত ছুটির তথ্য নেই।'
              )}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse border border-[#CED0D4]">
                <thead>
                  <tr className="bg-[#F0F2F5] text-left text-xs font-bold">
                    <th className="border border-[#CED0D4] px-3 py-2.5">
                      {tx(language, 'Staff Member', 'সদস্যের নাম')}
                    </th>
                    <th className="border border-[#CED0D4] px-3 py-2.5">
                      {tx(language, 'Role', 'পদবি')}
                    </th>
                    <th className="border border-[#CED0D4] px-3 py-2.5 text-center">
                      {tx(language, 'Approved Leaves', 'অনুমোদিত ছুটি')}
                    </th>
                    <th className="border border-[#CED0D4] px-3 py-2.5 text-center">
                      {tx(language, 'Total Days', 'মোট দিন')}
                    </th>
                    <th className="border border-[#CED0D4] px-3 py-2.5 text-center">
                      {tx(language, 'Total Hours', 'মোট ঘণ্টা')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {leaveSummaryRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className="border border-[#CED0D4] px-3 py-2.5 font-bold">{row.name}</td>
                      <td className="border border-[#CED0D4] px-3 py-2.5">
                        {localizeRole(row.role, language)}
                      </td>
                      <td className="border border-[#CED0D4] px-3 py-2.5 text-center font-mono-num">
                        {fmtDigits(row.count, language)}
                      </td>
                      <td className="border border-[#CED0D4] px-3 py-2.5 text-center font-mono-num font-bold text-[#1877F2]">
                        {fmtDigits(row.totalDays, language)}
                      </td>
                      <td className="border border-[#CED0D4] px-3 py-2.5 text-center font-mono-num font-bold text-emerald-700">
                        {fmtDigits(row.totalHours, language)}
                        {tx(language, 'h', ' ঘণ্টা')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Alert + Permanent Deletion on Reject */}
      <ConfirmModal
        open={Boolean(rejectTarget)}
        title={tx(
          language,
          'Reject & Permanently Delete Leave Request?',
          'ছুটির আবেদন বাতিল ও স্থায়ীভাবে মুছে ফেলবেন?'
        )}
        message={tx(
          language,
          `Are you sure you want to reject the leave request from "${rejectTarget?.applicantName}"? Rejecting will permanently delete this leave record.`,
          `আপনি কি নিশ্চিত যে "${rejectTarget?.applicantName}"-এর ছুটির আবেদন বাতিল করতে চান? বাতিল করলে এটি স্থায়ীভাবে মুছে যাবে।`
        )}
        confirmLabel={tx(language, 'Reject & Delete Permanently', 'বাতিল ও স্থায়ীভাবে মুছুন')}
        onCancel={() => setRejectTarget(null)}
        onConfirm={async () => {
          if (rejectTarget) {
            await rejectAndDeleteLeave(rejectTarget);
            setRejectTarget(null);
          }
        }}
      />
    </div>
  );
};
