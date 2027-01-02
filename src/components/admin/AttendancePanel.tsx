import {
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Download,
  Eye,
  Loader2,
  MessageCircle,
  Search,
  Share2,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buildWhatsAppHref } from '../../lib/adminUserProvisioning.ts';
import {
  addDays,
  buildWeekendAttendanceWhatsAppMessage,
  buildWeekendGroupAttendanceWhatsAppMessage,
  formatIsoDate,
  formatReadableDate,
  formatShortDate,
  getDayOfWeekLabel,
  getWeekendPairForDate,
  isAttendedStatus,
  parseIsoDate,
  type WeekendPair,
} from '../../lib/attendanceUtils.ts';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import { OFFICIAL_BATCH_GROUP_NAME } from '../../lib/coveredTopicsShare.ts';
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
  const [activeTab, setActiveTab] = useState<'mark' | 'view'>('mark');
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [viewWeekendKey, setViewWeekendKey] = useState(() => getWeekendPairForDate(todayIso()).key);
  const [viewSearch, setViewSearch] = useState('');
  const [viewStatusFilter, setViewStatusFilter] = useState<
    'all' | 'both' | 'sat_only' | 'sun_only' | 'absent_both' | 'unmarked'
  >('all');
  const [showGroupPreview, setShowGroupPreview] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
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
      if (res.synced) {
        setNotice(
          `Saved & synced attendance for ${res.savedCount} student${res.savedCount === 1 ? '' : 's'} on ${selectedDate}. It will reflect automatically in Student View and Student Portal.`
        );
      } else {
        setErrorMsg(
          `Saved locally for ${res.savedCount} student${res.savedCount === 1 ? '' : 's'} on ${selectedDate}, but failed to sync to the cloud${res.error ? ` (${res.error})` : ''}. Students on other devices will not see this until it syncs.`
        );
      }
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

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopiedId(id);
        setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
      } catch {
        // Ignore clipboard errors in restricted environments
      }
      textarea.remove();
    }
  };

  // All weekends present in attendanceRecords + active & current weekends (newest first)
  const availableWeekends = useMemo<WeekendPair[]>(() => {
    const map = new Map<string, WeekendPair>();
    const addPair = (iso: string) => {
      const pair = getWeekendPairForDate(iso);
      if (!map.has(pair.key)) map.set(pair.key, pair);
    };
    addPair(todayIso());
    addPair(selectedDate);
    addPair(viewWeekendKey);
    for (const r of attendanceRecords) {
      if (r.date) addPair(r.date);
    }
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [attendanceRecords, selectedDate, viewWeekendKey]);

  const viewWeekend = useMemo<WeekendPair>(
    () => getWeekendPairForDate(viewWeekendKey),
    [viewWeekendKey]
  );

  const shiftViewWeekend = (weekDelta: number) => {
    const base = parseIsoDate(viewWeekend.saturday);
    if (!base) return;
    const nextSat = addDays(base, weekDelta * 7);
    setViewWeekendKey(getWeekendPairForDate(formatIsoDate(nextSat)).key);
  };

  // Pre-build quick lookup map for saved records on the selected View weekend
  const viewSavedByStudent = useMemo(() => {
    const map = new Map<string, { sat?: AttendanceRecord; sun?: AttendanceRecord }>();
    for (const r of attendanceRecords) {
      if (r.date !== viewWeekend.saturday && r.date !== viewWeekend.sunday) continue;
      let entry = map.get(r.studentId);
      if (!entry) {
        entry = {};
        map.set(r.studentId, entry);
      }
      if (r.date === viewWeekend.saturday) entry.sat = r;
      if (r.date === viewWeekend.sunday) entry.sun = r;
    }
    return map;
  }, [attendanceRecords, viewWeekend.saturday, viewWeekend.sunday]);

  const viewRows = useMemo(() => {
    return visibleStudents.map((s) => {
      const dir = dirByUid.get(s.uid);
      const regNo = extractRegisterNumberFromUser(s, dir) || '';
      const classLabel = allClasses.find((c) => c.id === s.classId)?.className || 'Class 4';
      const saved = viewSavedByStudent.get(s.uid);
      const satStatus: AttendanceStatus | null = saved?.sat?.status || null;
      const sunStatus: AttendanceStatus | null = saved?.sun?.status || null;
      const satNote = (saved?.sat?.note || '').trim();
      const sunNote = (saved?.sun?.note || '').trim();
      const satAtt = isAttendedStatus(satStatus);
      const sunAtt = isAttendedStatus(sunStatus);
      const daysAttended = (satAtt ? 1 : 0) + (sunAtt ? 1 : 0);
      const waMessage = buildWeekendAttendanceWhatsAppMessage({
        studentName: s.name,
        registerNumber: regNo || undefined,
        schoolName: dir?.schoolName || undefined,
        className: classLabel,
        saturdayDate: viewWeekend.saturday,
        sundayDate: viewWeekend.sunday,
        saturdayStatus: satStatus,
        sundayStatus: sunStatus,
        saturdayNote: satNote || undefined,
        sundayNote: sunNote || undefined,
      });
      return {
        student: s,
        dir,
        regNo,
        classLabel,
        satStatus,
        sunStatus,
        satNote,
        sunNote,
        satAtt,
        sunAtt,
        daysAttended,
        waMessage,
        waHref: buildWhatsAppHref(waMessage, dir?.phone),
      };
    });
  }, [visibleStudents, dirByUid, allClasses, viewSavedByStudent, viewWeekend.saturday, viewWeekend.sunday]);

  const viewSummary = useMemo(() => {
    const total = viewRows.length;
    let satPresent = 0;
    let satLate = 0;
    let satAbsent = 0;
    let satExcused = 0;
    let satUnmarked = 0;

    let sunPresent = 0;
    let sunLate = 0;
    let sunAbsent = 0;
    let sunExcused = 0;
    let sunUnmarked = 0;

    let bothAttended = 0;
    let totalAttendedSlots = 0;
    let totalMarkedSlots = 0;

    for (const row of viewRows) {
      if (row.satStatus === 'present') satPresent++;
      else if (row.satStatus === 'late') satLate++;
      else if (row.satStatus === 'absent') satAbsent++;
      else if (row.satStatus === 'excused') satExcused++;
      else satUnmarked++;

      if (row.sunStatus === 'present') sunPresent++;
      else if (row.sunStatus === 'late') sunLate++;
      else if (row.sunStatus === 'absent') sunAbsent++;
      else if (row.sunStatus === 'excused') sunExcused++;
      else sunUnmarked++;

      if (row.satStatus) totalMarkedSlots++;
      if (row.sunStatus) totalMarkedSlots++;
      if (row.satAtt) totalAttendedSlots++;
      if (row.sunAtt) totalAttendedSlots++;
      if (row.satAtt && row.sunAtt) bothAttended++;
    }

    const weekendRate =
      totalMarkedSlots > 0 ? Math.round((totalAttendedSlots / totalMarkedSlots) * 100) : null;

    return {
      total,
      satPresent,
      satLate,
      satAbsent,
      satExcused,
      satUnmarked,
      sunPresent,
      sunLate,
      sunAbsent,
      sunExcused,
      sunUnmarked,
      bothAttended,
      weekendRate,
      totalMarkedSlots,
    };
  }, [viewRows]);

  const filteredViewRows = useMemo(() => {
    const q = viewSearch.trim().toLowerCase();
    return viewRows.filter((row) => {
      if (viewStatusFilter === 'both' && !(row.satAtt && row.sunAtt)) return false;
      if (viewStatusFilter === 'sat_only' && !(row.satAtt && !row.sunAtt)) return false;
      if (viewStatusFilter === 'sun_only' && !(!row.satAtt && row.sunAtt)) return false;
      if (
        viewStatusFilter === 'absent_both' &&
        !(row.satStatus === 'absent' && row.sunStatus === 'absent')
      ) {
        return false;
      }
      if (viewStatusFilter === 'unmarked' && !(!row.satStatus || !row.sunStatus)) return false;
      if (!q) return true;
      return (
        row.student.name.toLowerCase().includes(q) ||
        row.regNo.toLowerCase().includes(q) ||
        (row.dir?.schoolName || '').toLowerCase().includes(q) ||
        (row.dir?.username || '').toLowerCase().includes(q) ||
        row.classLabel.toLowerCase().includes(q)
      );
    });
  }, [viewRows, viewSearch, viewStatusFilter]);

  const selectedClassLabel =
    selectedClassId === 'all'
      ? 'All Classes (4–9)'
      : allClasses.find((c) => c.id === selectedClassId)?.className || selectedClassId;

  const groupOverviewMessage = useMemo(
    () =>
      buildWeekendGroupAttendanceWhatsAppMessage({
        groupName: OFFICIAL_BATCH_GROUP_NAME,
        classLabel: selectedClassLabel,
        saturdayDate: viewWeekend.saturday,
        sundayDate: viewWeekend.sunday,
        students: viewRows.map((r) => ({
          studentName: r.student.name,
          registerNumber: r.regNo || undefined,
          className: selectedClassId === 'all' ? r.classLabel : undefined,
          saturdayStatus: r.satStatus,
          sundayStatus: r.sunStatus,
        })),
      }),
    [selectedClassLabel, selectedClassId, viewWeekend.saturday, viewWeekend.sunday, viewRows]
  );

  const groupOverviewWhatsAppHref = buildWhatsAppHref(groupOverviewMessage);

  const handleExportBothDaysCsv = () => {
    const headers = [
      'Weekend',
      'Reg. No.',
      'Student Name',
      'School Name',
      'Class',
      `Saturday (${viewWeekend.saturday})`,
      'Saturday Note',
      `Sunday (${viewWeekend.sunday})`,
      'Sunday Note',
      'Days Attended (of 2)',
      'Parent Phone',
    ];
    const rows = filteredViewRows.map((r) => [
      viewWeekend.label,
      r.regNo,
      r.student.name,
      r.dir?.schoolName || '',
      r.classLabel,
      shortStatus(r.satStatus),
      r.satNote,
      shortStatus(r.sunStatus),
      r.sunNote,
      `${r.daysAttended}/2`,
      r.dir?.phone || '',
    ]);
    const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `weekend_attendance_${selectedClassId}_${viewWeekend.saturday}_${viewWeekend.sunday}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const jumpToMarkDate = (isoDate: string) => {
    setSelectedDate(isoDate);
    setActiveTab('mark');
  };

  return (
    <div className="space-y-5">
      {/* Mode Tabs: Mark Attendance vs View Attendance (Both Days) */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Attendance views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mark'}
            onClick={() => setActiveTab('mark')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
              activeTab === 'mark'
                ? 'bg-[#0B1B4A] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <CalendarCheck2 className="w-3.5 h-3.5" />
            Mark Attendance
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'view'}
            onClick={() => {
              setViewWeekendKey(activeWeekend.key);
              setActiveTab('view');
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
              activeTab === 'view'
                ? 'bg-[#0B1B4A] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            View Attendance
            <span
              className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                activeTab === 'view' ? 'bg-white/20 text-white' : 'bg-sky-50 text-sky-700'
              }`}
            >
              Sat &amp; Sun
            </span>
          </button>
        </div>

        <div className="text-[11px] text-slate-500 px-2">
          {attendanceSynced ? 'Synced with Student Register' : 'Local preview · syncing'}
        </div>
      </div>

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

      {activeTab === 'view' ? (
        <div className="space-y-5">
          {/* Weekend & Filter Controls */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    Weekend (Saturday &amp; Sunday)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => shiftViewWeekend(-1)}
                      className="p-1.5 border border-slate-200 rounded-lg bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                      title="Previous weekend"
                      aria-label="Previous weekend"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <select
                      value={viewWeekend.key}
                      onChange={(e) => setViewWeekendKey(e.target.value)}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-[#F8FAFC] text-[#0B1B4A]"
                    >
                      {availableWeekends.map((w) => (
                        <option key={w.key} value={w.key}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => shiftViewWeekend(1)}
                      className="p-1.5 border border-slate-200 rounded-lg bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                      title="Next weekend"
                      aria-label="Next weekend"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-500 mb-1">Status Filter</label>
                  <select
                    value={viewStatusFilter}
                    onChange={(e) =>
                      setViewStatusFilter(e.target.value as typeof viewStatusFilter)
                    }
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-[#F8FAFC]"
                  >
                    <option value="all">All Students</option>
                    <option value="both">Both Days Attended (2/2)</option>
                    <option value="sat_only">Attended Sat Only (1/2)</option>
                    <option value="sun_only">Attended Sun Only (1/2)</option>
                    <option value="absent_both">Absent Both Days</option>
                    <option value="unmarked">Has Unmarked Day</option>
                  </select>
                </div>

                <div className="min-w-[200px]">
                  <label className="block text-xs text-slate-500 mb-1">Search Student</label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={viewSearch}
                      onChange={(e) => setViewSearch(e.target.value)}
                      placeholder="Name, Reg. No., school..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-[#F8FAFC]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => jumpToMarkDate(viewWeekend.saturday)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Edit Sat ({formatShortDate(viewWeekend.saturday)})
                </button>
                <button
                  type="button"
                  onClick={() => jumpToMarkDate(viewWeekend.sunday)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Edit Sun ({formatShortDate(viewWeekend.sunday)})
                </button>
                <button
                  type="button"
                  onClick={handleExportBothDaysCsv}
                  disabled={filteredViewRows.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-[#0B1B4A] bg-white rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export 2-Day CSV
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

          {/* Both-Days KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Total Students</div>
              <div className="font-display text-2xl font-bold text-[#0B1B4A] tabular-nums mt-0.5">
                {viewSummary.total}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">{selectedClassLabel}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">
                Saturday ({formatShortDate(viewWeekend.saturday)})
              </div>
              <div className="font-display text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
                {viewSummary.satPresent + viewSummary.satLate}
                <span className="text-sm font-normal text-slate-400">/{viewSummary.total}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {viewSummary.satAbsent} abs · {viewSummary.satUnmarked} pending
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">
                Sunday ({formatShortDate(viewWeekend.sunday)})
              </div>
              <div className="font-display text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
                {viewSummary.sunPresent + viewSummary.sunLate}
                <span className="text-sm font-normal text-slate-400">/{viewSummary.total}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {viewSummary.sunAbsent} abs · {viewSummary.sunUnmarked} pending
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Both Days Attended</div>
              <div className="font-display text-2xl font-bold text-[#0284C7] tabular-nums mt-0.5">
                {viewSummary.bothAttended}
                <span className="text-sm font-normal text-slate-400">/{viewSummary.total}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">2/2 weekend days</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Weekend Rate</div>
              <div className="font-display text-2xl font-bold text-[#0B1B4A] tabular-nums mt-0.5">
                {viewSummary.weekendRate !== null ? `${viewSummary.weekendRate}%` : '—'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {viewSummary.totalMarkedSlots} marked slots
              </div>
            </div>
          </div>

          {/* WhatsApp Group Overview Share Card */}
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0B1B4A]">
                    Share Weekend Attendance Overview to Group
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Sends both <strong>Saturday ({formatReadableDate(viewWeekend.saturday)})</strong> and{' '}
                    <strong>Sunday ({formatReadableDate(viewWeekend.sunday)})</strong> summary + student-wise list. Opens WhatsApp so you can choose{' '}
                    <strong className="text-emerald-800">{OFFICIAL_BATCH_GROUP_NAME}</strong>.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowGroupPreview((prev) => !prev)}
                  className="px-3 py-1.5 text-xs font-medium border border-emerald-300 bg-white text-emerald-900 rounded-lg hover:bg-emerald-50 cursor-pointer"
                >
                  {showGroupPreview ? 'Hide Preview' : 'Preview Message'}
                </button>
                <button
                  type="button"
                  onClick={() => void copyText(groupOverviewMessage, 'group_overview')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-emerald-300 bg-white text-emerald-800 rounded-lg hover:bg-emerald-100 cursor-pointer"
                >
                  {copiedId === 'group_overview' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="w-3.5 h-3.5" />
                      Copy Overview
                    </>
                  )}
                </button>
                <a
                  href={groupOverviewWhatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share Overview to Group
                </a>
              </div>
            </div>

            {showGroupPreview && (
              <pre className="bg-white border border-emerald-200 rounded-lg p-3 text-xs text-slate-700 whitespace-pre-wrap font-sans max-h-64 overflow-y-auto">
                {groupOverviewMessage}
              </pre>
            )}
          </div>

          {/* Both-Days Comparison Table + Individual Parent Share */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                  Both Days Attendance — {viewWeekend.label}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Showing {filteredViewRows.length} of {viewRows.length} student
                  {viewRows.length === 1 ? '' : 's'} · Use <strong>Share to Parent</strong> to send both Saturday &amp; Sunday attendance directly to each parent on WhatsApp.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                Sat {formatShortDate(viewWeekend.saturday)} &amp; Sun {formatShortDate(viewWeekend.sunday)}
              </span>
            </div>

            {filteredViewRows.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                {viewRows.length === 0
                  ? 'No students registered in this class yet.'
                  : 'No students match the selected search or status filter.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3 font-medium">Reg. No.</th>
                      <th className="px-4 py-3 font-medium">Student &amp; School</th>
                      <th className="px-4 py-3 font-medium">Class</th>
                      <th className="px-4 py-3 font-medium">
                        Saturday ({formatShortDate(viewWeekend.saturday)})
                      </th>
                      <th className="px-4 py-3 font-medium">
                        Sunday ({formatShortDate(viewWeekend.sunday)})
                      </th>
                      <th className="px-4 py-3 font-medium">2-Day Status</th>
                      <th className="px-4 py-3 font-medium text-right">Share to Parent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredViewRows.map((row) => {
                      const copyKey = `parent_${row.student.uid}`;
                      const daySummaryClass =
                        row.daysAttended === 2
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : row.daysAttended === 1
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : !row.satStatus && !row.sunStatus
                              ? 'bg-slate-50 text-slate-500 border-slate-200'
                              : 'bg-red-50 text-red-700 border-red-200';
                      const daySummaryLabel =
                        row.daysAttended === 2
                          ? '2/2 Both Days'
                          : row.satAtt
                            ? '1/2 Sat Only'
                            : row.sunAtt
                              ? '1/2 Sun Only'
                              : !row.satStatus && !row.sunStatus
                                ? 'Not Marked'
                                : '0/2 Absent';

                      return (
                        <tr key={row.student.uid} className="hover:bg-slate-50">
                          <td className="px-5 py-3 font-mono text-xs font-bold text-[#0284C7] whitespace-nowrap">
                            {row.regNo || '—'}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#0B1B4A]">{row.student.name}</div>
                            <div className="text-xs text-slate-500">
                              {row.dir?.schoolName || row.dir?.username || row.student.email}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {row.dir?.phone ? `Parent: ${row.dir.phone}` : 'No parent phone saved'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {row.classLabel}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold rounded-md border ${badgeTone(row.satStatus)}`}
                            >
                              {row.satStatus ? shortStatus(row.satStatus) : 'Not Marked'}
                            </span>
                            {row.satNote && (
                              <div className="text-[11px] text-slate-500 mt-1 max-w-[160px]">
                                {row.satNote}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold rounded-md border ${badgeTone(row.sunStatus)}`}
                            >
                              {row.sunStatus ? shortStatus(row.sunStatus) : 'Not Marked'}
                            </span>
                            {row.sunNote && (
                              <div className="text-[11px] text-slate-500 mt-1 max-w-[160px]">
                                {row.sunNote}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold rounded-md border ${daySummaryClass}`}
                            >
                              {daySummaryLabel}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void copyText(row.waMessage, copyKey)}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                                title="Copy parent message"
                                aria-label={`Copy attendance message for ${row.student.name}`}
                              >
                                {copiedId === copyKey ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <ClipboardCopy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <a
                                href={row.waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                                title={`Share Sat & Sun attendance to parent on WhatsApp${row.dir?.phone ? ` (${row.dir.phone})` : ''}`}
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                Share to Parent
                              </a>
                            </div>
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
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}
