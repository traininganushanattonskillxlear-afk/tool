import {
  Award,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  MessageCircle,
  RefreshCw,
  Share2,
  UserPlus,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  buildCredentialsShareMessage,
  buildWhatsAppHref,
  getStudentLoginUrl,
} from '../../lib/adminUserProvisioning.ts';
import {
  buildWeekendAttendanceWhatsAppMessage,
  formatIsoDate,
  formatShortDate,
  getWeekendPairForDate,
  isAttendedStatus,
} from '../../lib/attendanceUtils.ts';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import { extractRegisterNumberFromUser } from '../../lib/curriculumService.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  ClassLevel,
  Lesson,
  StudentDirectoryEntry,
  StudentProgress,
  UserProfile,
} from '../../types/curriculum.ts';
import { ChangePasswordModal } from './ChangePasswordModal.tsx';
import { ShareCredentialsModal } from './ShareCredentialsModal.tsx';

interface ViewStudentRegisterPanelProps {
  isAdmin: boolean;
  classes: ClassLevel[];
  students: UserProfile[];
  directory: StudentDirectoryEntry[];
  attendanceRecords: AttendanceRecord[];
  allProgress?: StudentProgress[];
  lessons?: Lesson[];
  sessionPasswords: Record<string, string>;
  onUpdateSessionPasswords: (patch: Record<string, string>) => void;
  onRefresh: () => Promise<void>;
  onOpenAddRegister: () => void;
  onOpenStudentDetail: (student: UserProfile) => void;
  onOpenStudentCertificate?: (student: UserProfile) => void;
}

function escapeCsvCell(val: unknown): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

