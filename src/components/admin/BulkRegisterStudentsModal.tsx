import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useState } from 'react';
import {
  ADMIN_RECOVERY_EMAIL,
  buildCredentialsShareMessage,
  buildWhatsAppHref,
  copyToClipboard,
  createAccountByAdmin,
  generateSecurePassword,
  getAppLoginUrl,
  getStudentLoginUrl,
  STUDENT_LOGIN_DOMAIN,
  suggestStudentEmail,
  type ProvisionAccountResult,
} from '../../lib/adminUserProvisioning.ts';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import { logAuditEvent } from '../../lib/curriculumService.ts';
import type { ClassLevel, UserProfile } from '../../types/curriculum.ts';

interface DraftRow {
  id: string;
  name: string;
  schoolName: string;
  email: string;
  phone: string;
  password: string;
  classId: string;
  role: 'student' | 'teacher';
}

interface BulkRegisterStudentsModalProps {
  actor: UserProfile;
  isAdmin: boolean;
  classes: ClassLevel[];
  onClose: () => void;
  onAccountsCreated: (created: ProvisionAccountResult[]) => Promise<void> | void;
}

function makeEmptyRow(
  classId: string,
  role: 'student' | 'teacher' = 'student',
  schoolName = ''
): DraftRow {
  return {
    id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    schoolName,
    email: '',
    phone: '',
    password: generateSecurePassword(),
    classId,
    role,
  };
}

