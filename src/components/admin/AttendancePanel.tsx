import { CalendarCheck2, CheckCircle2, Download, Loader2, MessageCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buildWhatsAppHref } from '../../lib/adminUserProvisioning.ts';
import {
  buildWeekendAttendanceWhatsAppMessage,
  formatShortDate,
  getDayOfWeekLabel,
  getWeekendPairForDate,
} from '../../lib/attendanceUtils.ts';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import { extractRegisterNumberFromUser, saveAttendanceBatch } from '../../lib/curriculumService.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  ClassLevel,
  StudentDirectoryEntry,
  UserProfile,
} from '../../types/curriculum.ts';

interface AttendancePanelProps {
  actor: UserProfile;
  classes: ClassLevel[];
  students: UserProfile[];
  studentDirectory?: StudentDirectoryEntry[];
  attendanceRecords: AttendanceRecord[];
  attendanceSynced: boolean;
  onRefresh: () => Promise<void>;
}

const STATUS_OPTIONS: Array<{ value: AttendanceStatus; label: string; activeClass: string }> = [
  { value: 'present', label: 'Present', activeClass: 'bg-emerald-600 text-white border-emerald-600' },
  { value: 'absent', label: 'Absent', activeClass: 'bg-red-600 text-white border-red-600' },
  { value: 'late', label: 'Late', activeClass: 'bg-amber-500 text-white border-amber-500' },
  { value: 'excused', label: 'Excused', activeClass: 'bg-sky-600 text-white border-sky-600' },
];

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