export function ViewStudentRegisterPanel({
  isAdmin,
  classes,
  students,
  directory,
  attendanceRecords,
  allProgress = [],
  lessons = [],
  sessionPasswords,
  onUpdateSessionPasswords,
  onRefresh,
  onOpenAddRegister,
  onOpenStudentDetail,
  onOpenStudentCertificate,
}: ViewStudentRegisterPanelProps) {
  const allClasses = useMemo(() => mergeClassesWithDefaults(classes), [classes]);
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [attendanceFilter, setAttendanceFilter] = useState<'all' | 'present' | 'absent' | 'unmarked'>('all');
  const [weekendDate, setWeekendDate] = useState(() => formatIsoDate(new Date()));
  const [showPasswords, setShowPasswords] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [shareTarget, setShareTarget] = useState<{
    user: UserProfile;
    dir?: StudentDirectoryEntry;
  } | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<{
    uid: string;
    name: string;
    email: string;
    registerNumber?: string;
    schoolName?: string;
    classNameLabel: string;
    phone?: string;
    username?: string;
  } | null>(null);

  const activeWeekend = useMemo(() => getWeekendPairForDate(weekendDate), [weekendDate]);

  const dirByUid = useMemo(() => {
    const map = new Map<string, StudentDirectoryEntry>();
    for (const d of directory) map.set(d.uid, d);
    return map;
  }, [directory]);

  const attendanceByStudent = useMemo(() => {
    const map = new Map<
      string,
      {
        present: number;
        absent: number;
        late: number;
        excused: number;
        total: number;
        attended: number;
        pct: number | null;
        satRecord: AttendanceRecord | null;
        sunRecord: AttendanceRecord | null;
      }
    >();

    for (const rec of attendanceRecords) {
      let bucket = map.get(rec.studentId);
      if (!bucket) {
        bucket = {
          present: 0,
          absent: 0,
          late: 0,
          excused: 0,
          total: 0,
          attended: 0,
          pct: null,
          satRecord: null,
          sunRecord: null,
        };
        map.set(rec.studentId, bucket);
      }
      bucket.total += 1;
      if (rec.status === 'present') bucket.present += 1;
      else if (rec.status === 'absent') bucket.absent += 1;
      else if (rec.status === 'late') bucket.late += 1;
      else if (rec.status === 'excused') bucket.excused += 1;
      if (isAttendedStatus(rec.status)) bucket.attended += 1;
      if (rec.date === activeWeekend.saturday) bucket.satRecord = rec;
      if (rec.date === activeWeekend.sunday) bucket.sunRecord = rec;
    }

    for (const bucket of map.values()) {
      bucket.pct = bucket.total > 0 ? Math.round((bucket.attended / bucket.total) * 100) : null;
    }

    return map;
  }, [attendanceRecords, activeWeekend.saturday, activeWeekend.sunday]);

  const getClassName = (classId?: string) =>
    allClasses.find((c) => c.id === classId)?.className || classId || 'Class 4';

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students
      .map((user) => {
        const dir = dirByUid.get(user.uid);
        const regNo = extractRegisterNumberFromUser(user, dir) || '';
        const stats = attendanceByStudent.get(user.uid) || {
          present: 0,
          absent: 0,
          late: 0,
          excused: 0,
          total: 0,
          attended: 0,
          pct: null,
          satRecord: null,
          sunRecord: null,
        };
        return { user, dir, regNo, stats };
      })
      .filter(({ user, dir, regNo, stats }) => {
        const effectiveClass = user.classId || dir?.classId || 'class_4';
        if (classFilter !== 'all' && effectiveClass !== classFilter) return false;
        if (attendanceFilter === 'present' && stats.attended === 0) return false;
        if (attendanceFilter === 'absent' && stats.absent === 0) return false;
        if (attendanceFilter === 'unmarked' && stats.total > 0) return false;
        if (!q) return true;
        return [
          regNo,
          user.name,
          user.email,
          dir?.schoolName || '',
          dir?.phone || '',
          dir?.username || '',
          getClassName(effectiveClass),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (a.regNo && b.regNo) return a.regNo.localeCompare(b.regNo, undefined, { numeric: true });
        if (a.regNo) return -1;
        if (b.regNo) return 1;
        return a.user.name.localeCompare(b.user.name);
      });
  }, [students, dirByUid, attendanceByStudent, searchQuery, classFilter, attendanceFilter, allClasses]);

  const totals = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    let totalClasses = 0;
    let attended = 0;
    for (const r of rows) {
      present += r.stats.present;
      absent += r.stats.absent;
      late += r.stats.late;
      excused += r.stats.excused;
      totalClasses += r.stats.total;
      attended += r.stats.attended;
    }
    return {
      students: rows.length,
      present,
      absent,
      late,
      excused,
      totalClasses,
      ratePct: totalClasses > 0 ? Math.round((attended / totalClasses) * 100) : null,
    };
  }, [rows]);

  const handleRefreshClick = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Reg. No.',
      'Student Name',
      'School Name',
      'Parent Phone',
      'Class',
      'Username',
      'Login Email',
      'Account Status',
      'Present',
      'Absent',
      'Late',
      'Excused',
      'Total Marked',
      'Attendance %',
      `Saturday (${activeWeekend.saturday})`,
      `Sunday (${activeWeekend.sunday})`,
    ];
    const csvRows = rows.map(({ user, dir, regNo, stats }) => [
      regNo || '',
      user.name,
      dir?.schoolName || '',
      dir?.phone || '',
      getClassName(user.classId || dir?.classId),
      dir?.username || regNo || user.email,
      user.email,
      user.status,
      stats.present,
      stats.absent,
      stats.late,
      stats.excused,
      stats.total,
      stats.pct !== null ? `${stats.pct}%` : '—',
      stats.satRecord?.status || 'not marked',
      stats.sunRecord?.status || 'not marked',
    ]);
    const csv = [headers, ...csvRows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `student_register_attendance_${classFilter}_${formatIsoDate(new Date())}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const badgeTone = (status?: AttendanceStatus | null) => {
    if (status === 'present') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'late') return 'bg-amber-50 text-amber-700 border-amber-200';
    if (status === 'absent') return 'bg-red-50 text-red-700 border-red-200';
    if (status === 'excused') return 'bg-sky-50 text-sky-700 border-sky-200';
    return 'bg-slate-50 text-slate-500 border-slate-200';
  };

  const shortStatus = (status?: AttendanceStatus | null) => {
    if (status === 'present') return 'Present';
    if (status === 'late') return 'Late';
    if (status === 'absent') return 'Absent';
    if (status === 'excused') return 'Excused';
    return '—';
  };

  return (
    <div className="space-y-5">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Registered Students</div>
          <div className="font-display text-2xl font-bold text-[#0B1B4A] tabular-nums mt-0.5">
            {totals.students}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Present</div>
          <div className="font-display text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
            {totals.present}
            {totals.late > 0 && (
              <span className="text-xs font-medium text-amber-600 ml-1.5">
                (+{totals.late} late)
              </span>
            )}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Absent</div>
          <div className="font-display text-2xl font-bold text-red-600 tabular-nums mt-0.5">
            {totals.absent}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Overall Attendance Rate</div>
          <div className="font-display text-2xl font-bold text-[#0284C7] tabular-nums mt-0.5">
            {totals.ratePct !== null ? `${totals.ratePct}%` : '—'}
          </div>
        </div>
      </div>

      {/* Main Directory & Attendance Table Card */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
              View Student Register ({rows.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete student details with Present / Absent counts and active weekend ({activeWeekend.label}) status.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRefreshClick()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showPasswords ? 'Hide Passwords' : 'Show Passwords'}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 bg-white text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={onOpenAddRegister}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Student
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="px-6 py-3.5 bg-[#F8FAFC] border-b border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Reg. No., name, school, phone, username, or email..."
              className="flex-1 min-w-[220px] px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            />
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="all">All Classes (4–9)</option>
              {allClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.className}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                Weekend of:
              </label>
              <input
                type="date"
                value={weekendDate}
                onChange={(e) => setWeekendDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setClassFilter('all')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer transition-colors ${
                  classFilter === 'all'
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
                  onClick={() => setClassFilter(c.id)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer transition-colors ${
                    classFilter === c.id
                      ? 'bg-[#00A8E8] text-[#06102E] border-[#00A8E8]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {c.className}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all', label: 'All Attendance' },
                  { key: 'present', label: 'Has Present' },
                  { key: 'absent', label: 'Has Absent' },
                  { key: 'unmarked', label: 'Not Marked' },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setAttendanceFilter(f.key)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer transition-colors ${
                    attendanceFilter === f.key
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Full Information + Attendance Count Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Reg. No.</th>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">School &amp; Class</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Phone</th>
                <th className="px-4 py-3 font-medium">Username / Password</th>
                <th className="px-3 py-3 font-medium text-center whitespace-nowrap">Present</th>
                <th className="px-3 py-3 font-medium text-center whitespace-nowrap">Absent</th>
                <th className="px-3 py-3 font-medium text-center whitespace-nowrap">Late / Total</th>
                <th className="px-3 py-3 font-medium text-center whitespace-nowrap">Rate</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">
                  Sat ({formatShortDate(activeWeekend.saturday)}) / Sun ({formatShortDate(activeWeekend.sunday)})
                </th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-6 py-10 text-center text-sm text-slate-500">
                    No matching students found. Add students in <strong>Student Register</strong> or adjust your filters.
                  </td>
                </tr>
              ) : (
                rows.map(({ user, dir, regNo, stats }) => {
                  const classLabel = getClassName(user.classId || dir?.classId);
                  const savedPass = sessionPasswords[user.uid];
                  const studentProg = allProgress.filter((p) => p.studentId === user.uid);
                  const classPublishedCount = lessons.filter(
                    (l) =>
                      l.status === 'published' &&
                      l.classId === (user.classId || dir?.classId || 'class_4')
                  ).length;
                  const daysDone = studentProg.filter(
                    (p) =>
                      p.status === 'completed' ||
                      Boolean(
                        p.assignmentSubmitted &&
                          (p.pptViewed || p.theoryCompleted || typeof p.score === 'number')
                      )
                  ).length;
                  const tasksDone = studentProg.filter((p) => p.assignmentSubmitted).length;
                  const quizScores = studentProg
                    .map((p) => p.score)
                    .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
                  const quizAvg =
                    quizScores.length > 0
                      ? `${Math.round(quizScores.reduce((a, b) => a + b, 0) / quizScores.length)}%`
                      : null;
                  const attendanceWaMsg = buildWeekendAttendanceWhatsAppMessage({
                    studentName: user.name,
                    registerNumber: regNo || undefined,
                    schoolName: dir?.schoolName || undefined,
                    className: classLabel,
                    saturdayDate: activeWeekend.saturday,
                    sundayDate: activeWeekend.sunday,
                    saturdayStatus: stats.satRecord?.status || null,
                    sundayStatus: stats.sunRecord?.status || null,
                    saturdayNote: stats.satRecord?.note || undefined,
                    sundayNote: stats.sunRecord?.note || undefined,
                  });
                  const loginWaMsg = savedPass
                    ? buildCredentialsShareMessage({
                        name: user.name,
                        email: user.email,
                        username: dir?.username || regNo || user.email,
                        registerNumber: regNo,
                        schoolName: dir?.schoolName,
                        password: savedPass,
                        className: classLabel,
                        role: 'student',
                        loginUrl: getStudentLoginUrl(),
                      })
                    : '';

                  return (
                    <tr key={user.uid} className="hover:bg-slate-50 align-top">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#0284C7] whitespace-nowrap">
                        {regNo || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenStudentDetail(user)}
                          className="font-semibold text-[#0B1B4A] hover:text-[#0284C7] text-left cursor-pointer"
                        >
                          {user.name}
                        </button>
                        <div className="text-[11px] text-slate-500 break-all">{user.email}</div>
                        <div className="text-[11px] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span
                            className={`font-medium capitalize ${
                              user.status === 'active' ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {user.status}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600 tabular-nums">
                            {daysDone}/{classPublishedCount} days · {tasksDone} tasks
                            {quizAvg ? ` · ${quizAvg} quiz` : ''}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs font-medium text-[#0B1B4A]">
                          {dir?.schoolName || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{classLabel}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {dir?.phone || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs text-[#0B1B4A]">
                          {dir?.username || regNo || user.email}
                        </div>
                        <div className="font-mono text-[11px] mt-0.5">
                          {savedPass ? (
                            <span className="font-semibold text-emerald-700">
                              {showPasswords ? savedPass : '••••••••'}
                            </span>
                          ) : (
                            <span className="font-sans text-slate-400">Not saved</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <span className="inline-flex min-w-[2.25rem] items-center justify-center px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 font-mono text-xs font-bold tabular-nums">
                          {stats.present}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <span className="inline-flex min-w-[2.25rem] items-center justify-center px-2 py-1 rounded-md border border-red-200 bg-red-50 text-red-700 font-mono text-xs font-bold tabular-nums">
                          {stats.absent}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {stats.late} / {stats.total}
                        {stats.excused > 0 && (
                          <div className="text-[10px] text-sky-700 mt-0.5">
                            {stats.excused} excused
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center font-mono text-xs font-bold text-[#0B1B4A] tabular-nums whitespace-nowrap">
                        {stats.pct !== null ? `${stats.pct}%` : '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-col gap-1 text-[11px]">
                          <span
                            className={`inline-flex items-center justify-between gap-2 px-2 py-0.5 rounded border font-medium ${badgeTone(stats.satRecord?.status)}`}
                          >
                            <span>Sat</span>
                            <span>{shortStatus(stats.satRecord?.status)}</span>
                          </span>
                          <span
                            className={`inline-flex items-center justify-between gap-2 px-2 py-0.5 rounded border font-medium ${badgeTone(stats.sunRecord?.status)}`}
                          >
                            <span>Sun</span>
                            <span>{shortStatus(stats.sunRecord?.status)}</span>
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenStudentDetail(user)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 bg-white text-[#0B1B4A] rounded-md hover:bg-slate-50 cursor-pointer"
                            title="View full attendance & progress history"
                          >
                            <Eye className="w-3 h-3" />
                            View
                          </button>
                          {onOpenStudentCertificate && (
                            <button
                              type="button"
                              onClick={() => onOpenStudentCertificate(user)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-amber-300 bg-amber-50 text-amber-900 rounded-md hover:bg-amber-100 cursor-pointer"
                              title={`Open ${user.name}'s certificate`}
                            >
                              <Award className="w-3 h-3" />
                              Cert
                            </button>
                          )}
                          <a
                            href={buildWhatsAppHref(attendanceWaMsg, dir?.phone)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded-md hover:bg-emerald-700"
                            title="Send Saturday & Sunday attendance on WhatsApp"
                          >
                            <MessageCircle className="w-3 h-3" />
                            Attendance
                          </a>
                          {savedPass && (
                            <a
                              href={buildWhatsAppHref(loginWaMsg, dir?.phone)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#00A8E8] text-white rounded-md hover:bg-[#0284C7]"
                              title="Send student login & password on WhatsApp"
                            >
                              <MessageCircle className="w-3 h-3" />
                              Login
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setShareTarget({ user, dir })}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-sky-200 text-[#0284C7] bg-sky-50 rounded-md hover:bg-sky-100 cursor-pointer"
                          >
                            <Share2 className="w-3 h-3" />
                            Share
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                setPasswordTarget({
                                  uid: user.uid,
                                  name: user.name,
                                  email: user.email,
                                  registerNumber: regNo,
                                  schoolName: dir?.schoolName,
                                  classNameLabel: classLabel,
                                  phone: dir?.phone,
                                  username: dir?.username || regNo,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 text-[#0B1B4A] bg-white rounded-md hover:bg-slate-50 cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3 text-[#F15A29]" />
                              Password
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {shareTarget && (
        <ShareCredentialsModal
          user={shareTarget.user}
          classNameLabel={getClassName(shareTarget.user.classId || shareTarget.dir?.classId)}
          registerNumber={
            shareTarget.dir?.registerNumber ||
            extractRegisterNumberFromUser(shareTarget.user, shareTarget.dir)
          }
          schoolName={shareTarget.dir?.schoolName}
          username={
            shareTarget.dir?.username ||
            shareTarget.dir?.registerNumber ||
            extractRegisterNumberFromUser(shareTarget.user, shareTarget.dir)
          }
          phone={shareTarget.dir?.phone}
          sessionPassword={sessionPasswords[shareTarget.user.uid]}
          isAdmin={isAdmin}
          onSavePassword={(pwd) => onUpdateSessionPasswords({ [shareTarget.user.uid]: pwd })}
          onOpenPasswordReset={
            isAdmin
              ? () => {
                  const target = shareTarget;
                  setShareTarget(null);
                  setPasswordTarget({
                    uid: target.user.uid,
                    name: target.user.name,
                    email: target.user.email,
                    registerNumber:
                      target.dir?.registerNumber ||
                      extractRegisterNumberFromUser(target.user, target.dir),
                    schoolName: target.dir?.schoolName,
                    classNameLabel: getClassName(target.user.classId || target.dir?.classId),
                    phone: target.dir?.phone,
                    username:
                      target.dir?.username ||
                      target.dir?.registerNumber ||
                      extractRegisterNumberFromUser(target.user, target.dir),
                  });
                }
              : undefined
          }
          onClose={() => setShareTarget(null)}
        />
      )}

      {passwordTarget && (
        <ChangePasswordModal
          uid={passwordTarget.uid}
          studentName={passwordTarget.name}
          email={passwordTarget.email}
          registerNumber={passwordTarget.registerNumber}
          schoolName={passwordTarget.schoolName}
          classNameLabel={passwordTarget.classNameLabel}
          phone={passwordTarget.phone}
          username={passwordTarget.username}
          knownCurrentPassword={sessionPasswords[passwordTarget.uid]}
          onPasswordChanged={(newPassword) =>
            onUpdateSessionPasswords({ [passwordTarget.uid]: newPassword })
          }
          onClose={() => setPasswordTarget(null)}
        />
      )}
    </div>
  );
}
