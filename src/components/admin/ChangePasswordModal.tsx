import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ADMIN_RECOVERY_EMAIL,
  buildCredentialsShareMessage,
  buildPasswordResetEmailMessage,
  buildPasswordResetVerificationUrl,
  buildRecoveryGmailHref,
  buildRecoveryMailtoHref,
  buildWhatsAppHref,
  changeUserPasswordByAdmin,
  copyToClipboard,
  generateSecurePassword,
  generateVerificationCode,
  getStudentLoginUrl,
} from '../../lib/adminUserProvisioning.ts';
import {
  clearPendingPasswordReset,
  fetchStudentPasswordByUid,
  getPendingPasswordReset,
  savePendingPasswordReset,
} from '../../lib/curriculumService.ts';

interface ChangePasswordModalProps {
  uid?: string;
  studentName: string;
  registerNumber?: string;
  schoolName?: string;
  classNameLabel?: string;
  phone?: string;
  username?: string;
  email: string;
  knownCurrentPassword?: string;
  initialVerificationCode?: string;
  onClose: () => void;
  onPasswordChanged: (newPassword: string) => void;
}

export function ChangePasswordModal({
  uid,
  studentName,
  registerNumber,
  schoolName,
  classNameLabel = 'Class 4',
  phone,
  username,
  email,
  knownCurrentPassword = '',
  initialVerificationCode = '',
  onClose,
  onPasswordChanged,
}: ChangePasswordModalProps) {
  const effectiveUid = uid || email.replace(/[^a-zA-Z0-9_-]/g, '_');
  const existingPending = getPendingPasswordReset(effectiveUid);

  const [currentPassword, setCurrentPassword] = useState(knownCurrentPassword);
  const [fetchingCurrent, setFetchingCurrent] = useState(false);
  const [newPassword, setNewPassword] = useState(
    () => existingPending?.newPassword || generateSecurePassword()
  );
  const [confirmPassword, setConfirmPassword] = useState(() => newPassword);
  const [verificationCode, setVerificationCode] = useState(
    () => existingPending?.verificationCode || generateVerificationCode()
  );
  const [enteredCode, setEnteredCode] = useState(
    () => initialVerificationCode || existingPending?.verificationCode || ''
  );
  const [verificationUrl, setVerificationUrl] = useState(() =>
    buildPasswordResetVerificationUrl({
      uid: effectiveUid,
      code: existingPending?.verificationCode || verificationCode,
      registerNumber,
    })
  );
  const [emailPrepared, setEmailPrepared] = useState(Boolean(existingPending));
  const [updatedPassword, setUpdatedPassword] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'login' | 'email' | 'link' | null>(null);
  const [showPasswords, setShowPasswords] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Automatically fetch this student's real saved password so admin does not have to type it manually
  useEffect(() => {
    let active = true;
    if (knownCurrentPassword) {
      setCurrentPassword((prev) => prev || knownCurrentPassword);
    }
    if (!uid) return;
    setFetchingCurrent(true);
    void fetchStudentPasswordByUid(uid)
      .then(({ password }) => {
        if (!active || !password) return;
        setCurrentPassword((prev) => (!prev || prev === knownCurrentPassword ? password : prev));
      })
      .finally(() => {
        if (active) setFetchingCurrent(false);
      });
    return () => {
      active = false;
    };
  }, [uid, knownCurrentPassword]);

  const persistResetPacket = (code: string, pwd: string) => {
    const nextUrl = buildPasswordResetVerificationUrl({
      uid: effectiveUid,
      code,
      registerNumber,
    });
    setVerificationCode(code);
    setNewPassword(pwd);
    setVerificationUrl(nextUrl);
    savePendingPasswordReset({
      uid: effectiveUid,
      registerNumber,
      verificationCode: code,
      newPassword: pwd,
      recoveryEmail: ADMIN_RECOVERY_EMAIL,
      verificationUrl: nextUrl,
      createdAt: new Date().toISOString(),
    });
    return nextUrl;
  };

  const resetEmailSubject = `nattonskillxjunior Password Reset — ${studentName}${registerNumber ? ` (${registerNumber})` : ''}`;
  const resetEmailBody = buildPasswordResetEmailMessage({
    name: studentName,
    registerNumber,
    username: username || registerNumber,
    email,
    className: classNameLabel,
    verificationCode,
    newPassword: newPassword.trim() || newPassword,
    verificationUrl,
    loginUrl: getStudentLoginUrl(),
  });
  const recoveryMailHref = buildRecoveryMailtoHref(resetEmailSubject, resetEmailBody);
  const recoveryGmailHref = buildRecoveryGmailHref(resetEmailSubject, resetEmailBody);

  const handleGenerateResetPacket = () => {
    setErrorMsg(null);
    const nextCode = generateVerificationCode();
    const nextPwd = generateSecurePassword();
    persistResetPacket(nextCode, nextPwd);
    setConfirmPassword(nextPwd);
    setEnteredCode(nextCode);
    setEmailPrepared(true);
    setNotice(
      `Generated verification code ${nextCode}, new password ${nextPwd}, and verification link for ${ADMIN_RECOVERY_EMAIL}.`
    );
  };

  const handlePrepareEmail = () => {
    setErrorMsg(null);
    const trimmedNext = newPassword.trim();
    if (trimmedNext.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    const nextUrl = persistResetPacket(verificationCode, trimmedNext);
    setEmailPrepared(true);
    setNotice(
      `Email ready for ${ADMIN_RECOVERY_EMAIL} with verification code ${verificationCode}, new password, and link: ${nextUrl}`
    );
  };

  const handleCopy = async (key: 'login' | 'email' | 'link', text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    }
  };

  const handleUpdate = async () => {
    setErrorMsg(null);
    setNotice(null);
    const trimmedCurrent = currentPassword.trim();
    const trimmedNext = newPassword.trim();
    const trimmedConfirm = confirmPassword.trim();
    const trimmedCode = enteredCode.trim();

    if (!trimmedCurrent) {
      setErrorMsg('Enter the student’s current password.');
      return;
    }
    if (trimmedNext.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    if (trimmedNext !== trimmedConfirm) {
      setErrorMsg('New password and confirm password do not match.');
      return;
    }
    if (trimmedCode && trimmedCode !== verificationCode) {
      setErrorMsg(`Verification code does not match (${verificationCode}).`);
      return;
    }

    setSaving(true);
    try {
      await changeUserPasswordByAdmin({
        email,
        currentPassword: trimmedCurrent,
        newPassword: trimmedNext,
      });
      setCurrentPassword(trimmedNext);
      setConfirmPassword(trimmedNext);
      setUpdatedPassword(trimmedNext);
      clearPendingPasswordReset(effectiveUid);
      onPasswordChanged(trimmedNext);
      setNotice(
        `Verified & updated! Real login password for ${studentName} is now "${trimmedNext}" and will automatically appear when sharing to parents.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update password.';
      setErrorMsg(
        msg.toLowerCase().includes('does not match')
          ? 'Current password does not match this student’s login password. Enter their current password once to update it — after that it saves automatically.'
          : msg
      );
    } finally {
      setSaving(false);
    }
  };

  const shareMessage = updatedPassword
    ? buildCredentialsShareMessage({
        name: studentName,
        email,
        username: username || registerNumber,
        registerNumber,
        schoolName,
        password: updatedPassword,
        className: classNameLabel,
        role: 'student',
        loginUrl: getStudentLoginUrl(),
      })
    : '';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
        <div className="px-5 py-4 bg-[#0B1B4A] text-white flex items-center justify-between gap-3 sticky top-0 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <KeyRound className="w-5 h-5 text-[#00C2FF] shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold truncate">
                Password Reset &amp; Verification
              </h3>
              <p className="text-xs text-slate-300 truncate">
                {studentName}
                {registerNumber ? ` · ${registerNumber}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-300 hover:text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {notice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-3.5 py-2.5 rounded-lg space-y-2 break-words">
              <p>{notice}</p>
              {updatedPassword && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <div className="w-full font-mono text-xs bg-white border border-emerald-200 rounded-md px-2.5 py-1.5 text-emerald-900">
                    Updated Password: <strong>{updatedPassword}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy('login', shareMessage)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#0B1B4A] text-white rounded-md hover:bg-[#132866] cursor-pointer"
                  >
                    {copiedKey === 'login' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedKey === 'login' ? 'Copied!' : 'Copy Parent Login'}
                  </button>
                  <a
                    href={buildWhatsAppHref(shareMessage, phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-emerald-600 text-white rounded-md hover:bg-emerald-700"
                  >
                    <MessageCircle className="w-3 h-3" />
                    Share on WhatsApp
                  </a>
                </div>
              )}
            </div>
          )}
          {errorMsg && (
            <div className="bg-red-50 border border-red-200 text-red-800 text-xs px-3.5 py-2.5 rounded-lg">
              {errorMsg}
            </div>
          )}

          {/* Student & Recovery Email summary */}
          <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-3 text-xs space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Username</span>
              <span className="font-mono font-semibold text-[#0B1B4A]">{username || registerNumber || email}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Student Login ID</span>
              <span className="font-mono text-slate-600 truncate">{email}</span>
            </div>
            <div className="flex justify-between gap-2 pt-1.5 border-t border-slate-200">
              <span className="text-slate-500">Reset / Verification Email</span>
              <span className="font-mono font-semibold text-[#0284C7]">{ADMIN_RECOVERY_EMAIL}</span>
            </div>
          </div>

          {/* Step 1: Verification Code, New Password & Auto Link */}
          <div className="bg-sky-50/60 border border-sky-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#0B1B4A] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0284C7]" />
                Verification Code &amp; New Password
              </div>
              <button
                type="button"
                onClick={handleGenerateResetPacket}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white border border-sky-200 text-[#0284C7] rounded-md hover:bg-sky-100 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Regenerate
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-white border border-sky-200 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-500 uppercase tracking-wide">Verification Code</div>
                <div className="font-mono text-base font-bold text-[#0B1B4A] tracking-widest mt-0.5">
                  {verificationCode}
                </div>
              </div>
              <div className="bg-white border border-sky-200 rounded-lg p-2.5">
                <div className="text-[10px] text-slate-500 uppercase tracking-wide">New Password</div>
                <div className="font-mono text-base font-bold text-emerald-700 mt-0.5 truncate">
                  {showPasswords ? newPassword : '••••••••'}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <Link2 className="w-3 h-3 text-[#0284C7]" />
                  Auto Verification Link
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy('link', verificationUrl)}
                  className="text-[#0284C7] font-semibold hover:underline cursor-pointer"
                >
                  {copiedKey === 'link' ? 'Copied Link!' : 'Copy Link'}
                </button>
              </div>
              <input
                type="text"
                readOnly
                value={verificationUrl}
                className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-white border border-sky-200 rounded-md text-slate-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <a
                href={recoveryGmailHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handlePrepareEmail}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#00A8E8] text-white rounded-lg hover:bg-[#0284C7]"
              >
                <Mail className="w-3.5 h-3.5" />
                Open in Gmail ({ADMIN_RECOVERY_EMAIL})
              </a>
              <a
                href={recoveryMailHref}
                onClick={handlePrepareEmail}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-sky-200 text-[#0284C7] rounded-lg hover:bg-sky-100"
              >
                Mail App
              </a>
              <button
                type="button"
                onClick={() => {
                  handlePrepareEmail();
                  void handleCopy('email', resetEmailBody);
                }}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold bg-white border border-slate-200 text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {copiedKey === 'email' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'email' ? 'Copied Email!' : 'Copy Email Details'}
              </button>
            </div>
            <p className="text-[10px] text-slate-600 leading-snug">
              {emailPrepared
                ? `Verification packet saved for ${studentName}. `
                : ''}
              Opens a pre-filled draft to <strong>{ADMIN_RECOVERY_EMAIL}</strong> with the code, new password &amp; link (automatic background email sending requires an SMTP/email API key).
            </p>
          </div>

          {/* Step 2: Confirm & Apply Real Password */}
          <div className="space-y-3 pt-1">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-[#0B1B4A] inline-flex items-center gap-1.5">
                  Current Password
                  {fetchingCurrent && <Loader2 className="w-3 h-3 animate-spin text-[#0284C7]" />}
                </label>
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-[#0B1B4A] cursor-pointer"
                >
                  {showPasswords ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  {showPasswords ? 'Hide' : 'Show'}
                </button>
              </div>
              <input
                type={showPasswords ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder={
                  fetchingCurrent
                    ? 'Auto-fetching saved password...'
                    : 'Auto-filled if saved, or enter once for past student'
                }
                className="w-full px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
                  New Password (6+ chars)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => {
                      const next = e.target.value;
                      setNewPassword(next);
                      savePendingPasswordReset({
                        uid: effectiveUid,
                        registerNumber,
                        verificationCode,
                        newPassword: next,
                        recoveryEmail: ADMIN_RECOVERY_EMAIL,
                        verificationUrl,
                        createdAt: new Date().toISOString(),
                      });
                    }}
                    className="flex-1 min-w-0 px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const nextPwd = generateSecurePassword();
                      persistResetPacket(verificationCode, nextPwd);
                      setConfirmPassword(nextPwd);
                    }}
                    className="p-2 border border-slate-200 rounded-lg bg-white text-slate-600 hover:text-[#0284C7] cursor-pointer shrink-0"
                    title="Generate new easy password"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
                  Confirm Password
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Verification Code (optional for signed-in Admin)
              </label>
              <input
                type="text"
                value={enteredCode}
                onChange={(e) => setEnteredCode(e.target.value.trim())}
                placeholder="6-digit code"
                className="w-full px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg tracking-widest"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleUpdate()}
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#0B1B4A] text-white text-xs font-semibold rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
            {saving ? 'Updating Password...' : 'Reset & Save Password'}
          </button>
        </div>
      </div>
    </div>
  );
}
