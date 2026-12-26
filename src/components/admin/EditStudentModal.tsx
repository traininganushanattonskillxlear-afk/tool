import { Loader2, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import { adminUpdateUser, saveStudentDirectoryEntry } from '../../lib/curriculumService.ts';
import type {
  ClassLevel,
  StudentDirectoryEntry,
  UserProfile,
} from '../../types/curriculum.ts';

interface EditStudentModalProps {
  user: UserProfile;
  directoryEntry?: StudentDirectoryEntry;
  registerNumber: string;
  classes: ClassLevel[];
  actorUid: string;
  isAdmin: boolean;
  onSaved: (entry: StudentDirectoryEntry, patch: { name: string; classId: string; status: 'active' | 'inactive' }) => Promise<void> | void;
  onClose: () => void;
}

export function EditStudentModal({
  user,
  directoryEntry,
  registerNumber,
  classes,
  actorUid,
  isAdmin,
  onSaved,
  onClose,
}: EditStudentModalProps) {
  const [regNo, setRegNo] = useState(registerNumber || directoryEntry?.registerNumber || '');
  const [name, setName] = useState(user.name || directoryEntry?.name || '');
  const [schoolName, setSchoolName] = useState(directoryEntry?.schoolName || '');
  const [phone, setPhone] = useState(directoryEntry?.phone || '');
  const [classId, setClassId] = useState(user.classId || directoryEntry?.classId || classes[0]?.id || 'class_4');
  const [username, setUsername] = useState(directoryEntry?.username || registerNumber || '');
  const [status, setStatus] = useState<'active' | 'inactive'>(user.status || 'active');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedName = name.trim();
    const trimmedReg = regNo.trim().toLowerCase();
    const trimmedUsername = (username.trim() || trimmedReg || user.email.split('@')[0]).toLowerCase();

    if (!trimmedName) {
      setErrorMsg('Student name is required.');
      return;
    }
    if (!trimmedReg) {
      setErrorMsg('Register No. is required (e.g. na001).');
      return;
    }

    setSaving(true);
    try {
      if (isAdmin) {
        await adminUpdateUser(user.uid, {
          name: trimmedName,
          classId,
          status,
        });
      }
      const saved = await saveStudentDirectoryEntry({
        uid: user.uid,
        registerNumber: trimmedReg,
        name: trimmedName,
        schoolName: schoolName.trim(),
        classId,
        username: trimmedUsername,
        email: directoryEntry?.email || user.email,
        phone: phone.trim() || undefined,
        createdBy: directoryEntry?.createdBy || actorUid,
      });
      await onSaved(saved.entry, { name: trimmedName, classId, status });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update student details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
        <div className="px-5 py-4 bg-[#0B1B4A] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Pencil className="w-4 h-4 text-[#00C2FF] shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold truncate">Edit Student Details</h3>
              <p className="text-xs text-slate-300 truncate">{user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-300 hover:text-white cursor-pointer"
            aria-label="Close edit modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {errorMsg && (
            <div className="bg-red-50 border border-red-200 text-red-800 text-xs px-3.5 py-2.5 rounded-lg">
              {errorMsg}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
                Register No.
              </label>
              <input
                type="text"
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                placeholder="na001"
                className="w-full px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
                Class
              </label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.className}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
              Student Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter student full name"
              className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
              required
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
                School Name
              </label>
              <input
                type="text"
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                placeholder="School name"
                className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
                Parent Phone (WhatsApp)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit phone"
                className="w-full px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="na001"
                className="w-full px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg"
              />
            </div>

            {isAdmin && (
              <div>
                <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
                  Account Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium border border-slate-200 text-slate-700 bg-white rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