export function BulkRegisterStudentsModal({
  actor,
  isAdmin,
  classes,
  onClose,
  onAccountsCreated,
}: BulkRegisterStudentsModalProps) {
  const allClasses = mergeClassesWithDefaults(classes);
  const defaultClass = allClasses[0]?.id || 'class_4';
  const [entryMode, setEntryMode] = useState<'rows' | 'paste'>('rows');
  const [batchClassId, setBatchClassId] = useState<string>(defaultClass);
  const [batchRole, setBatchRole] = useState<'student' | 'teacher'>('student');
  const [batchSchoolName, setBatchSchoolName] = useState('');
  const [emailDomain, setEmailDomain] = useState('skillxjunior.in');
  const [sendVerification, setSendVerification] = useState(false);

  const [rows, setRows] = useState<DraftRow[]>([
    makeEmptyRow(defaultClass, 'student'),
    makeEmptyRow(defaultClass, 'student'),
    makeEmptyRow(defaultClass, 'student'),
  ]);
  const [pasteText, setPasteText] = useState('');
  const [showPasswords, setShowPasswords] = useState(true);

  const [creating, setCreating] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [results, setResults] = useState<ProvisionAccountResult[] | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const getClassName = (classId: string) =>
    allClasses.find((c) => c.id === classId)?.className || classId || 'Class 4';

  const updateRow = (id: string, patch: Partial<DraftRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const addRows = (count: number) => {
    setRows((prev) => [
      ...prev,
      ...Array.from({ length: count }, () => makeEmptyRow(batchClassId, batchRole, batchSchoolName)),
    ]);
  };

  const removeRow = (id: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const handleApplyBatchDefaults = () => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        classId: batchClassId,
        schoolName: batchSchoolName.trim() || r.schoolName,
        role: isAdmin ? batchRole : 'student',
      }))
    );
  };

  const handleAutoFillCredentials = () => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        email:
          r.email.trim() ||
          (r.name.trim()
            ? suggestStudentEmail(r.name, getClassName(r.classId), emailDomain)
            : ''),
        password: r.password.trim().length >= 6 ? r.password : generateSecurePassword(),
      }))
    );
  };

  const handleParseBulkPaste = () => {
    setErrorMsg(null);
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) {
      setErrorMsg('Paste at least one student line first.');
      return;
    }

    const parsed: DraftRow[] = lines.map((line) => {
      // Supports: "Name", "Name, email", "Name, email, password", "Name, email, password, Class 5, 9876543210"
      const parts = line.split(/[,\t;]+/).map((p) => p.trim());
      const name = parts[0] || 'Student';
      const maybeClass = parts[3]
        ? allClasses.find((c) => c.className.toLowerCase() === parts[3].toLowerCase())?.id
        : undefined;
      const classId = maybeClass || batchClassId;
      const email =
        parts[1] && parts[1].includes('@')
          ? parts[1].toLowerCase()
          : suggestStudentEmail(name, getClassName(classId), emailDomain);
      const password = parts[2] && parts[2].length >= 6 ? parts[2] : generateSecurePassword();
      const phone = (parts[4] || '').slice(0, 32);

      return {
        id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        schoolName: batchSchoolName.trim(),
        email,
        phone,
        password,
        classId,
        role: isAdmin ? batchRole : 'student',
      };
    });

    setRows(parsed);
    setEntryMode('rows');
  };

  const validRows = rows.filter((r) => r.name.trim() || r.email.trim());

  const handleCreateAll = async () => {
    setErrorMsg(null);
    if (!validRows.length) {
      setErrorMsg('Add at least one student name and email before creating accounts.');
      return;
    }

    // Auto-fill missing email only; never silently overwrite a short password typed by the admin
    const prepared = validRows.map((r) => {
      const cleanName = r.name.trim();
      const cleanEmail =
        r.email.trim().toLowerCase() ||
        (cleanName ? suggestStudentEmail(cleanName, getClassName(r.classId), emailDomain) : '');
      const cleanPass = r.password.trim();
      return {
        ...r,
        name: cleanName,
        email: cleanEmail,
        password: cleanPass,
        role: isAdmin ? r.role : ('student' as const),
      };
    });

    const invalidRow = prepared.find(
      (r) => !r.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email) || r.password.length < 6
    );
    if (invalidRow) {
      setErrorMsg(
        `Check row for "${invalidRow.name || invalidRow.email || 'blank row'}": requires full name, valid email, and password (6+ chars).`
      );
      return;
    }

    setCreating(true);
    const createdList: ProvisionAccountResult[] = [];
    for (let i = 0; i < prepared.length; i += 1) {
      const item = prepared[i];
      setProgressText(`Creating account ${i + 1} of ${prepared.length}: ${item.name}...`);
      const res = await createAccountByAdmin({
        name: item.name,
        email: item.email,
        password: item.password,
        classId: item.classId,
        role: item.role,
        sendVerification: sendVerification || item.role === 'teacher',
      });
      createdList.push({
        ...res,
        schoolName: (item.schoolName.trim() || batchSchoolName.trim()).slice(0, 160),
        phone: item.phone.trim() || undefined,
      });
    }

    const succeeded = createdList.filter((r) => r.success);
    if (succeeded.length > 0) {
      await logAuditEvent({
        actorId: actor.uid,
        actorName: actor.name,
        action: 'bulk_users_registered',
        targetType: 'user',
        targetId: `${succeeded.length}_users`,
        summary: `Registered ${succeeded.length} account(s) from Admin Panel.`,
      }).catch(() => undefined);
      await onAccountsCreated(succeeded);
    }

    setResults(createdList);
    setCreating(false);
    setProgressText('');
  };

  const handleCopyOne = async (res: ProvisionAccountResult) => {
    const msg = buildCredentialsShareMessage({
      name: res.name,
      email: res.email,
      username: res.username,
      registerNumber: res.registerNumber,
      schoolName: res.schoolName,
      password: res.password,
      className: getClassName(res.classId),
      role: res.role,
    });
    const ok = await copyToClipboard(msg);
    if (ok) {
      setCopiedId(res.email);
      setTimeout(() => setCopiedId((prev) => (prev === res.email ? null : prev)), 2000);
    }
  };

  const handleCopyAll = async () => {
    if (!results) return;
    const text = results
      .filter((r) => r.success)
      .map((r) =>
        buildCredentialsShareMessage({
          name: r.name,
          email: r.email,
          username: r.username,
          registerNumber: r.registerNumber,
          schoolName: r.schoolName,
          password: r.password,
          className: getClassName(r.classId),
          role: r.role,
        })
      )
      .join('\n\n------------------------------\n\n');
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId('__all__');
      setTimeout(() => setCopiedId((prev) => (prev === '__all__' ? null : prev)), 2000);
    }
  };

  const handleDownloadCsv = () => {
    if (!results) return;
    const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const headers = ['Name', 'School Name', 'Phone Number', 'Class', 'Role', 'Login URL', 'Username (Email)', 'Password', 'Status'];
    const csvRows = results.map((r) => [
      r.name,
      r.schoolName || '',
      r.phone || '',
      getClassName(r.classId),
      r.role,
      r.role === 'student' ? getStudentLoginUrl() : getAppLoginUrl(),
      r.email,
      r.success ? r.password : '',
      r.success ? 'Created' : `Failed: ${r.error || 'Error'}`,
    ]);
    const csv = [headers, ...csvRows].map((row) => row.map(escape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skillx_student_credentials_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const successCount = results ? results.filter((r) => r.success).length : 0;
  const failCount = results ? results.filter((r) => !r.success).length : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-[#0B1B4A] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#00A8E8]/20 flex items-center justify-center">
              <UserPlus className="w-5 h-5 text-[#00C2FF]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold leading-tight">
                {results ? 'Share Student Login Credentials' : 'Register Multiple Students & Teachers'}
              </h2>
              <p className="text-xs text-slate-300">
                {results
                  ? `${successCount} created${failCount ? ` · ${failCount} failed` : ''} — copy, share via WhatsApp/Email, or download CSV.`
                  : 'Create multiple accounts at once without signing out, then share each student’s username & password.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={creating}
            className="p-1.5 text-slate-300 hover:text-white cursor-pointer disabled:opacity-40"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="bg-red-50 border border-red-200 text-red-800 text-xs sm:text-sm px-4 py-3 rounded-lg">
              {errorMsg}
            </div>
          )}

          {!results ? (
            <>
              {/* Defaults & Mode Switcher */}
              <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Default Class
                    </label>
                    <select
                      value={batchClassId}
                      onChange={(e) => setBatchClassId(e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      {allClasses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.className}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isAdmin && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Default Role
                      </label>
                      <select
                        value={batchRole}
                        onChange={(e) => setBatchRole(e.target.value as 'student' | 'teacher')}
                        className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="student">Student</option>
                        <option value="teacher">Teacher</option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Default School Name
                    </label>
                    <input
                      type="text"
                      value={batchSchoolName}
                      onChange={(e) => setBatchSchoolName(e.target.value)}
                      placeholder="e.g., National Public School"
                      className="w-44 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Auto-Email Domain
                    </label>
                    <input
                      type="text"
                      value={emailDomain}
                      onChange={(e) => setEmailDomain(e.target.value)}
                      placeholder="skillxjunior.in"
                      className="w-36 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  {entryMode === 'rows' && (
                    <button
                      type="button"
                      onClick={handleApplyBatchDefaults}
                      className="px-3 py-1.5 text-xs font-medium text-[#0B1B4A] bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                      Apply to All Rows
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setEntryMode('rows')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                      entryMode === 'rows'
                        ? 'bg-white text-[#0B1B4A] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Table Rows
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryMode('paste')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                      entryMode === 'paste'
                        ? 'bg-white text-[#0B1B4A] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Bulk Paste / CSV
                  </button>
                </div>
              </div>

              {entryMode === 'paste' ? (
                <div className="space-y-3">
                  <div className="text-xs text-slate-600 leading-relaxed">
                    Paste one student per line. You can paste <strong>just names</strong> (usernames &amp; passwords will be auto-generated) or comma-separated values:
                    <span className="block font-mono text-[11px] text-[#0284C7] mt-1">
                      Full Name, email@domain.com, Password123, Class 4, 9876543210
                    </span>
                  </div>
                  <textarea
                    rows={8}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={`Aarav Sharma\nDiya Patel, diya.patel@school.in\nRohan Verma, rohan5@school.in, SkillX@2026, Class 5, 9876543210`}
                    className="w-full p-3.5 text-sm font-mono border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#00A8E8]/40 focus:border-[#00A8E8]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleParseBulkPaste}
                      className="px-4 py-2 bg-[#0B1B4A] text-white text-xs font-semibold rounded-lg hover:bg-[#132866] cursor-pointer"
                    >
                      Parse into List
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => addRows(1)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Row
                      </button>
                      <button
                        type="button"
                        onClick={() => addRows(5)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add 5 Rows
                      </button>
                      <button
                        type="button"
                        onClick={handleAutoFillCredentials}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-sky-50 border border-sky-200 text-[#0284C7] rounded-lg hover:bg-sky-100 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Auto-Fill Emails &amp; Passwords
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPasswords((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-[#0B1B4A] cursor-pointer"
                    >
                      {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {showPasswords ? 'Hide Passwords' : 'Show Passwords'}
                    </button>
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#F8FAFC] text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-2.5 font-medium">#</th>
                            <th className="px-3 py-2.5 font-medium min-w-[160px]">Full Name *</th>
                            <th className="px-3 py-2.5 font-medium min-w-[160px]">School Name</th>
                            <th className="px-3 py-2.5 font-medium min-w-[200px]">Username (Email) *</th>
                            <th className="px-3 py-2.5 font-medium min-w-[135px]">Phone (WhatsApp)</th>
                            <th className="px-3 py-2.5 font-medium min-w-[155px]">Password (6+ chars) *</th>
                            <th className="px-3 py-2.5 font-medium min-w-[115px]">Class</th>
                            {isAdmin && <th className="px-3 py-2.5 font-medium min-w-[100px]">Role</th>}
                            <th className="px-3 py-2.5 font-medium text-right">Remove</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rows.map((row, idx) => (
                            <tr key={row.id} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={row.name}
                                  onChange={(e) => updateRow(row.id, { name: e.target.value })}
                                  placeholder="Student Name"
                                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md bg-white"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={row.schoolName}
                                  onChange={(e) => updateRow(row.id, { schoolName: e.target.value })}
                                  placeholder={batchSchoolName || 'School Name'}
                                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md bg-white"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="email"
                                  value={row.email}
                                  onChange={(e) => updateRow(row.id, { email: e.target.value })}
                                  placeholder="Auto-filled if left blank"
                                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md bg-white font-mono"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="tel"
                                  value={row.phone}
                                  onChange={(e) => updateRow(row.id, { phone: e.target.value })}
                                  placeholder="e.g. 9876543210"
                                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md bg-white font-mono"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-1">
                                  <input
                                    type={showPasswords ? 'text' : 'password'}
                                    value={row.password}
                                    onChange={(e) => updateRow(row.id, { password: e.target.value })}
                                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md bg-white font-mono"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => updateRow(row.id, { password: generateSecurePassword() })}
                                    title="Generate new password"
                                    className="p-1.5 text-slate-400 hover:text-[#0284C7] cursor-pointer"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  value={row.classId}
                                  onChange={(e) => updateRow(row.id, { classId: e.target.value })}
                                  className="w-full px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                                >
                                  {allClasses.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.className}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              {isAdmin && (
                                <td className="px-3 py-2">
                                  <select
                                    value={row.role}
                                    onChange={(e) =>
                                      updateRow(row.id, { role: e.target.value as 'student' | 'teacher' })
                                    }
                                    className="w-full px-2 py-1.5 border border-slate-200 rounded-md bg-white"
                                  >
                                    <option value="student">Student</option>
                                    <option value="teacher">Teacher</option>
                                  </select>
                                </td>
                              )}
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => removeRow(row.id)}
                                  disabled={rows.length === 1}
                                  className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-30"
                                  aria-label="Remove row"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 pt-1">
                    <input
                      type="checkbox"
                      checked={sendVerification}
                      onChange={(e) => setSendVerification(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Also send verification email to student addresses (leave unchecked if using school/generated usernames; teachers always receive a verification email).
                  </label>
                </div>
              )}
            </>
          ) : (
            /* Results & Share Credentials View */
            <div className="space-y-4">
              <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs px-4 py-3 rounded-xl">
                <strong>Important:</strong> For security, passwords are shown now for sharing and are not stored in plain text in the database. Use <strong>Copy</strong>, <strong>WhatsApp</strong>, <strong>Email</strong>, or <strong>Download CSV</strong> before closing.
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyAll()}
                    disabled={successCount === 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-40"
                  >
                    {copiedId === '__all__' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === '__all__' ? 'Copied All!' : 'Copy All Credentials'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Credentials CSV
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-[#0B1B4A] cursor-pointer"
                >
                  {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showPasswords ? 'Hide Passwords' : 'Show Passwords'}
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#F8FAFC] text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3 font-medium">Student / Role</th>
                        <th className="px-4 py-3 font-medium">Class</th>
                        <th className="px-4 py-3 font-medium">Username (Email)</th>
                        <th className="px-4 py-3 font-medium">Password</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium text-right">Share with Student</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {results.map((res) => {
                        const shareText = res.success
                          ? buildCredentialsShareMessage({
                              name: res.name,
                              email: res.email,
                              username: res.username,
                              registerNumber: res.registerNumber,
                              schoolName: res.schoolName,
                              password: res.password,
                              className: getClassName(res.classId),
                              role: res.role,
                            })
                          : '';
                        const waHref = buildWhatsAppHref(shareText, res.phone);
                        const mailRecipient =
                          res.role === 'student' &&
                          res.email.toLowerCase().endsWith(`@${STUDENT_LOGIN_DOMAIN}`)
                            ? ADMIN_RECOVERY_EMAIL
                            : res.email;
                        const mailHref = `mailto:${encodeURIComponent(mailRecipient)}?subject=${encodeURIComponent('Your nattonskillxjunior Login Details')}&body=${encodeURIComponent(shareText)}`;
                        return (
                          <tr key={`${res.email}_${res.name}`} className="hover:bg-slate-50">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[#0B1B4A]">{res.name}</div>
                              <div className="text-[11px] text-slate-500 capitalize">
                                {res.role}
                                {res.phone ? ` · ${res.phone}` : ''}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-slate-600">{getClassName(res.classId)}</td>
                            <td className="px-4 py-3 font-mono text-[#0B1B4A]">{res.email}</td>
                            <td className="px-4 py-3 font-mono text-[#0284C7] font-semibold">
                              {res.success ? (showPasswords ? res.password : '••••••••') : '—'}
                            </td>
                            <td className="px-4 py-3">
                              {res.success ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {res.role === 'teacher' && !res.rolePromoted
                                    ? 'Created (set role)'
                                    : 'Created'}
                                </span>
                              ) : (
                                <span className="text-red-700 font-medium">{res.error || 'Failed'}</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {res.success && (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyOne(res)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-slate-200 bg-white text-[#0B1B4A] rounded-md hover:bg-slate-50 cursor-pointer"
                                  >
                                    {copiedId === res.email ? (
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    {copiedId === res.email ? 'Copied' : 'Copy'}
                                  </button>
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded-md hover:bg-emerald-700"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    WhatsApp
                                  </a>
                                  <a
                                    href={mailHref}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#00A8E8] text-white rounded-md hover:bg-[#0284C7]"
                                  >
                                    <Mail className="w-3 h-3" />
                                    Email
                                  </a>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-[#F8FAFC] border-t border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="text-xs text-slate-500">
            {creating
              ? progressText
              : results
                ? `Login URL included in share messages: ${batchRole === 'student' ? getStudentLoginUrl() : getAppLoginUrl()}`
                : `${validRows.length} account(s) ready to register`}
          </div>
          <div className="flex items-center gap-2">
            {!results ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={creating}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateAll()}
                  disabled={creating || validRows.length === 0}
                  className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-50"
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                  {creating ? 'Creating Accounts...' : `Create ${validRows.length} Account${validRows.length === 1 ? '' : 's'}`}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setResults(null);
                    setRows([makeEmptyRow(batchClassId, batchRole)]);
                  }}
                  className="px-4 py-2 text-xs font-medium text-[#0B1B4A] bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Register More
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer"
                >
                  Done
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
