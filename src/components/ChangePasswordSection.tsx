import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  MessageSquareCode,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  sendChangePasswordOtpApi,
  verifyChangePasswordOtpApi,
} from '../lib/authApi';
import { fmtDigits, tx } from '../lib/i18n';
import { formatDisplayMobile } from '../lib/utils';

type OtpFlowStage = 'idle' | 'sending' | 'awaiting_otp' | 'verified';

export const ChangePasswordSection: React.FC = () => {
  const { currentProfile, language, settings, changePassword, pushToast } = useSchool();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  // Forgot Current Password -> OTP Verification State
  const [otpStage, setOtpStage] = useState<OtpFlowStage>('idle');
  const [otpInput, setOtpInput] = useState('');
  const [otpResetToken, setOtpResetToken] = useState('');
  const [otpTargetPhone, setOtpTargetPhone] = useState('');
  const [otpSenderId, setOtpSenderId] = useState(settings.smsSenderId || 'CCS&C');
  const [otpBusy, setOtpBusy] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const id = window.setInterval(() => {
      setResendTimer((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendTimer]);

  const displayPhone =
    otpTargetPhone ||
    formatDisplayMobile(currentProfile?.normalizedPhone, currentProfile?.phoneNumber) ||
    currentProfile?.normalizedPhone ||
    '';

  const resetOtpFlow = () => {
    setOtpStage('idle');
    setOtpInput('');
    setOtpResetToken('');
    setOtpBusy(false);
    setPasswordError('');
    setPasswordSuccess('');
  };

  const handleStartOtpFallback = async () => {
    if (otpBusy) return;
    setPasswordError('');
    setPasswordSuccess('');
    setOtpInput('');
    setOtpResetToken('');
    setOtpStage('sending');
    setOtpBusy(true);
    try {
      const sent = await sendChangePasswordOtpApi();
      setOtpTargetPhone(sent.normalizedPhone);
      setOtpSenderId(sent.senderId || settings.smsSenderId || 'CCS&C');
      setResendTimer(sent.resendCooldownSeconds || 60);
      setOtpStage('awaiting_otp');
      setPasswordSuccess(
        language === 'bn'
          ? `${sent.normalizedPhone} নম্বরে ৬ সংখ্যার OTP পাঠানো হয়েছে (প্রেরক: ${sent.senderId || settings.smsSenderId || 'CCS&C'})। মেয়াদ ৫ মিনিট।`
          : sent.message
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to send OTP right now.', 'এই মুহূর্তে OTP পাঠানো যায়নি।');
      setOtpStage('awaiting_otp');
      setPasswordError(msg);
      pushToast('error', msg);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendTimer > 0 || otpBusy) return;
    setPasswordError('');
    setPasswordSuccess('');
    setOtpBusy(true);
    try {
      const sent = await sendChangePasswordOtpApi();
      setOtpTargetPhone(sent.normalizedPhone);
      setOtpSenderId(sent.senderId || settings.smsSenderId || 'CCS&C');
      setResendTimer(sent.resendCooldownSeconds || 60);
      setPasswordSuccess(
        language === 'bn'
          ? `${sent.normalizedPhone} নম্বরে পুনরায় ৬ সংখ্যার OTP পাঠানো হয়েছে।`
          : sent.message
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to resend OTP.', 'পুনরায় OTP পাঠানো যায়নি।');
      setPasswordError(msg);
      pushToast('error', msg);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');
    const digits = otpInput.replace(/\D/g, '').trim();
    if (digits.length !== 6) {
      setPasswordError(
        tx(
          language,
          'Please enter the 6-digit numeric OTP sent to your mobile number.',
          'আপনার মোবাইলে পাঠানো ৬ সংখ্যার OTP লিখুন।'
        )
      );
      return;
    }

    setOtpBusy(true);
    try {
      const verified = await verifyChangePasswordOtpApi({ otp: digits });
      setOtpResetToken(verified.resetToken);
      setOtpTargetPhone(verified.normalizedPhone);
      setOtpStage('verified');
      setCurrentPassword('');
      setPasswordSuccess(
        tx(
          language,
          'OTP verified! Enter and save your new password below without needing your current password.',
          'OTP যাচাই সফল হয়েছে! এখন বর্তমান পাসওয়ার্ড ছাড়াই নিচে আপনার নতুন পাসওয়ার্ড সেট করুন।'
        )
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Invalid or expired OTP.', 'ভুল অথবা মেয়াদোত্তীর্ণ OTP।');
      setPasswordError(msg);
      pushToast('error', msg);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    const usingOtpBypass = otpStage === 'verified' && Boolean(otpResetToken);

    if (!usingOtpBypass && !currentPassword) {
      setPasswordError(
        tx(language, 'Please enter your current password.', 'অনুগ্রহ করে বর্তমান পাসওয়ার্ড লিখুন।')
      );
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError(
        tx(
          language,
          'New password must be at least 6 characters.',
          'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
        )
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError(
        tx(
          language,
          'New password and confirmation do not match.',
          'নতুন পাসওয়ার্ড ও নিশ্চিত পাসওয়ার্ড মেলেনি।'
        )
      );
      return;
    }
    if (!usingOtpBypass && newPassword === currentPassword) {
      setPasswordError(
        tx(
          language,
          'New password must be different from your current password.',
          'নতুন পাসওয়ার্ড অবশ্যই বর্তমান পাসওয়ার্ড থেকে ভিন্ন হতে হবে।'
        )
      );
      return;
    }

    setSavingPassword(true);
    try {
      const msg = await changePassword(
        usingOtpBypass
          ? { otpResetToken, newPassword, confirmNewPassword }
          : { currentPassword, newPassword, confirmNewPassword }
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setOtpInput('');
      setOtpResetToken('');
      setOtpStage('idle');
      setPasswordSuccess(
        language === 'bn'
          ? 'নতুন পাসওয়ার্ড স্থায়ীভাবে সংরক্ষিত ও সকল ডিভাইসে সিঙ্ক হয়েছে।'
          : msg
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to update password.', 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
      setPasswordError(msg);
      pushToast('error', msg);
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="px-4 pb-4 pt-3 bg-[#F7F8FA] space-y-3.5">
      {currentProfile?.usingDefaultPassword && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
          {tx(
            language,
            'You are signed in using the default password (123456). Enter it as your Current Password below (or verify via OTP) to set your permanent personal password.',
            'আপনি ডিফল্ট পাসওয়ার্ড (123456) দিয়ে লগইন করেছেন। নিচে বর্তমান পাসওয়ার্ড হিসেবে সেটি দিয়ে (অথবা OTP যাচাই করে) আপনার স্থায়ী ব্যক্তিগত পাসওয়ার্ড সেট করুন।'
          )}
        </div>
      )}

      {passwordError && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-[#E41E3F] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{passwordError}</span>
        </div>
      )}

      {passwordSuccess && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          <span>{passwordSuccess}</span>
        </div>
      )}

      {/* Stage 1 & 2 of OTP Fallback: Sending / Verifying 6-Digit SMS OTP */}
      {otpStage === 'sending' || otpStage === 'awaiting_otp' ? (
        <form
          onSubmit={(e) => void handleVerifyOtp(e)}
          className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E4E6EB]">
            <button
              type="button"
              onClick={resetOtpFlow}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1877F2] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {tx(language, 'Use Current Password', 'বর্তমান পাসওয়ার্ড ব্যবহার করুন')}
            </button>
            <span className="text-xs font-bold text-[#050505] inline-flex items-center gap-1">
              <MessageSquareCode className="w-3.5 h-3.5 text-[#1877F2]" />
              {tx(language, 'SMS OTP Verification', 'SMS OTP যাচাইকরণ')}
            </span>
          </div>

          <div className="rounded-xl bg-[#F0F2F5] px-3.5 py-2.5 text-xs text-[#050505]">
            {otpStage === 'sending' ? (
              <span className="inline-flex items-center gap-2 font-semibold text-[#1877F2]">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                {tx(
                  language,
                  `Sending 6-digit OTP to ${displayPhone || 'your registered mobile'}...`,
                  `${displayPhone || 'আপনার নিবন্ধিত মোবাইলে'} ৬ সংখ্যার OTP পাঠানো হচ্ছে...`
                )}
              </span>
            ) : language === 'bn' ? (
              <>
                নিবন্ধিত মোবাইল <strong className="font-mono-num">{displayPhone || '—'}</strong> নম্বরে
                প্রেরক <strong>{otpSenderId}</strong> থেকে ৬ সংখ্যার OTP পাঠানো হয়েছে। যাচাই করার পর
                বর্তমান পাসওয়ার্ড ছাড়াই নতুন পাসওয়ার্ড সেট করতে পারবেন।
              </>
            ) : (
              <>
                A 6-digit OTP has been sent to your registered mobile{' '}
                <strong className="font-mono-num">{displayPhone || '—'}</strong> via SMS Gateway (
                <strong>{otpSenderId}</strong>). Verify the code to bypass your current password.
              </>
            )}
          </div>

          <div>
            <label className="text-xs font-semibold text-[#65676B]">
              {tx(language, 'Enter 6-Digit SMS OTP', '৬ সংখ্যার SMS OTP লিখুন')}
            </label>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
              maxLength={6}
              disabled={otpStage === 'sending' || otpBusy}
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={tx(language, 'Enter 6-digit OTP', '৬ সংখ্যার OTP লিখুন')}
              className="mt-1 w-full h-12 px-4 rounded-xl bg-[#F0F2F5] text-center text-lg tracking-[0.35em] font-mono-num font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={otpStage === 'sending' || otpBusy || otpInput.replace(/\D/g, '').length !== 6}
            className="w-full min-h-[44px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            {otpBusy
              ? tx(language, 'Verifying OTP...', 'OTP যাচাই হচ্ছে...')
              : tx(language, 'Verify 6-Digit OTP', '৬ সংখ্যার OTP যাচাই করুন')}
          </button>

          <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
            <span className="text-[#65676B]">
              {tx(language, 'Didn’t receive the SMS?', 'SMS পাননি?')}
            </span>
            <button
              type="button"
              disabled={resendTimer > 0 || otpBusy}
              onClick={() => void handleResendOtp()}
              className="font-bold text-[#1877F2] disabled:text-[#65676B] disabled:cursor-not-allowed hover:underline"
            >
              {resendTimer > 0
                ? tx(
                    language,
                    `Resend OTP in ${resendTimer}s`,
                    `${fmtDigits(resendTimer, 'bn')} সেকেন্ড পর আবার পাঠান`
                  )
                : tx(language, 'Resend 6-Digit OTP', 'আবার OTP পাঠান')}
            </button>
          </div>
        </form>
      ) : (
        /* Standard Password Form OR OTP-Verified Bypass Password Form */
        <form
          onSubmit={(e) => void handleSavePassword(e)}
          className="bg-white rounded-xl border border-[#E4E6EB] p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#050505]">
              {otpStage === 'verified'
                ? tx(language, 'Set New Password (OTP Verified)', 'নতুন পাসওয়ার্ড সেট করুন (OTP যাচাইকৃত)')
                : tx(language, 'Update Account Password', 'অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন করুন')}
            </p>
            <button
              type="button"
              onClick={() => setShowPasswords((prev) => !prev)}
              className="text-xs font-semibold text-[#1877F2] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              {showPasswords ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  {tx(language, 'Hide', 'লুকান')}
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  {tx(language, 'Show', 'দেখুন')}
                </>
              )}
            </button>
          </div>

          {otpStage === 'verified' ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-emerald-800 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                {tx(
                  language,
                  'OTP Verified — Current Password bypassed',
                  'OTP যাচাই সম্পন্ন — বর্তমান পাসওয়ার্ড প্রয়োজন নেই'
                )}
              </span>
              <button
                type="button"
                onClick={resetOtpFlow}
                className="text-[11px] font-bold text-[#65676B] hover:text-[#050505] hover:underline"
              >
                {tx(language, 'Cancel OTP Mode', 'বাতিল করুন')}
              </button>
            </div>
          ) : (
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'Current Password', 'বর্তমান পাসওয়ার্ড')}
              </label>
              <div className="mt-1 relative">
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  maxLength={128}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={tx(language, 'Enter current password', 'বর্তমান পাসওয়ার্ড লিখুন')}
                  className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg hover:bg-[#E4E6EB] flex items-center justify-center text-[#65676B]"
                  aria-label={
                    showPasswords
                      ? tx(language, 'Hide passwords', 'পাসওয়ার্ড লুকান')
                      : tx(language, 'Show passwords', 'পাসওয়ার্ড দেখুন')
                  }
                >
                  {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Forgot Current Password -> OTP Verification Workflow */}
              <div className="mt-2 flex items-center justify-end">
                <button
                  type="button"
                  disabled={otpBusy}
                  onClick={() => void handleStartOtpFallback()}
                  className="text-xs font-bold text-[#1877F2] hover:underline inline-flex items-center gap-1 disabled:opacity-60"
                >
                  <MessageSquareCode className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {tx(
                      language,
                      'Forgot Current Password? Verify via OTP',
                      'বর্তমান পাসওয়ার্ড মনে নেই? OTP দিয়ে পরিবর্তন করুন'
                    )}
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'New Password', 'নতুন পাসওয়ার্ড')}
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                maxLength={128}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={tx(language, 'Minimum 6 characters', 'কমপক্ষে ৬ অক্ষর')}
                className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'Confirm New Password', 'নতুন পাসওয়ার্ড নিশ্চিত করুন')}
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                maxLength={128}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder={tx(language, 'Re-enter new password', 'নতুন পাসওয়ার্ড পুনরায় লিখুন')}
                className="mt-1 w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
            </div>
          </div>

          <p className="text-[11px] text-[#65676B]">
            {tx(
              language,
              'Once saved, your new password is permanently enforced and synced across all devices.',
              'সংরক্ষণের পর আপনার নতুন পাসওয়ার্ড স্থায়ীভাবে কার্যকর ও সকল ডিভাইসে সিঙ্ক হবে।'
            )}
          </p>

          <button
            type="submit"
            disabled={savingPassword}
            className="w-full min-h-[46px] rounded-xl bg-[#050505] hover:bg-[#1C1E21] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <KeyRound className="w-4 h-4" />
            {savingPassword
              ? tx(language, 'Saving New Password...', 'নতুন পাসওয়ার্ড সংরক্ষণ হচ্ছে...')
              : tx(language, 'Save New Password', 'নতুন পাসওয়ার্ড সংরক্ষণ করুন')}
          </button>
        </form>
      )}
    </div>
  );
};