export function AttendancePanel({
  actor,
  classes,
  students,
  studentDirectory = [],
  attendanceRecords,
  attendanceSynced,
  onRefresh,
}: AttendancePanelProps) {
  const allClasses = useMemo(() => mergeClassesWithDefaults(classes), [classes]);
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [selectedClassId, setSelectedClassId] = useState('all');
  const [draftStatus, setDraftStatus] = useState<Record<string, AttendanceStatus>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dirByUid = useMemo(() => {
    const map = new Map<string, StudentDirectoryEntry>();
    for (const d of studentDirectory) map.set(d.uid, d);
    return map;
  }, [studentDirectory]);

  const visibleStudents = useMemo(() => {
    const filtered =
      selectedClassId === 'all'
        ? students
        : students.filter((s) => (s.classId || 'class_4') === selectedClassId);
    return filtered.sort((a, b) => {
      const ra = extractRegisterNumberFromUser(a, dirByUid.get(a.uid)) || '';
      const rb = extractRegisterNumberFromUser(b, dirByUid.get(b.uid)) || '';
      if (ra && rb) return ra.localeCompare(rb, undefined, { numeric: true });
      if (ra) return -1;
      if (rb) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [students, selectedClassId, dirByUid]);

  useEffect(() => {
    const nextStatus: Record<string, AttendanceStatus> = {};
    const nextNotes: Record<string, string> = {};
    for (const s of visibleStudents) {
      const match = attendanceRecords.find(
        (r) =>
          r.date === selectedDate &&
          r.studentId === s.uid &&
          (selectedClassId === 'all' ? true : r.classId === selectedClassId)
      );
      nextStatus[s.uid] = match?.status || 'present';
      nextNotes[s.uid] = match?.note || '';
    }
    setDraftStatus(nextStatus);
    setDraftNotes(nextNotes);
  }, [selectedDate, selectedClassId, visibleStudents, attendanceRecords]);

  const handleMarkAll = (status: AttendanceStatus) => {
    const next: Record<string, AttendanceStatus> = {};
    for (const s of visibleStudents) next[s.uid] = status;
    setDraftStatus(next);
  };

  const handleSave = async () => {
    if (visibleStudents.length === 0) return;
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const entries = visibleStudents.map((s) => ({
        studentId: s.uid,
        studentName: s.name,
        classId: s.classId || (selectedClassId === 'all' ? 'class_4' : selectedClassId),
        date: selectedDate,
        status: draftStatus[s.uid] || 'present',
        note: (draftNotes[s.uid] || '').trim(),
      }));
      const res = await saveAttendanceBatch({
        entries,
        actor: { uid: actor.uid, name: actor.name },
      });
      await onRefresh();
      setNotice(
        `Saved date-wise attendance for ${res.savedCount} student${res.savedCount === 1 ? '' : 's'} on ${selectedDate}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save attendance.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['Date', 'Reg. No.', 'Student Name', 'School Name', 'Class', 'Status', 'Note', 'Marked By'];
    const rows = attendanceRecords
      .filter((r) => (selectedClassId === 'all' ? true : r.classId === selectedClassId))
      .map((r) => {
        const dir = dirByUid.get(r.studentId);
        const student = students.find((s) => s.uid === r.studentId);
        return [
          r.date,
          extractRegisterNumberFromUser(student, dir) || '',
          r.studentName,
          dir?.schoolName || '',
          allClasses.find((c) => c.id === r.classId)?.className || r.classId,
          r.status,
          r.note || '',
          r.markedByName,
        ];
      });
    const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance_${selectedClassId}_${selectedDate}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const studentRate = (uid: string) => {
    const recs = attendanceRecords.filter((r) => r.studentId === uid);
    if (recs.length === 0) return null;
    const attended = recs.filter((r) => r.status === 'present' || r.status === 'late').length;
    return {
      pct: Math.round((attended / recs.length) * 100),
      total: recs.length,
    };
  };

  const selectedDayLabel = getDayOfWeekLabel(selectedDate);
  const activeWeekend = useMemo(() => getWeekendPairForDate(selectedDate), [selectedDate]);

  const getStudentWeekendInfo = (studentId: string) => {
    const savedSat = attendanceRecords.find(
      (r) => r.studentId === studentId && r.date === activeWeekend.saturday
    );
    const savedSun = attendanceRecords.find(
      (r) => r.studentId === studentId && r.date === activeWeekend.sunday
    );
    const satStatus: AttendanceStatus | null =
      selectedDate === activeWeekend.saturday && draftStatus[studentId]
        ? draftStatus[studentId]
        : savedSat?.status || null;
    const sunStatus: AttendanceStatus | null =
      selectedDate === activeWeekend.sunday && draftStatus[studentId]
        ? draftStatus[studentId]
        : savedSun?.status || null;
    const satNote =
      selectedDate === activeWeekend.saturday
        ? (draftNotes[studentId] ?? savedSat?.note ?? '').trim()
        : (savedSat?.note || '').trim();
    const sunNote =
      selectedDate === activeWeekend.sunday
        ? (draftNotes[studentId] ?? savedSun?.note ?? '').trim()
        : (savedSun?.note || '').trim();
    return { satStatus, sunStatus, satNote, sunNote };
  };

  const todayCount = (status: AttendanceStatus) =>
    visibleStudents.filter((s) => (draftStatus[s.uid] || 'present') === status).length;

  const badgeTone = (status: AttendanceStatus | null) => {
    if (status === 'present') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'late') return 'bg-amber-50 text-amber-700 border-amber-200';
    if (status === 'absent') return 'bg-red-50 text-red-700 border-red-200';
    if (status === 'excused') return 'bg-sky-50 text-sky-700 border-sky-200';
    return 'bg-slate-50 text-slate-500 border-slate-200';
  };

  const shortStatus = (status: AttendanceStatus | null) => {
    if (status === 'present') return 'Present';
    if (status === 'late') return 'Late';
    if (status === 'absent') return 'Absent';
    if (status === 'excused') return 'Excused';
    return '—';
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-lg">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm px-4 py-3 rounded-lg">
          {errorMsg}
        </div>
      )}

      {/* Controls — Date-wise & Class-wise only */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Attendance Date {selectedDayLabel ? `(${selectedDayLabel})` : ''}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-[#F8FAFC]"
                />
                <button
                  type="button"
                  onClick={() => setSelectedDate(activeWeekend.saturday)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                    selectedDate === activeWeekend.saturday
                      ? 'bg-[#0B1B4A] text-white border-[#0B1B4A]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Sat ({formatShortDate(activeWeekend.saturday)})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(activeWeekend.sunday)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                    selectedDate === activeWeekend.sunday
                      ? 'bg-[#0B1B4A] text-white border-[#0B1B4A]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Sun ({formatShortDate(activeWeekend.sunday)})
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Class</label>
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-[#F8FAFC]"
              >
                <option value="all">All Classes (4–9)</option>
                {allClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.className}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleMarkAll('present')}
              disabled={visibleStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-emerald-300 text-emerald-800 bg-emerald-50 rounded-lg hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Mark All Present
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={attendanceRecords.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-[#0B1B4A] bg-white rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || visibleStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarCheck2 className="w-3.5 h-3.5" />}
              {saving ? 'Saving...' : 'Save Attendance'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setSelectedClassId('all')}
            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer transition-colors ${
              selectedClassId === 'all'
                ? 'bg-[#0B1B4A] text-white border-[#0B1B4A]'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            All Classes
          </button>
          {allClasses.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedClassId(c.id)}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer transition-colors ${
                selectedClassId === c.id
                  ? 'bg-[#00A8E8] text-[#06102E] border-[#00A8E8]'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {c.className}
            </button>
          ))}
        </div>
      </div>

      {/* Live Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Present</div>
          <div className="font-display text-2xl font-bold text-emerald-700 tabular-nums">{todayCount('present')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Absent</div>
          <div className="font-display text-2xl font-bold text-red-600 tabular-nums">{todayCount('absent')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Late</div>
          <div className="font-display text-2xl font-bold text-amber-600 tabular-nums">{todayCount('late')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Excused</div>
          <div className="font-display text-2xl font-bold text-sky-700 tabular-nums">{todayCount('excused')}</div>
        </div>
      </div>

      {/* Date-wise Roll Call Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
              Date-Wise Attendance ({visibleStudents.length} student{visibleStudents.length === 1 ? '' : 's'})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Active weekend: <strong className="text-[#0B1B4A]">{activeWeekend.label}</strong> · Click WhatsApp to notify parents of Saturday &amp; Sunday attendance.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {selectedDate}{selectedDayLabel ? ` · ${selectedDayLabel}` : ''}
          </span>
        </div>
        {visibleStudents.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No students registered in this class yet. Add students in <strong>Student Register</strong> first.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Reg. No.</th>
                  <th className="px-4 py-3 font-medium">Student &amp; School</th>
                  <th className="px-4 py-3 font-medium">Class</th>
                  <th className="px-4 py-3 font-medium">Sat / Sun</th>
                  <th className="px-4 py-3 font-medium">Overall Rate</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Note</th>
                  <th className="px-4 py-3 font-medium text-right">Parent Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleStudents.map((s) => {
                  const dir = dirByUid.get(s.uid);
                  const rate = studentRate(s.uid);
                  const currentStatus = draftStatus[s.uid] || 'present';
                  const regNo = extractRegisterNumberFromUser(s, dir) || '';
                  const classLabel = allClasses.find((c) => c.id === s.classId)?.className || 'Class 4';
                  const weekend = getStudentWeekendInfo(s.uid);
                  const waMessage = buildWeekendAttendanceWhatsAppMessage({
                    studentName: s.name,
                    registerNumber: regNo || undefined,
                    schoolName: dir?.schoolName || undefined,
                    className: classLabel,
                    saturdayDate: activeWeekend.saturday,
                    sundayDate: activeWeekend.sunday,
                    saturdayStatus: weekend.satStatus,
                    sundayStatus: weekend.sunStatus,
                    saturdayNote: weekend.satNote || undefined,
                    sundayNote: weekend.sunNote || undefined,
                  });
                  const waHref = buildWhatsAppHref(waMessage, dir?.phone);
                  return (
                    <tr key={s.uid} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-mono text-xs font-bold text-[#0284C7] whitespace-nowrap">
                        {regNo || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#0B1B4A]">{s.name}</div>
                        <div className="text-xs text-slate-500">
                          {dir?.schoolName || dir?.username || s.email}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {classLabel}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-col gap-1 text-[11px]">
                          <span className={`inline-flex items-center justify-between gap-1.5 px-2 py-0.5 rounded border font-medium ${badgeTone(weekend.satStatus)}`}>
                            <span>Sat</span>
                            <span>{shortStatus(weekend.satStatus)}</span>
                          </span>
                          <span className={`inline-flex items-center justify-between gap-1.5 px-2 py-0.5 rounded border font-medium ${badgeTone(weekend.sunStatus)}`}>
                            <span>Sun</span>
                            <span>{shortStatus(weekend.sunStatus)}</span>
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                        {rate ? `${rate.pct}% (${rate.total})` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {STATUS_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                setDraftStatus((prev) => ({ ...prev, [s.uid]: opt.value }))
                              }
                              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                                currentStatus === opt.value
                                  ? opt.activeClass
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          value={draftNotes[s.uid] || ''}
                          onChange={(e) =>
                            setDraftNotes((prev) => ({ ...prev, [s.uid]: e.target.value }))
                          }
                          placeholder="Optional note"
                          maxLength={200}
                          className="w-full min-w-[130px] px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-[#F8FAFC]"
                        />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                          title={`Send Sat & Sun attendance on WhatsApp${dir?.phone ? ` to ${dir.phone}` : ''}`}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
