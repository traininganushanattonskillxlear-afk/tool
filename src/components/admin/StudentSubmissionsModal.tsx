import {
  AlertCircle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  ListChecks,
  Loader2,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiCheckAssignment } from '../../lib/apiClient.ts';
import {
  AUTO_CHECK_META_KEY,
  collectAssignmentCheckItems,
  computeResponseSignature,
  getAssignmentScoreBadgeClass,
  getAssignmentScoreTextClass,
  hasAnyWrittenAnswer,
  lookupCheckForQuestion,
  normalizeQuestionKey,
  parseAutoCheckResult,
  serializeAutoCheckResult,
} from '../../lib/assignmentAutoCheck.ts';
import {
  getAssignmentBandForClass,
  resolveAssignmentForBand,
} from '../../lib/assignmentLevels.ts';
import {
  computeOverallCourseCompletion,
  getCourseLessonsForClass,
} from '../../lib/courseCompletion.ts';
import {
  fetchAnswerKey,
  fetchAssignment,
  trySaveStudentAutoCheck,
} from '../../lib/curriculumService.ts';
import type {
  AssignmentAutoCheckResult,
  AssignmentBand,
  AttendanceRecord,
  ClassLevel,
  Lesson,
  StudentDirectoryEntry,
  StudentProgress,
  UserProfile,
} from '../../types/curriculum.ts';
import { CertificateCard, type CertificateData } from '../CertificateCard.tsx';

interface StudentSubmissionsModalProps {
  student: UserProfile;
  directoryEntry?: StudentDirectoryEntry;
  classes: ClassLevel[];
  lessons: Lesson[];
  progressRecords: StudentProgress[];
  attendanceRecords: AttendanceRecord[];
  initialTab?: 'report' | 'certificate';
  onProgressUpdated?: () => void;
  onClose: () => void;
}

