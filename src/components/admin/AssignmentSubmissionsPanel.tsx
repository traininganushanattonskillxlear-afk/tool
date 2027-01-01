import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Loader2,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  lookupCheckForQuestion,
  parseAutoCheckResult,
} from '../../lib/assignmentAutoCheck.ts';
import {
  getAssignmentBandForClass,
  getAssignmentBandLabel,
  getAssignmentBandShortLabel,
  resolveAssignmentForBand,
} from '../../lib/assignmentLevels.ts';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import { fetchAssignment } from '../../lib/curriculumService.ts';
import type {
  Assignment,
  AssignmentBand,
  ClassLevel,
  Lesson,
  StudentDirectoryEntry,
  StudentProgress,
  UserProfile,
} from '../../types/curriculum.ts';

interface AssignmentSubmissionsPanelProps {
  classes: ClassLevel[];
  lessons: Lesson[];
  users: UserProfile[];
  studentDirectory: StudentDirectoryEntry[];
  allProgress: StudentProgress[];
  onRefresh: () => Promise<void>;
}

function formatSubmissionDate(value: unknown): string {
  if (!value) return 'Submitted';
  try {
    if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().toLocaleString([], {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (typeof value === 'object' && value !== null && 'seconds' in value) {
      return new Date(Number((value as { seconds: number }).seconds) * 1000).toLocaleString([], {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (typeof value === 'string' || typeof value === 'number') {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleString([], {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    }
  } catch {
    // ignore invalid date values
  }
  return 'Submitted';
}

function getTimestampMs(value: unknown): number {
  if (!value) return 0;
  try {
    if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().getTime();
    }
    if (typeof value === 'object' && value !== null && 'seconds' in value) {
      return Number((value as { seconds: number }).seconds) * 1000;
    }
    if (typeof value === 'string' || typeof value === 'number') {
      const t = new Date(value).getTime();
      return Number.isNaN(t) ? 0 : t;
    }
  } catch {
    return 0;
  }
  return 0;
}

export function AssignmentSubmissionsPanel({
  classes,
  lessons,
  users,
  studentDirectory,
  allProgress,
  onRefresh,
}: AssignmentSubmissionsPanelProps) {
  const [search, setSearch] = useState('');
  const [bandFilter, setBandFilter] = useState<'all' | AssignmentBand>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [assignmentCache, setAssignmentCache] = useState<Record<string, Assignment | null>>({});
  const [loadingLessonId, setLoadingLessonId] = useState<string | null>(null);

  const allClasses = useMemo(() => mergeClassesWithDefaults(classes), [classes]);

  const userByUid = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of users) map.set(u.uid, u);
    return map;
  }, [users]);

  const dirByUid = useMemo(() => {
    const map = new Map<string, StudentDirectoryEntry>();
    for (const d of studentDirectory) map.set(d.uid, d);
    return map;
  }, [studentDirectory]);

  const lessonById = useMemo(() => {
    const map = new Map<string, Lesson>();
    for (const l of lessons) map.set(l.id, l);
    return map;
  }, [lessons]);

  const classById = useMemo(() => {
    const map = new Map<string, ClassLevel>();
    for (const c of allClasses) map.set(c.id, c);
    return map;
  }, [allClasses]);

  const submissions = useMemo(() => {
    return allProgress
      .filter((p) => {
        const hasResponses = Object.entries(p.assignmentResponses || {}).some(
          ([k, v]) => !k.startsWith('_') && String(v || '').trim().length > 0
        );
        return Boolean(p.assignmentSubmitted || hasResponses);
      })
      .map((p) => {
        const user = userByUid.get(p.studentId);
        const dir = dirByUid.get(p.studentId);
        const lesson = lessonById.get(p.lessonId);
        const studentClassId = dir?.classId || user?.classId || p.classId;
        const studentClassLabel = classById.get(studentClassId)?.className || 'Class 4';
        const explicitBand = p.assignmentResponses?._std;
        const band: AssignmentBand =
          explicitBand === 'senior' || explicitBand === 'junior'
            ? explicitBand
            : getAssignmentBandForClass(studentClassLabel);
        const responseEntries = Object.entries(p.assignmentResponses || {}).filter(
          ([k, v]) => !k.startsWith('_') && !/^(junior|senior)_/.test(k) && String(v || '').trim().length > 0
        );
        const fallbackEntries =
          responseEntries.length > 0
            ? responseEntries
            : Object.entries(p.assignmentResponses || {}).filter(
                ([k, v]) => !k.startsWith('_') && String(v || '').trim().length > 0
              );

        return {
          progress: p,
          studentName: user?.name || dir?.name || 'Student',
          studentEmail: user?.email || dir?.email || '',
          registerNumber: dir?.registerNumber || '',
          schoolName: dir?.schoolName || '',
          classId: studentClassId,
          classLabel: studentClassLabel,
          band,
          bandLabel: getAssignmentBandLabel(band),
          bandShort: getAssignmentBandShortLabel(band),
          lessonTitle: lesson?.title || `Lesson ${p.dayNumber || ''}`.trim() || p.lessonId,
          dayNumber: lesson?.dayNumber ?? p.dayNumber ?? 0,
          responses: fallbackEntries,
          autoCheck: parseAutoCheckResult(p.assignmentResponses),
          updatedMs: getTimestampMs(p.updatedAt || p.completedAt),
          updatedLabel: formatSubmissionDate(p.updatedAt || p.completedAt),
        };
      })
      .sort((a, b) => b.updatedMs - a.updatedMs || a.dayNumber - b.dayNumber);
  }, [allProgress, userByUid, dirByUid, lessonById, classById]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (bandFilter !== 'all' && s.band !== bandFilter) return false;
      if (classFilter !== 'all' && s.classId !== classFilter) return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.registerNumber.toLowerCase().includes(q) ||
        s.classLabel.toLowerCase().includes(q) ||
        s.lessonTitle.toLowerCase().includes(q) ||
        s.schoolName.toLowerCase().includes(q)
      );
    });
  }, [submissions, search, bandFilter, classFilter]);

  const juniorCount = submissions.filter((s) => s.band === 'junior').length;
  const seniorCount = submissions.filter((s) => s.band === 'senior').length;
  const uniqueStudentsCount = new Set(submissions.map((s) => s.progress.studentId)).size;

  const handleToggleExpand = async (progressId: string, lessonId: string) => {
    if (expandedId === progressId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(progressId);
    if (!(lessonId in assignmentCache)) {
      setLoadingLessonId(lessonId);
      try {
        const fetched = await fetchAssignment(lessonId);
        setAssignmentCache((prev) => ({ ...prev, [lessonId]: fetched }));
      } catch {
        setAssignmentCache((prev) => ({ ...prev, [lessonId]: null }));
      } finally {
        setLoadingLessonId(null);
      }
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1B4A]">
            Student Assignment Submissions
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Live cloud view across all devices — student name, standard, assignment questions, and submitted answers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Syncing...' : 'Refresh Submissions'}
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Submitted</div>
          <div className="font-display text-2xl font-bold text-[#0B1B4A] tabular-nums mt-0.5">
            {submissions.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Std 4–6 (Junior)</div>
          <div className="font-display text-2xl font-bold text-[#0284C7] tabular-nums mt-0.5">
            {juniorCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Std 7–10 (Senior)</div>
          <div className="font-display text-2xl font-bold text-indigo-700 tabular-nums mt-0.5">
            {seniorCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Students Submitted</div>
          <div className="font-display text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
            {uniqueStudentsCount}
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student name, Reg No., class, or assignment..."
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'junior', 'senior'] as const).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBandFilter(b)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                bandFilter === b
                  ? b === 'senior'
                    ? 'bg-indigo-700 text-white'
                    : b === 'junior'
                      ? 'bg-[#0284C7] text-white'
                      : 'bg-[#0B1B4A] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {b === 'all' ? 'All Std' : b === 'junior' ? 'Std 4–6' : 'Std 7–10'}
            </button>
          ))}
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-3 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0B1B4A]"
        >
          <option value="all">All Classes</option>
          {allClasses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.className}
            </option>
          ))}
        </select>
      </div>

      {/* Responsive Submission List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-2">
          <ClipboardCheck className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="font-display font-bold text-[#0B1B4A]">No assignment submissions found</div>
          <p className="text-xs text-slate-500">
            When students submit an assignment on any phone, tablet, or computer, their name, standard, and answers will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((s) => {
            const isExpanded = expandedId === s.progress.id;
            const rawAssign = assignmentCache[s.progress.lessonId] || null;
            const resolvedAssign = rawAssign
              ? resolveAssignmentForBand(rawAssign, null, s.band).assignment
              : null;
            const promptById = new Map<string, string>();
            if (resolvedAssign) {
              for (const q of [
                ...(resolvedAssign.remember || []),
                ...(resolvedAssign.understand || []),
                ...(resolvedAssign.apply || []),
                ...(resolvedAssign.think || []),
              ]) {
                promptById.set(String(q.id || '').trim().toLowerCase(), q.prompt);
              }
              if (resolvedAssign.creativeActivity?.title) {
                promptById.set(
                  'c1',
                  `Creative Activity: ${resolvedAssign.creativeActivity.title} — ${resolvedAssign.creativeActivity.instructions}`
                );
              }
            }

            return (
              <div
                key={s.progress.id}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden transition-shadow hover:shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => void handleToggleExpand(s.progress.id, s.progress.lessonId)}
                  className="w-full text-left px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-display font-bold text-[#0B1B4A] text-sm sm:text-base">
                        <User className="w-4 h-4 text-[#00A8E8] shrink-0" />
                        {s.studentName}
                      </span>
                      {s.registerNumber && (
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-[#0284C7]">
                          {s.registerNumber}
                        </span>
                      )}
                      <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-slate-100 text-[#0B1B4A]">
                        {s.classLabel}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-bold rounded-md border ${
                          s.band === 'junior'
                            ? 'bg-sky-50 text-[#0284C7] border-sky-200'
                            : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        }`}
                      >
                        {s.bandShort}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600">
                      <span className="font-mono font-semibold text-[#0284C7] mr-1.5">
                        Day {s.dayNumber}
                      </span>
                      <span className="font-medium text-[#0B1B4A]">{s.lessonTitle}</span>
                      {s.schoolName ? <span className="text-slate-400"> · {s.schoolName}</span> : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    {s.autoCheck && (
                      <span
                        className={`px-2 py-0.5 text-[11px] font-bold rounded-md border ${
                          s.autoCheck.scorePercent >= 80
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : s.autoCheck.scorePercent >= 50
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-red-50 text-red-800 border-red-200'
                        }`}
                      >
                        Checked: {s.autoCheck.scorePercent}% ({s.autoCheck.correctCount}/{s.autoCheck.totalQuestions})
                      </span>
                    )}
                    <div className="text-right">
                      <div className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Submitted ({s.responses.length} answer{s.responses.length === 1 ? '' : 's'})
                      </div>
                      <div className="text-[11px] text-slate-400">{s.updatedLabel}</div>
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-slate-100 bg-[#F8FAFC] px-4 sm:px-6 py-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        Assigned Level: <strong className="text-[#0B1B4A]">{s.bandLabel}</strong> · Email: {s.studentEmail || '—'}
                      </span>
                      {typeof s.progress.score === 'number' && (
                        <span className="font-semibold text-[#0284C7]">
                          Quiz Score: {s.progress.score}%
                        </span>
                      )}
                    </div>

                    {loadingLessonId === s.progress.lessonId && (
                      <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0B1B4A]" />
                        Loading assignment questions...
                      </div>
                    )}

                    {s.responses.length === 0 ? (
                      <div className="text-xs text-slate-500 bg-white border border-slate-200 rounded-xl p-4">
                        Student clicked Submit Assignment with no written responses entered.
                      </div>
                    ) : (
                      <div className="grid gap-2.5">
                        {s.responses.map(([qId, answer]) => {
                          const cleanKey = qId.replace(/^(junior|senior)_/i, '').trim().toLowerCase();
                          const questionText = promptById.get(cleanKey);
                          const check = lookupCheckForQuestion(s.autoCheck, qId);
                          return (
                            <div
                              key={qId}
                              className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="text-xs font-semibold text-[#0B1B4A]">
                                  <span className="font-mono text-[#0284C7] mr-2">
                                    {qId.replace(/^(junior|senior)_/i, '')}.
                                  </span>
                                  {questionText || 'Assignment Question'}
                                </div>
                                {check && (
                                  <span
                                    className={`px-2 py-0.5 text-[10px] font-bold rounded shrink-0 ${
                                      check.status === 'correct'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : check.status === 'partial'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-red-100 text-red-800'
                                    }`}
                                  >
                                    {check.status === 'correct'
                                      ? 'Correct ✓'
                                      : check.status === 'partial'
                                        ? 'Partial'
                                        : check.status === 'wrong'
                                          ? 'Wrong ✗'
                                          : 'Blank'}
                                  </span>
                                )}
                              </div>
                              <div
                                className={`text-sm text-slate-800 whitespace-pre-wrap pl-4 border-l-2 ${
                                  check?.status === 'wrong'
                                    ? 'border-red-400'
                                    : check?.status === 'partial'
                                      ? 'border-amber-400'
                                      : 'border-emerald-400'
                                }`}
                              >
                                {answer}
                              </div>
                              {check && (
                                <div className="pl-4 space-y-1 text-xs">
                                  <div className="text-slate-600">{check.feedback}</div>
                                  {check.status !== 'correct' && check.correctAnswer && (
                                    <div className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1.5">
                                      <strong>Correct Answer:</strong> {check.correctAnswer}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