export function StudentSubmissionsModal({
  student,
  directoryEntry,
  classes,
  lessons,
  progressRecords,
  attendanceRecords,
  initialTab = 'report',
  onProgressUpdated,
  onClose,
}: StudentSubmissionsModalProps) {
  const [activeTab, setActiveTab] = useState<'report' | 'certificate'>(initialTab);
  const [checkingState, setCheckingState] = useState<{
    running: boolean;
    done: number;
    total: number;
    currentTitle: string;
  }>({ running: false, done: 0, total: 0, currentTitle: '' });
  const [checkedOverrides, setCheckedOverrides] = useState<
    Record<string, AssignmentAutoCheckResult>
  >({});
  const [questionsByLesson, setQuestionsByLesson] = useState<
    Record<string, Record<string, string>>
  >({});
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);

  const runningRef = useRef(false);
  const autoTriggeredRef = useRef(false);

  const className = classes.find((c) => c.id === student.classId)?.className || 'Class 4';
  const defaultBand: AssignmentBand = getAssignmentBandForClass(className);
  const classLessons = getCourseLessonsForClass(lessons, student.classId);
  const overallCompletion = computeOverallCourseCompletion(classLessons, progressRecords);
  const completedCount = overallCompletion.completedDays;
  const pptViewedCount = progressRecords.filter((p) => p.pptViewed).length;
  const assignmentsCount = progressRecords.filter((p) => p.assignmentSubmitted).length;

  const getEffectiveAutoCheck = useCallback(
    (p: StudentProgress): AssignmentAutoCheckResult | null =>
      checkedOverrides[p.id] || parseAutoCheckResult(p.assignmentResponses),
    [checkedOverrides]
  );

  const assignmentScoreStats = useMemo(() => {
    let checked = 0;
    let sum = 0;
    let right = 0;
    let totalQ = 0;
    for (const p of progressRecords) {
      const ac = checkedOverrides[p.id] || parseAutoCheckResult(p.assignmentResponses);
      if (!ac) continue;
      checked += 1;
      sum += ac.scorePercent;
      right += ac.correctCount;
      totalQ += ac.totalQuestions;
    }
    return {
      checked,
      avg: checked > 0 ? Math.round(sum / checked) : null,
      right,
      totalQ,
    };
  }, [progressRecords, checkedOverrides]);

  const quizScores = progressRecords
    .map((p) => p.score)
    .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
  const avgQuiz =
    quizScores.length > 0
      ? Math.round(quizScores.reduce((sum, s) => sum + s, 0) / quizScores.length)
      : null;
  const attendedCount = attendanceRecords.filter(
    (r) => r.status === 'present' || r.status === 'late'
  ).length;
  const attendancePct =
    attendanceRecords.length > 0
      ? Math.round((attendedCount / attendanceRecords.length) * 100)
      : null;

  const sortedProgress = [...progressRecords].sort(
    (a, b) => (a.dayNumber ?? 999) - (b.dayNumber ?? 999)
  );

  const runAssignmentAutoCheck = useCallback(
    async (forceRecheck = false) => {
      if (runningRef.current) return;
      const targets = sortedProgress.filter((p) => {
        const hasResp = Object.entries(p.assignmentResponses || {}).some(
          ([k, v]) => !k.startsWith('_') && String(v || '').trim().length > 0
        );
        return Boolean(p.assignmentSubmitted || hasResp);
      });

      if (targets.length === 0) {
        if (forceRecheck) {
          setStatusNotice({
            tone: 'warn',
            text: 'No submitted assignments found yet for this student.',
          });
        }
        return;
      }

      runningRef.current = true;
      setCheckingState({
        running: true,
        done: 0,
        total: targets.length,
        currentTitle: '',
      });
      if (forceRecheck) setStatusNotice(null);

      let checkedNow = 0;
      let savedCount = 0;
      let saveBlocked = false;
      let failedCount = 0;
      const newQuestionsMap: Record<string, Record<string, string>> = {};

      try {
        for (let i = 0; i < targets.length; i += 1) {
          const p = targets[i];
          const lesson = lessons.find((l) => l.id === p.lessonId);
          const title = lesson?.title || p.lessonId;
          setCheckingState({
            running: true,
            done: i,
            total: targets.length,
            currentTitle: title,
          });

          if (!lesson) continue;

          const [assignmentDoc, answerKeyDoc] = await Promise.all([
            fetchAssignment(lesson.id).catch(() => null),
            fetchAnswerKey(lesson.id).catch(() => null),
          ]);
          if (!assignmentDoc) continue;

          const savedStd = p.assignmentResponses?._std;
          const band: AssignmentBand =
            savedStd === 'senior' || savedStd === 'junior' ? savedStd : defaultBand;
          const resolved = resolveAssignmentForBand(assignmentDoc, answerKeyDoc, band);
          const answerKeyLookup = new Map<string, string>();
          for (const ak of resolved.answerKey?.answers || []) {
            const key = normalizeQuestionKey(ak.questionId);
            const exactAns = String(ak.answer || '').trim();
            if (key && exactAns) answerKeyLookup.set(key, exactAns);
          }

          const items = collectAssignmentCheckItems(
            resolved.assignment,
            p.assignmentResponses,
            band,
            false
          ).map((item) => {
            const exactAnswer = answerKeyLookup.get(normalizeQuestionKey(item.id));
            return exactAnswer ? { ...item, expectedAnswer: exactAnswer } : item;
          });

          const promptLookup: Record<string, string> = {};
          for (const item of items) {
            promptLookup[normalizeQuestionKey(item.id)] = item.prompt;
          }
          newQuestionsMap[lesson.id] = promptLookup;
          setQuestionsByLesson((prev) => ({
            ...prev,
            [lesson.id]: promptLookup,
          }));

          if (!hasAnyWrittenAnswer(items)) continue;

          const signature = computeResponseSignature(band, items);
          const existingCheck =
            checkedOverrides[p.id] || parseAutoCheckResult(p.assignmentResponses);
          if (!forceRecheck && existingCheck && existingCheck.signature === signature) {
            continue;
          }

          try {
            const { evaluation } = await apiCheckAssignment({
              className,
              subjectName: 'AI Courses',
              band,
              lesson: {
                title: lesson.title,
                subtopic: lesson.subtopic,
                definition: lesson.definition,
                simplerExplanation: lesson.simplerExplanation,
                detailedExplanation: lesson.detailedExplanation,
                takeaways: lesson.takeaways,
              },
              items,
            });

            const finalResult: AssignmentAutoCheckResult = {
              ...evaluation,
              signature,
            };
            checkedNow += 1;

            setCheckedOverrides((prev) => ({
              ...prev,
              [p.id]: finalResult,
            }));

            const nextResponses: Record<string, string> = {
              ...(p.assignmentResponses || {}),
              _std: band,
              [AUTO_CHECK_META_KEY]: serializeAutoCheckResult(finalResult),
            };

            const saveOutcome = await trySaveStudentAutoCheck({
              studentId: student.uid,
              lesson,
              existing: p,
              assignmentResponses: nextResponses,
            });
            if (saveOutcome.saved) {
              savedCount += 1;
            } else if (saveOutcome.permissionDenied) {
              saveBlocked = true;
            }
          } catch {
            failedCount += 1;
          }
        }

        if (Object.keys(newQuestionsMap).length > 0 && savedCount > 0) {
          onProgressUpdated?.();
        }

        if (saveBlocked && checkedNow > 0) {
          setStatusNotice({
            tone: 'warn',
            text: `Checked ${checkedNow} assignment${checkedNow === 1 ? '' : 's'} using the exact Answer Key below. Student portals also auto-check & sync scores automatically when the student logs in. To push scores directly from Admin Panel too, open the Rules link below and publish firestore.rules.`,
          });
        } else if (failedCount > 0) {
          setStatusNotice({
            tone: 'error',
            text: `Checked ${checkedNow} assignment${checkedNow === 1 ? '' : 's'}, but ${failedCount} could not be checked right now. Click Re-check Assignments to retry.`,
          });
        } else if (checkedNow > 0) {
          setStatusNotice({
            tone: 'ok',
            text: `Auto-checked ${checkedNow} assignment${checkedNow === 1 ? '' : 's'} (Question + Answer). Scores and feedback are now synced to ${student.name}'s Student Portal.`,
          });
        } else if (forceRecheck) {
          setStatusNotice({
            tone: 'ok',
            text: 'All submitted assignments are already checked and up to date.',
          });
        }
      } finally {
        runningRef.current = false;
        setCheckingState({
          running: false,
          done: targets.length,
          total: targets.length,
          currentTitle: '',
        });
      }
    },
    [
      sortedProgress,
      lessons,
      defaultBand,
      className,
      student.uid,
      student.name,
      checkedOverrides,
      onProgressUpdated,
    ]
  );

  useEffect(() => {
    if (initialTab === 'report' && !autoTriggeredRef.current) {
      autoTriggeredRef.current = true;
      void runAssignmentAutoCheck(false);
    }
  }, [initialTab, runAssignmentAutoCheck]);

  const handleClickPerformanceReport = () => {
    setActiveTab('report');
    void runAssignmentAutoCheck(false);
  };

  const certData: CertificateData = {
    studentName: student.name,
    className: className || 'Class A',
    subject: 'AI Courses',
    registerNumber: directoryEntry?.registerNumber || undefined,
    schoolName: directoryEntry?.schoolName || undefined,
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0B1B4A]/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="h-1.5 w-full flex shrink-0">
          <div className="flex-1 bg-[#0B1B4A]" />
          <div className="flex-1 bg-[#00A8E8]" />
          <div className="flex-1 bg-[#F15A29]" />
          <div className="flex-1 bg-[#7CB518]" />
          <div className="flex-1 bg-[#FBB03B]" />
        </div>

        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-start justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0B1B4A]">{student.name}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {directoryEntry?.registerNumber ? `${directoryEntry.registerNumber} · ` : ''}
              {directoryEntry?.schoolName ? `${directoryEntry.schoolName} · ` : ''}
              {student.email} · {className}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex bg-[#EEF4FB] p-0.5 rounded-lg">
              <button
                type="button"
                onClick={handleClickPerformanceReport}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  activeTab === 'report'
                    ? 'bg-[#0B1B4A] text-white'
                    : 'text-[#0B1B4A]/70 hover:text-[#0B1B4A]'
                }`}
                title="Check assignment questions & answers and update student scores"
              >
                {checkingState.running && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Performance Report
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('certificate')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  activeTab === 'certificate'
                    ? 'bg-[#0B1B4A] text-white'
                    : 'text-[#0B1B4A]/70 hover:text-[#0B1B4A]'
                }`}
              >
                <Award
                  className={`w-3.5 h-3.5 ${
                    overallCompletion.isCompleted ? 'text-[#FBB03B]' : 'text-slate-400'
                  }`}
                />
                Certificate
                {!overallCompletion.isCompleted && <Lock className="w-3 h-3 opacity-70" />}
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-[#0B1B4A] rounded-lg hover:bg-slate-100 cursor-pointer"
              aria-label="Close student report"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {activeTab === 'certificate' ? (
            overallCompletion.isCompleted ? (
              <CertificateCard data={certData} />
            ) : (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display text-lg font-bold text-[#0B1B4A]">
                      Certificate Locked — Overall Course Incomplete
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      Certificates are generated{' '}
                      <strong>only after completing the overall course</strong> (all days across{' '}
                      <strong>AI Explorer &amp; AI Creator</strong>), not for individual assignments.
                    </p>
                  </div>
                </div>
                <div className="bg-white border border-amber-200/80 rounded-xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                    <span className="text-[#0B1B4A]">
                      {student.name} · {className}
                    </span>
                    <span className="font-mono text-[#0284C7] tabular-nums">
                      {overallCompletion.completedDays} / {overallCompletion.totalDays} days (
                      {overallCompletion.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0284C7] rounded-full transition-all"
                      style={{ width: `${overallCompletion.pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-600">
                    {overallCompletion.totalDays === 0
                      ? 'No published course days are available for this class yet.'
                      : `${overallCompletion.remainingDays} course ${
                          overallCompletion.remainingDays === 1 ? 'day' : 'days'
                        } remaining before the overall course certificate can be generated.`}
                  </p>
                </div>
              </div>
            )
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5">
                  <div className="text-xs text-slate-500">Days Done</div>
                  <div className="font-display text-xl font-bold text-[#0B1B4A] tabular-nums">
                    {completedCount}
                    <span className="text-xs font-medium text-slate-400">
                      {' '}
                      / {classLessons.length}
                    </span>
                  </div>
                </div>
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5">
                  <div className="text-xs text-slate-500">PPT Viewed</div>
                  <div className="font-display text-xl font-bold text-[#0284C7] tabular-nums">
                    {pptViewedCount}
                  </div>
                </div>
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5">
                  <div className="text-xs text-slate-500">Tasks Done</div>
                  <div className="font-display text-xl font-bold text-[#65A30D] tabular-nums">
                    {assignmentsCount}
                  </div>
                </div>
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5">
                  <div className="text-xs text-slate-500">Assignment Avg</div>
                  <div
                    className={`font-display text-xl font-bold tabular-nums ${
                      assignmentScoreStats.avg !== null
                        ? getAssignmentScoreTextClass(assignmentScoreStats.avg)
                        : 'text-slate-400'
                    }`}
                  >
                    {assignmentScoreStats.avg !== null ? `${assignmentScoreStats.avg}%` : '—'}
                  </div>
                  {assignmentScoreStats.checked > 0 && (
                    <div className="text-[10px] text-slate-500 tabular-nums">
                      {assignmentScoreStats.right}/{assignmentScoreStats.totalQ} right
                    </div>
                  )}
                </div>
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5">
                  <div className="text-xs text-slate-500">Quiz Average</div>
                  <div className="font-display text-xl font-bold text-amber-600 tabular-nums">
                    {avgQuiz !== null ? `${avgQuiz}%` : '—'}
                  </div>
                </div>
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5">
                  <div className="text-xs text-slate-500">Attendance</div>
                  <div className="font-display text-xl font-bold text-[#F15A29] tabular-nums">
                    {attendancePct !== null ? `${attendancePct}%` : '—'}
                  </div>
                </div>
              </div>

              {checkingState.running && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 flex items-center gap-2.5 text-xs text-[#0B1B4A]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0284C7] shrink-0" />
                  <span>
                    Checking assignment questions &amp; answers ({checkingState.done}/
                    {checkingState.total})
                    {checkingState.currentTitle ? ` — ${checkingState.currentTitle}` : ''}…
                  </span>
                </div>
              )}

              {statusNotice && !checkingState.running && (
                <div
                  className={`rounded-xl border px-4 py-3 flex items-start gap-2.5 text-xs ${
                    statusNotice.tone === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : statusNotice.tone === 'warn'
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  {statusNotice.tone === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1.5">
                    <div>{statusNotice.text}</div>
                    {statusNotice.tone === 'warn' && (
                      <a
                        href="https://console.firebase.google.com/project/gen-lang-client-0449110724/firestore/databases/ai-studio-93357388-b244-49d4-8f22-168026ff0efd/rules"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#0284C7] hover:underline"
                      >
                        Open Firebase Firestore Rules directly →
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-[#0B1B4A] flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 text-[#0284C7]" />
                    Day-Wise Lessons, Quizzes &amp; Assignments ({sortedProgress.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => void runAssignmentAutoCheck(true)}
                    disabled={checkingState.running || sortedProgress.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#0284C7] bg-sky-50 text-[#0284C7] hover:bg-sky-100 cursor-pointer disabled:opacity-50"
                  >
                    {checkingState.running ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Re-check Assignments &amp; Update Score
                  </button>
                </div>

                {sortedProgress.length === 0 ? (
                  <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-6 text-center">
                    No lesson activity, quiz attempts, or assignment submissions recorded yet.
                  </div>
                ) : (
                  sortedProgress.map((p) => {
                    const lesson = lessons.find((l) => l.id === p.lessonId);
                    const responses = Object.entries(p.assignmentResponses || {}).filter(
                      ([k, val]) => !k.startsWith('_') && String(val || '').trim()
                    );
                    const autoCheck = getEffectiveAutoCheck(p);
                    const questionMap = lesson ? questionsByLesson[lesson.id] || {} : {};
                    return (
                      <div
                        key={p.id}
                        className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-white"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono text-xs text-[#0284C7] mr-2 tabular-nums">
                              Day {lesson?.dayNumber ?? p.dayNumber ?? '?'}
                            </span>
                            <span className="font-semibold text-sm text-[#0B1B4A]">
                              {lesson?.title || p.lessonId}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={
                                p.pptViewed ? 'text-emerald-700 font-medium' : 'text-slate-400'
                              }
                            >
                              PPT {p.pptViewed ? '✓' : '○'}
                            </span>
                            <span className="text-slate-300">|</span>
                            <span
                              className={
                                typeof p.score === 'number'
                                  ? 'text-[#0284C7] font-semibold tabular-nums'
                                  : 'text-slate-400'
                              }
                            >
                              Quiz {typeof p.score === 'number' ? `${p.score}%` : '—'}
                            </span>
                            {autoCheck && (
                              <>
                                <span className="text-slate-300">|</span>
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded border font-mono font-bold tabular-nums ${getAssignmentScoreBadgeClass(
                                    autoCheck.scorePercent
                                  )}`}
                                >
                                  Score: {autoCheck.scorePercent}% ({autoCheck.correctCount}/
                                  {autoCheck.totalQuestions})
                                </span>
                              </>
                            )}
                            <span className="text-slate-300">|</span>
                            <span
                              className={
                                p.assignmentSubmitted
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-amber-600'
                              }
                            >
                              {p.assignmentSubmitted ? 'Submitted ✓' : 'Pending'}
                            </span>
                          </div>
                        </div>

                        {autoCheck?.overallFeedback && (
                          <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700">
                            <span className="font-semibold text-[#0B1B4A]">Auto-Check Summary: </span>
                            {autoCheck.overallFeedback}
                          </div>
                        )}

                        {responses.length > 0 && (
                          <div className="pt-2 border-t border-slate-100 space-y-2">
                            <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                              <ListChecks className="w-3.5 h-3.5" />
                              Assignment Questions &amp; Student Answers
                            </div>
                            {responses.map(([qId, answer]) => {
                              const check = lookupCheckForQuestion(autoCheck, qId);
                              const cleanId = qId.replace(/^(junior|senior)_/i, '');
                              const questionPrompt = questionMap[normalizeQuestionKey(qId)];
                              return (
                                <div
                                  key={qId}
                                  className="text-xs bg-[#F8FAFC] border border-slate-200/70 rounded-lg px-3 py-2.5 space-y-1.5"
                                >
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="space-y-1 min-w-0 flex-1">
                                      {questionPrompt && (
                                        <div className="text-[11px] font-semibold text-[#0B1B4A]">
                                          <span className="font-mono text-[#0284C7] mr-1.5">
                                            {cleanId}.
                                          </span>
                                          {questionPrompt}
                                        </div>
                                      )}
                                      <div>
                                        <span className="font-mono font-semibold text-[#0B1B4A] mr-1.5">
                                          {questionPrompt ? 'Answer:' : `${cleanId}:`}
                                        </span>
                                        <span className="text-slate-700 whitespace-pre-wrap">
                                          {answer}
                                        </span>
                                      </div>
                                    </div>
                                    {check && (
                                      <span
                                        className={`px-2 py-0.5 text-[10px] font-bold rounded shrink-0 ${
                                          check.status === 'correct'
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : check.status === 'partial'
                                              ? 'bg-amber-100 text-amber-800'
                                              : check.status === 'wrong'
                                                ? 'bg-red-100 text-red-800'
                                                : 'bg-slate-200 text-slate-700'
                                        }`}
                                      >
                                        {check.status === 'correct'
                                          ? 'Correct ✓'
                                          : check.status === 'partial'
                                            ? 'Partial'
                                            : check.status === 'wrong'
                                              ? 'Wrong ✗'
                                              : 'Not Answered'}
                                      </span>
                                    )}
                                  </div>
                                  {check?.feedback && (
                                    <div className="text-[11px] text-slate-600 leading-relaxed">
                                      {check.feedback}
                                    </div>
                                  )}
                                  {check && check.status !== 'correct' && check.correctAnswer && (
                                    <div className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5">
                                      <strong>Correct Answer:</strong> {check.correctAnswer}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="space-y-3">
                <h3 className="font-display text-sm font-bold text-[#0B1B4A]">
                  Attendance History ({attendanceRecords.length})
                </h3>
                {attendanceRecords.length === 0 ? (
                  <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-5 text-center">
                    No attendance entries recorded yet.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#F8FAFC] text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2 font-medium">Date</th>
                          <th className="px-4 py-2 font-medium">Status</th>
                          <th className="px-4 py-2 font-medium">Note</th>
                          <th className="px-4 py-2 font-medium">Marked By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {attendanceRecords.map((r) => (
                          <tr key={r.id}>
                            <td className="px-4 py-2 font-mono tabular-nums">{r.date}</td>
                            <td className="px-4 py-2 capitalize font-medium text-[#0B1B4A]">
                              {r.status}
                            </td>
                            <td className="px-4 py-2 text-slate-600">{r.note || '—'}</td>
                            <td className="px-4 py-2 text-slate-500">{r.markedByName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
