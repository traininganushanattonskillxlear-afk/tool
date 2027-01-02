import {
  ArrowRight,
  Award,
  Bookmark,
  BookOpen,
  CalendarCheck2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Code2,
  Compass,
  Download,
  FileArchive,
  GraduationCap,
  Layers,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Lock,
  MessageCircle,
  Presentation,
  RefreshCw,
  Search,
  UserCircle2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  apiCheckAssignment,
  downloadAssignmentPdf,
  downloadLessonZip,
  downloadPptxDeck,
  downloadQuizPdf,
  downloadTheoryPdf,
} from '../lib/apiClient.ts';
import {
  getAssignmentBandForClass,
  getAssignmentBandLabel,
  getAssignmentBandShortLabel,
  resolveAssignmentForBand,
} from '../lib/assignmentLevels.ts';
import {
  AUTO_CHECK_META_KEY,
  collectAssignmentCheckItems,
  computeResponseSignature,
  computeStudentAssignmentScoreStats,
  getAssignmentScoreBadgeClass,
  getAssignmentScoreTextClass,
  hasAnyWrittenAnswer,
  parseAutoCheckResult,
  serializeAutoCheckResult,
} from '../lib/assignmentAutoCheck.ts';
import { buildWhatsAppHref } from '../lib/adminUserProvisioning.ts';
import { mergeClassesWithDefaults } from '../lib/classOptions.ts';
import {
  buildWeeklyWeekendSummary,
  buildWeekendAttendanceWhatsAppMessage,
  formatAttendanceStatus,
  formatReadableDate,
  getDayOfWeekLabel,
  isAttendedStatus,
} from '../lib/attendanceUtils.ts';
import {
  fetchAnswerKey,
  fetchAssignment,
  fetchPptContent,
  fetchStudentAttendance,
  fetchStudentProgress,
  fetchVideoContent,
  saveLesson,
  updateUserProfile,
  upsertStudentProgress,
} from '../lib/curriculumService.ts';
import {
  AI_COURSE_ROADMAP_DAYS,
  COURSE_TRACKS,
  classifyLessonTrack,
} from '../lib/aiCourseRoadmap.ts';
import { computeOverallCourseCompletion } from '../lib/courseCompletion.ts';
import { CertificateCard, type CertificateData } from './CertificateCard.tsx';
import {
  getLessonSessionPlan,
  getLessonTeachingStatus,
  getQuizByLevel,
  hasRealPracticalLab,
  withSessionMeta,
} from '../lib/sessionPlanUtils.ts';
import {
  buildSaturdayHomework,
  buildSundayPreRead,
  findPairedSaturdayLesson,
  findPairedSundayLesson,
  getLessonWeekendLabel,
} from '../lib/weekendPrep.ts';
import {
  buildAllCoveredTopicsWhatsAppUrl,
  OFFICIAL_BATCH_GROUP_NAME,
  OFFICIAL_TEACHER_PHONE,
} from '../lib/coveredTopicsShare.ts';
import type {
  AssignmentAutoCheckResult,
  AttendanceRecord,
  AttendanceStatus,
  Chapter,
  ClassLevel,
  Lesson,
  StudentDirectoryEntry,
  StudentProgress,
  Subject,
  TeachingProgressStatus,
  UserProfile,
} from '../types/curriculum.ts';
import { LessonViewer, type LessonViewerTab } from './LessonViewer.tsx';

export type StudentNavKey =
  | 'dashboard'
  | 'curriculum'
  | 'assignments'
  | 'attendance'
  | 'progress'
  | 'downloads'
  | 'profile';

interface StudentPortalProps {
  activeNav: StudentNavKey;
  navResetTick?: number;
  onChangeNav: (key: StudentNavKey) => void;
  profile: UserProfile;
  studentDirEntry?: StudentDirectoryEntry | null;
  classes: ClassLevel[];
  subjects: Subject[];
  chapters: Chapter[];
  lessons: Lesson[];
  progressList: StudentProgress[];
  attendanceRecords?: AttendanceRecord[];
  /** Staff-only: student accounts list so Student View can preview a particular student's live attendance. */
  previewStudents?: UserProfile[];
  /** Staff-only: directory entries for previewed students. */
  previewDirectory?: StudentDirectoryEntry[];
  /** Staff-only: live attendance records across all students from Admin Panel. */
  allAttendanceRecords?: AttendanceRecord[];
  searchQuery: string;
  isStaff: boolean;
  /** When true (default), students only see PPT, Quiz, and Assignments (hiding Theory, Practical, Video, Theory PDF, Complete ZIP, and Answer Keys). */
  studentOnly?: boolean;
  onRefreshProgress: () => void;
  onProfileUpdated: (patch: Partial<UserProfile>) => void;
}

export function StudentPortal({
  activeNav,
  navResetTick = 0,
  onChangeNav,
  profile,
  studentDirEntry = null,
  classes,
  subjects,
  chapters,
  lessons,
  progressList,
  attendanceRecords = [],
  previewStudents = [],
  previewDirectory = [],
  allAttendanceRecords,
  searchQuery,
  isStaff,
  studentOnly = true,
  onRefreshProgress,
  onProfileUpdated,
}: StudentPortalProps) {
  const showStaffActions = isStaff && !studentOnly;
  const sanitizeTab = (next: LessonViewerTab): LessonViewerTab =>
    studentOnly &&
    next !== 'theory' &&
    next !== 'practical' &&
    next !== 'ppt' &&
    next !== 'video' &&
    next !== 'quiz' &&
    next !== 'assignment'
      ? 'theory'
      : next;
  const storeKey = `skillx_student_view_${profile.uid}`;
  const saved = useMemo(() => {
    try {
      const raw = localStorage.getItem(storeKey);
      return raw
        ? (JSON.parse(raw) as Partial<{
            selectedClassId: string;
            selectedSubjectId: string;
            activeLessonId: string | null;
            activeLessonTab: LessonViewerTab;
          }>)
        : {};
    } catch {
      return {};
    }
  }, [storeKey]);

  const allClasses = useMemo(() => mergeClassesWithDefaults(classes), [classes]);
  const enrolledClassId = studentDirEntry?.classId || profile.classId || '';

  const [selectedClassId, setSelectedClassId] = useState<string>(
    !isStaff && enrolledClassId
      ? enrolledClassId
      : saved.selectedClassId || enrolledClassId || allClasses[0]?.id || 'class_4'
  );

  // Real student accounts always follow their registered standard across all devices
  useEffect(() => {
    if (!isStaff && enrolledClassId) {
      setSelectedClassId(enrolledClassId);
    }
  }, [isStaff, enrolledClassId]);

  const effectiveClassId =
    !isStaff && enrolledClassId
      ? enrolledClassId
      : allClasses.length === 0 || allClasses.some((c) => c.id === selectedClassId)
        ? selectedClassId
        : allClasses[0]?.id || selectedClassId;
  const classSubjects = useMemo(
    () => subjects.filter((s) => s.classId === effectiveClassId),
    [subjects, effectiveClassId]
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(saved.selectedSubjectId || '');
  const effectiveSubjectId =
    classSubjects.some((s) => s.id === selectedSubjectId)
      ? selectedSubjectId
      : classSubjects[0]?.id || '';

  const [activeLessonId, setActiveLessonId] = useState<string | null>(saved.activeLessonId || null);
  const [activeLessonTab, setActiveLessonTab] = useState<LessonViewerTab>(() =>
    sanitizeTab(saved.activeLessonTab || (studentOnly ? 'theory' : 'all'))
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        storeKey,
        JSON.stringify({ selectedClassId: effectiveClassId, selectedSubjectId: effectiveSubjectId, activeLessonId, activeLessonTab })
      );
    } catch {
      // ignore storage errors
    }
  }, [storeKey, effectiveClassId, effectiveSubjectId, activeLessonId, activeLessonTab]);

  // Whenever the user clicks any sidebar menu item (including re-clicking the active one), exit the open lesson view
  useEffect(() => {
    if (navResetTick > 0) {
      setActiveLessonId(null);
    }
  }, [activeNav, navResetTick]);

  const [displayName, setDisplayName] = useState(profile.name);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [liveAttendance, setLiveAttendance] = useState<AttendanceRecord[]>(attendanceRecords);
  const [liveProgress, setLiveProgress] = useState<StudentProgress[]>(progressList);
  const [refreshingProgress, setRefreshingProgress] = useState(false);
  const [refreshingAttendance, setRefreshingAttendance] = useState(false);
  const [attendanceUpdatedAt, setAttendanceUpdatedAt] = useState<string | null>(null);
  const [updatingCoverageId, setUpdatingCoverageId] = useState<string | null>(null);
  const [coverageOverrides, setCoverageOverrides] = useState<Record<string, TeachingProgressStatus>>({});

  const getEffectiveTeachingStatus = (l: Lesson): TeachingProgressStatus =>
    coverageOverrides[l.id] ?? getLessonTeachingStatus(l);

  const handleToggleTopicCoverage = async (l: Lesson, nextStatus: TeachingProgressStatus) => {
    setUpdatingCoverageId(l.id);
    setCoverageOverrides((prev) => ({ ...prev, [l.id]: nextStatus }));
    try {
      const plan = getLessonSessionPlan(l);
      await saveLesson(
        {
          classId: l.classId,
          subjectId: l.subjectId,
          chapterId: l.chapterId,
          dayNumber: l.dayNumber,
          title: l.title,
          status: l.status,
          practicalActivity: withSessionMeta(l.practicalActivity, {
            teachingStatus: nextStatus,
            sessionPlan: plan,
          }),
          versionNumber: l.versionNumber || 1,
          updatedBy: profile.uid,
          updatedByName: profile.name,
        },
        l.id
      );
      onRefreshProgress();
    } catch {
      setCoverageOverrides((prev) => {
        const copy = { ...prev };
        delete copy[l.id];
        return copy;
      });
    } finally {
      setUpdatingCoverageId(null);
    }
  };

  // Staff-only Student View: let staff pick a particular student to see their live attendance
  const sortedPreviewStudents = useMemo(() => {
    if (!isStaff || previewStudents.length === 0) return [];
    const dirMap = new Map<string, StudentDirectoryEntry>();
    for (const d of previewDirectory) dirMap.set(d.uid, d);
    return [...previewStudents].sort((a, b) => {
      const ra = dirMap.get(a.uid)?.registerNumber || '';
      const rb = dirMap.get(b.uid)?.registerNumber || '';
      if (ra && rb) return ra.localeCompare(rb, undefined, { numeric: true });
      if (ra) return -1;
      if (rb) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [isStaff, previewStudents, previewDirectory]);

  const [previewStudentUid, setPreviewStudentUid] = useState<string>('');
  useEffect(() => {
    if (!isStaff || sortedPreviewStudents.length === 0) return;
    if (!previewStudentUid || !sortedPreviewStudents.some((s) => s.uid === previewStudentUid)) {
      setPreviewStudentUid(sortedPreviewStudents[0].uid);
    }
  }, [isStaff, sortedPreviewStudents, previewStudentUid]);

  const activeAttendanceStudent = useMemo(() => {
    if (isStaff && previewStudentUid) {
      const found = sortedPreviewStudents.find((s) => s.uid === previewStudentUid);
      if (found) return found;
    }
    return profile;
  }, [isStaff, previewStudentUid, sortedPreviewStudents, profile]);

  const activeAttendanceDir = useMemo(() => {
    if (isStaff && previewStudentUid) {
      return previewDirectory.find((d) => d.uid === previewStudentUid) || null;
    }
    return studentDirEntry;
  }, [isStaff, previewStudentUid, previewDirectory, studentDirEntry]);

  const activeAttendanceClassLabel = useMemo(() => {
    const cid = activeAttendanceDir?.classId || activeAttendanceStudent.classId || effectiveClassId;
    return allClasses.find((c) => c.id === cid)?.className || 'Class 4';
  }, [allClasses, activeAttendanceDir?.classId, activeAttendanceStudent.classId, effectiveClassId]);

  const resolvedAttendanceRecords = useMemo(() => {
    if (isStaff && allAttendanceRecords && previewStudentUid) {
      return allAttendanceRecords
        .filter((r) => r.studentId === previewStudentUid)
        .sort((a, b) => b.date.localeCompare(a.date));
    }
    return attendanceRecords;
  }, [isStaff, allAttendanceRecords, previewStudentUid, attendanceRecords]);

  useEffect(() => {
    setLiveAttendance(resolvedAttendanceRecords);
    if (resolvedAttendanceRecords.length > 0) {
      setAttendanceUpdatedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
    }
  }, [resolvedAttendanceRecords]);

  const refreshAttendanceNow = useCallback(async () => {
    if (!activeAttendanceStudent.uid) return;
    setRefreshingAttendance(true);
    try {
      const res = await fetchStudentAttendance(activeAttendanceStudent.uid);
      setLiveAttendance(res.records);
      setAttendanceUpdatedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
    } catch {
      // Keep current records if offline/transiently unreachable
    } finally {
      setRefreshingAttendance(false);
    }
  }, [activeAttendanceStudent.uid]);

  useEffect(() => {
    setLiveProgress(progressList);
  }, [progressList]);

  const refreshProgressNow = useCallback(async () => {
    if (!profile.uid) return;
    setRefreshingProgress(true);
    try {
      const fresh = await fetchStudentProgress(profile.uid);
      setLiveProgress(fresh);
    } catch {
      // Keep current records if offline/transiently unreachable
    } finally {
      setRefreshingProgress(false);
    }
  }, [profile.uid]);

  const onRefreshProgressRef = useRef(onRefreshProgress);
  useEffect(() => {
    onRefreshProgressRef.current = onRefreshProgress;
  }, [onRefreshProgress]);

  const lastProgressSyncAtRef = useRef<number>(0);
  const triggerProgressRefresh = useCallback(
    (force = false) => {
      const now = Date.now();
      if (!force && now - lastProgressSyncAtRef.current < 2500) return;
      lastProgressSyncAtRef.current = now;
      void refreshProgressNow();
      onRefreshProgressRef.current();
    },
    [refreshProgressNow]
  );

  useEffect(() => {
    if (
      activeNav === 'attendance' ||
      activeNav === 'dashboard' ||
      activeNav === 'progress'
    ) {
      void refreshAttendanceNow();
    }
    if (
      activeNav === 'dashboard' ||
      activeNav === 'curriculum' ||
      activeNav === 'assignments' ||
      activeNav === 'progress'
    ) {
      void refreshProgressNow();
    }
  }, [activeNav, refreshAttendanceNow, refreshProgressNow]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshAttendanceNow();
        triggerProgressRefresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshAttendanceNow, triggerProgressRefresh]);

  const weekendWeeks = useMemo(
    () => buildWeeklyWeekendSummary(liveAttendance, { includeCurrentWeek: true }),
    [liveAttendance]
  );

  const latestWeekend = weekendWeeks[0] || null;
  const totalAttendedCount = useMemo(
    () => liveAttendance.filter((r) => isAttendedStatus(r.status)).length,
    [liveAttendance]
  );
  const overallAttendancePct =
    liveAttendance.length > 0
      ? Math.round((totalAttendedCount / liveAttendance.length) * 100)
      : null;
  const studentClassLabel =
    allClasses.find((c) => c.id === (studentDirEntry?.classId || profile.classId || effectiveClassId))
      ?.className || allClasses.find((c) => c.id === effectiveClassId)?.className || 'Class 4';
  const activeViewClassLabel =
    allClasses.find((c) => c.id === effectiveClassId)?.className || studentClassLabel;
  const studentBand = getAssignmentBandForClass(isStaff ? activeViewClassLabel : studentClassLabel);
  const studentBandLabel = getAssignmentBandLabel(studentBand);
  const studentBandShort = getAssignmentBandShortLabel(studentBand);

  const getStudentQuizInfo = (lesson: Lesson) => {
    const q = getQuizByLevel(lesson);
    const wantsAdvanced = studentBand === 'senior';
    const hasSenior = q.advanced.length > 0;
    const hasBasic = q.basic.length > 0;
    const effectiveLevel: 'basic' | 'advanced' = wantsAdvanced && hasSenior ? 'advanced' : 'basic';
    const questions = effectiveLevel === 'advanced' ? q.advanced : q.basic;
    const usingFallback = wantsAdvanced && !hasSenior && hasBasic;
    const shortLabel = effectiveLevel === 'advanced' ? 'Std 7–10 Quiz' : usingFallback ? 'Foundation Quiz' : 'Std 4–6 Quiz';
    return {
      level: effectiveLevel,
      questions,
      count: questions.length,
      totalCount: q.all.length,
      usingFallback,
      shortLabel,
    };
  };

  const getAttendanceBadgeClass = (status?: AttendanceStatus | null) => {
    if (status === 'present') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'late') return 'bg-amber-50 text-amber-700 border-amber-200';
    if (status === 'absent') return 'bg-red-50 text-red-700 border-red-200';
    if (status === 'excused') return 'bg-sky-50 text-sky-700 border-sky-200';
    return 'bg-slate-50 text-slate-500 border-slate-200';
  };

  useEffect(() => {
    setDisplayName(profile.name);
  }, [profile.name]);

  const hasLessonNotes = (l: Lesson) => Boolean(l.hook || l.detailedExplanation || l.definition);

  const publishedLessons = useMemo(
    () =>
      lessons.filter(
        (l) => l.status === 'published' || l.status === 'ready' || l.status === 'updated' || isStaff
      ),
    [lessons, isStaff]
  );

  const exactClassLessons = useMemo(
    () =>
      publishedLessons
        .filter((l) => l.classId === effectiveClassId && (!effectiveSubjectId || l.subjectId === effectiveSubjectId))
        .sort((a, b) => a.dayNumber - b.dayNumber || a.title.localeCompare(b.title)),
    [publishedLessons, effectiveClassId, effectiveSubjectId]
  );

  // If a standard (e.g., Class 7, 8, or 9) doesn't have its own separate uploaded syllabus yet,
  // share the published curriculum lessons and map them to that standard's assignment tier (Std 7–10).
  const usingSharedCurriculum = exactClassLessons.length === 0 && publishedLessons.length > 0;
  const currentLessons = useMemo(() => {
    if (exactClassLessons.length > 0) return exactClassLessons;
    const dedup = new Map<string, Lesson>();
    const sorted = [...publishedLessons].sort(
      (a, b) => a.dayNumber - b.dayNumber || a.title.localeCompare(b.title)
    );
    for (const l of sorted) {
      const key = `${l.dayNumber}_${l.title.trim().toLowerCase()}`;
      if (!dedup.has(key)) dedup.set(key, l);
    }
    return Array.from(dedup.values());
  }, [exactClassLessons, publishedLessons]);

  const saturdayLessons = useMemo(
    () => currentLessons.filter((l) => getLessonWeekendLabel(l) === 'Saturday'),
    [currentLessons]
  );
  const sundayLessons = useMemo(
    () => currentLessons.filter((l) => getLessonWeekendLabel(l) === 'Sunday'),
    [currentLessons]
  );

  const currentChapters = useMemo(
    () =>
      chapters
        .filter((ch) => ch.classId === effectiveClassId && (!effectiveSubjectId || ch.subjectId === effectiveSubjectId))
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters, effectiveClassId, effectiveSubjectId]
  );

  const progressMap = useMemo(() => {
    const map = new Map<string, StudentProgress>();
    for (const p of liveProgress) map.set(p.lessonId, p);
    return map;
  }, [liveProgress]);

  const completedInSubject = currentLessons.filter((l) => {
    const p = progressMap.get(l.id);
    if (!p) return false;
    if (p.status === 'completed') return true;
    if (studentOnly) {
      return Boolean(p.theoryCompleted || p.assignmentSubmitted || typeof p.score === 'number');
    }
    return Boolean(p.theoryCompleted);
  }).length;
  const pct = currentLessons.length > 0 ? Math.round((completedInSubject / currentLessons.length) * 100) : 0;

  const chapterMap = useMemo(() => {
    const map = new Map<string, Chapter>();
    for (const ch of chapters) map.set(ch.id, ch);
    return map;
  }, [chapters]);

  const classifiedLessons = useMemo(
    () =>
      currentLessons
        .map((l) => ({
          lesson: l,
          track: classifyLessonTrack(l, chapterMap.get(l.chapterId)),
        }))
        .sort((a, b) => {
          const trackA = a.track.trackId === 'ai_explorer' ? 1 : 2;
          const trackB = b.track.trackId === 'ai_explorer' ? 1 : 2;
          if (trackA !== trackB) return trackA - trackB;
          // Within AI Explorer keep Basic Introduction -> AI Tools in Admin day order.
          // Within AI Creator keep exact Admin day-wise order directly after AI Explorer/AI Tools.
          if (trackA === 1 && a.track.stageOrder !== b.track.stageOrder) {
            return a.track.stageOrder - b.track.stageOrder;
          }
          return a.lesson.dayNumber - b.lesson.dayNumber || a.lesson.title.localeCompare(b.lesson.title);
        }),
    [currentLessons, chapterMap]
  );

  const orderedLessons = useMemo(() => classifiedLessons.map((x) => x.lesson), [classifiedLessons]);
  const assignmentScoreStats = useMemo(
    () => computeStudentAssignmentScoreStats(liveProgress),
    [liveProgress]
  );

  // Automatically check & save scores for a student's own submitted assignments whenever they open their portal.
  // Runs across ALL liveProgress entries under the student's own account so scores persist cross-device immediately.
  const [autoSyncStatus, setAutoSyncStatus] = useState<{
    running: boolean;
    done: number;
    total: number;
  }>({ running: false, done: 0, total: 0 });
  const autoSyncAttemptedRef = useRef<Set<string>>(new Set());
  const autoSyncRunningRef = useRef(false);

  useEffect(() => {
    if (autoSyncRunningRef.current || liveProgress.length === 0 || lessons.length === 0) return;

    const candidates = liveProgress.filter((p) => {
      if (isStaff && p.studentId !== profile.uid) return false;
      const lesson = lessons.find((l) => l.id === p.lessonId);
      if (!lesson) return false;
      const hasResp = Object.entries(p.assignmentResponses || {}).some(
        ([k, v]) => !k.startsWith('_') && String(v || '').trim().length > 0
      );
      if (!p.assignmentSubmitted && !hasResp) return false;
      const existingCheck = parseAutoCheckResult(p.assignmentResponses);
      if (existingCheck) return false;
      const attemptKey = `${p.lessonId}_${Object.entries(p.assignmentResponses || {})
        .filter(([k]) => !k.startsWith('_'))
        .map(([k, v]) => `${k}:${v}`)
        .join('|')}`;
      return !autoSyncAttemptedRef.current.has(attemptKey);
    });

    if (candidates.length === 0) return;

    let cancelled = false;
    autoSyncRunningRef.current = true;
    setAutoSyncStatus({ running: true, done: 0, total: candidates.length });

    void (async () => {
      let updatedCount = 0;
      try {
        for (let i = 0; i < candidates.length; i += 1) {
          if (cancelled) break;
          const p = candidates[i];
          const l = lessons.find((item) => item.id === p.lessonId);
          if (!l) continue;

          const attemptKey = `${l.id}_${Object.entries(p.assignmentResponses || {})
            .filter(([k]) => !k.startsWith('_'))
            .map(([k, v]) => `${k}:${v}`)
            .join('|')}`;
          autoSyncAttemptedRef.current.add(attemptKey);

          setAutoSyncStatus({ running: true, done: i, total: candidates.length });
          const assignmentDoc = await fetchAssignment(l.id).catch(() => null);
          if (!assignmentDoc || cancelled) continue;

          const savedStd = p.assignmentResponses?._std;
          const targetBand =
            savedStd === 'senior' || savedStd === 'junior' ? savedStd : studentBand;
          const resolved = resolveAssignmentForBand(assignmentDoc, null, targetBand);
          const items = collectAssignmentCheckItems(
            resolved.assignment,
            p.assignmentResponses,
            targetBand,
            !isStaff
          );
          if (!hasAnyWrittenAnswer(items)) continue;

          const signature = computeResponseSignature(targetBand, items);
          const existingCheck = parseAutoCheckResult(p.assignmentResponses);
          if (existingCheck && existingCheck.signature === signature) continue;

          try {
            const { evaluation } = await apiCheckAssignment({
              className: studentClassLabel,
              subjectName: 'AI Courses',
              band: targetBand,
              lesson: {
                title: l.title,
                subtopic: l.subtopic,
                definition: l.definition,
                simplerExplanation: l.simplerExplanation,
                detailedExplanation: l.detailedExplanation,
                takeaways: l.takeaways,
              },
              items,
            });
            if (cancelled) break;

            const finalResult: AssignmentAutoCheckResult = {
              ...evaluation,
              signature,
            };
            const nextResponses: Record<string, string> = {
              ...(p.assignmentResponses || {}),
              _std: targetBand,
              [AUTO_CHECK_META_KEY]: serializeAutoCheckResult(finalResult),
            };
            // Reflect immediately in local state so scores show right away in Progress & Assignments
            setLiveProgress((prev) =>
              prev.map((row) =>
                row.id === p.id
                  ? { ...row, assignmentSubmitted: true, assignmentResponses: nextResponses }
                  : row
              )
            );
            await upsertStudentProgress({
              studentId: profile.uid,
              lesson: l,
              existing: p,
              patch: {
                assignmentSubmitted: true,
                assignmentResponses: nextResponses,
              },
            });
            autoSyncAttemptedRef.current.add(`${l.id}_${signature}`);
            updatedCount += 1;
          } catch {
            // Leave silent so student can still open the assignment and retry cleanly
          }
        }
        if (updatedCount > 0 && !cancelled) {
          onRefreshProgressRef.current();
        }
      } finally {
        autoSyncRunningRef.current = false;
        if (!cancelled) {
          setAutoSyncStatus({ running: false, done: candidates.length, total: candidates.length });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isStaff, liveProgress, lessons, studentBand, studentClassLabel, profile.uid]);

  const explorerItems = classifiedLessons.filter((x) => x.track.trackId === 'ai_explorer');
  const creatorItems = classifiedLessons.filter((x) => x.track.trackId === 'ai_creator');
  const isTrackItemDone = (l: Lesson) => {
    const p = progressMap.get(l.id);
    if (getLessonTeachingStatus(l) === 'completed') return true;
    if (!p) return false;
    return Boolean(p.status === 'completed' || p.theoryCompleted || p.assignmentSubmitted || typeof p.score === 'number');
  };
  const explorerDoneCount = explorerItems.filter((x) => isTrackItemDone(x.lesson)).length;
  const explorerPct = explorerItems.length > 0 ? Math.round((explorerDoneCount / explorerItems.length) * 100) : 0;
  const explorerFinished = explorerItems.length > 0 && explorerDoneCount === explorerItems.length;
  const creatorDoneCount = creatorItems.filter((x) => isTrackItemDone(x.lesson)).length;
  const creatorPct = creatorItems.length > 0 ? Math.round((creatorDoneCount / creatorItems.length) * 100) : 0;

  const todayLesson =
    explorerItems.find((x) => !isTrackItemDone(x.lesson))?.lesson ||
    creatorItems.find((x) => !isTrackItemDone(x.lesson))?.lesson ||
    orderedLessons[0] ||
    null;

  const globalSearchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return publishedLessons.filter((l) => {
      const cls = classes.find((c) => c.id === l.classId)?.className || '';
      const sub = subjects.find((s) => s.id === l.subjectId)?.subjectName || '';
      return [l.title, l.chapterName, l.topicName, l.subtopic, l.definition, cls, sub]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [searchQuery, publishedLessons, classes, subjects]);

  const openLesson = (lessonId: string, tab?: LessonViewerTab) => {
    const target = lessons.find((l) => l.id === lessonId);
    const defaultTab: LessonViewerTab = studentOnly
      ? target && hasLessonNotes(target)
        ? 'theory'
        : 'ppt'
      : 'all';
    setActiveLessonTab(sanitizeTab(tab || defaultTab));
    setActiveLessonId(lessonId);
  };

  const handleSaveClass = async (classId: string) => {
    setSelectedClassId(classId);
    try {
      await updateUserProfile(profile.uid, { classId });
      onProfileUpdated({ classId });
    } catch {
      // ignore non-blocking preference save failure
    }
  };

  const handleProfileSave = async () => {
    setSavingProfile(true);
    setProfileSaved(false);
    setProfileError(null);
    const trimmed = displayName.trim() || profile.name;
    try {
      await updateUserProfile(profile.uid, { name: trimmed, classId: effectiveClassId });
      onProfileUpdated({ name: trimmed, classId: effectiveClassId });
      setProfileSaved(true);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not save your profile right now.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDownloadPdf = async (lesson: Lesson) => {
    setDownloadError(null);
    setDownloadingId(`pdf_${lesson.id}`);
    try {
      const cls = classes.find((c) => c.id === lesson.classId)?.className || 'Class 4';
      const sub = subjects.find((s) => s.id === lesson.subjectId)?.subjectName || 'AI';
      await downloadTheoryPdf(lesson, cls, sub);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Could not download Theory PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadPptx = async (lesson: Lesson) => {
    setDownloadError(null);
    setDownloadingId(`ppt_${lesson.id}`);
    try {
      const cls = classes.find((c) => c.id === lesson.classId)?.className || 'Class 4';
      const sub = subjects.find((s) => s.id === lesson.subjectId)?.subjectName || 'AI';
      const ppt = await fetchPptContent(lesson.id);
      if (!ppt || !ppt.slides?.length) {
        setDownloadError(`PPT slides are not prepared for Day ${lesson.dayNumber} yet.`);
        return;
      }
      await downloadPptxDeck(lesson, ppt, cls, sub);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Could not download PPTX deck.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadQuiz = async (lesson: Lesson, withAnswers: boolean) => {
    setDownloadError(null);
    const allowAnswers = Boolean(withAnswers && showStaffActions);
    setDownloadingId(`${allowAnswers ? 'quizqa' : 'quizq'}_${lesson.id}`);
    try {
      const qInfo = getStudentQuizInfo(lesson);
      if (!qInfo.totalCount) {
        setDownloadError(`Quiz questions are not prepared for Day ${lesson.dayNumber} yet.`);
        return;
      }
      const displayCls = isStaff ? activeViewClassLabel : studentClassLabel;
      const sub = subjects.find((s) => s.id === lesson.subjectId)?.subjectName || 'AI';
      const levelFilter: 'all' | 'basic' | 'advanced' = showStaffActions ? 'all' : qInfo.level;
      await downloadQuizPdf(lesson, displayCls, sub, allowAnswers, levelFilter);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Could not download Quiz PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadAssignment = async (lesson: Lesson, withAnswers: boolean) => {
    setDownloadError(null);
    const allowAnswers = Boolean(withAnswers && showStaffActions);
    setDownloadingId(`${allowAnswers ? 'assignqa' : 'assignq'}_${lesson.id}`);
    try {
      const cls = classes.find((c) => c.id === lesson.classId)?.className || 'Class 4';
      const sub = subjects.find((s) => s.id === lesson.subjectId)?.subjectName || 'AI';
      const [rawAssignment, rawAnswerKey] = await Promise.all([
        fetchAssignment(lesson.id),
        allowAnswers ? fetchAnswerKey(lesson.id).catch(() => null) : Promise.resolve(null),
      ]);
      if (!rawAssignment) {
        setDownloadError(`Assignment is not prepared for Day ${lesson.dayNumber} yet.`);
        return;
      }
      const targetBand = studentOnly ? studentBand : getAssignmentBandForClass(cls);
      const resolved = resolveAssignmentForBand(rawAssignment, allowAnswers ? rawAnswerKey : null, targetBand);
      if (allowAnswers && !resolved.answerKey) {
        setDownloadError(`Answer key is not available for Day ${lesson.dayNumber} yet.`);
        return;
      }
      const displayCls = isStaff ? activeViewClassLabel : studentClassLabel;
      await downloadAssignmentPdf(
        lesson,
        resolved.assignment,
        displayCls,
        sub,
        allowAnswers ? resolved.answerKey : null,
        allowAnswers,
        resolved.bandLabel,
        resolved.bandSlug
      );
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Could not download Assignment PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadBundle = async (lesson: Lesson) => {
    setDownloadError(null);
    setDownloadingId(`zip_${lesson.id}`);
    try {
      const cls = classes.find((c) => c.id === lesson.classId)?.className || 'Class 4';
      const sub = subjects.find((s) => s.id === lesson.subjectId)?.subjectName || 'AI';
      const [ppt, assignment, video, answerKey] = await Promise.all([
        fetchPptContent(lesson.id).catch(() => null),
        fetchAssignment(lesson.id).catch(() => null),
        fetchVideoContent(lesson.id).catch(() => null),
        showStaffActions ? fetchAnswerKey(lesson.id).catch(() => null) : Promise.resolve(null),
      ]);
      await downloadLessonZip({
        lesson,
        className: cls,
        subjectName: sub,
        ppt,
        assignment,
        answerKey: showStaffActions ? answerKey : null,
        video,
        includeQuizAnswers: showStaffActions,
      });
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Could not download complete lesson ZIP.');
    } finally {
      setDownloadingId(null);
    }
  };

  // Active lesson view overrides tabs
  const activeLesson = activeLessonId ? publishedLessons.find((l) => l.id === activeLessonId) : null;
  if (activeLesson) {
    const clsLabel = classes.find((c) => c.id === activeLesson.classId)?.className || 'Class 4';
    const subLabel = subjects.find((s) => s.id === activeLesson.subjectId)?.subjectName || 'AI';
    return (
      <LessonViewer
        lesson={activeLesson}
        classNameLabel={isStaff ? activeViewClassLabel : studentClassLabel}
        subjectNameLabel={subLabel}
        chapterLessons={currentLessons.filter((l) => l.chapterId === activeLesson.chapterId)}
        allSubjectLessons={orderedLessons}
        onSelectLesson={(lessonId, nextTab) => openLesson(lessonId, nextTab)}
        actorName={profile.name}
        totalDaysInSubject={currentLessons.length || 1}
        completedDaysCount={completedInSubject}
        progress={progressMap.get(activeLesson.id) || null}
        studentId={profile.uid}
        isStaff={isStaff}
        studentOnly={studentOnly}
        studentStdLabel={isStaff ? activeViewClassLabel : studentClassLabel}
        initialTab={sanitizeTab(activeLessonTab)}
        onTabChange={(next) => setActiveLessonTab(sanitizeTab(next))}
        onBack={() => setActiveLessonId(null)}
        onProgressUpdated={onRefreshProgress}
      />
    );
  }

  // Global search results overlay inside main canvas
  if (searchQuery.trim().length > 0) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Search className="w-4 h-4" />
          Showing {globalSearchMatches.length} lesson{globalSearchMatches.length === 1 ? '' : 's'} for “{searchQuery}”
        </div>
        {globalSearchMatches.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            No published lessons matched your search. Try searching for a topic like “AI”, “Machine Learning”, or “Pattern”.
          </div>
        ) : (
          <div className="grid gap-3">
            {globalSearchMatches.map((l) => {
              const cls = classes.find((c) => c.id === l.classId)?.className || '';
              const sub = subjects.find((s) => s.id === l.subjectId)?.subjectName || '';
              return (
                <button
                  key={l.id}
                  onClick={() => openLesson(l.id)}
                  className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0284C7] transition-colors cursor-pointer flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-xs text-slate-500 mb-1">
                      {cls} → {sub} → {l.chapterName || 'Chapter'} → Day {l.dayNumber}
                    </div>
                    <div className="font-display font-bold text-[#0B1B4A]">{l.title}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#0284C7] shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const selectedClassName = allClasses.find((c) => c.id === effectiveClassId)?.className || 'Class 4';
  const selectedSubjectName = classSubjects.find((s) => s.id === effectiveSubjectId)?.subjectName || (usingSharedCurriculum ? 'AI Courses (Shared)' : 'No subject yet');

  return (
    <div className="space-y-6">
      {/* Staff-only Student Selector so Student View mirrors a particular student's live attendance */}
      {isStaff && sortedPreviewStudents.length > 0 && activeNav !== 'profile' && (
        <div className="bg-sky-50/70 border border-sky-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-bold text-[#0B1B4A]">Student View:</span>
            <select
              value={activeAttendanceStudent.uid}
              onChange={(e) => setPreviewStudentUid(e.target.value)}
              aria-label="Select student to view attendance"
              className="px-3 py-1.5 text-xs font-semibold border border-sky-300 rounded-lg bg-white text-[#0B1B4A]"
            >
              {sortedPreviewStudents.map((s) => {
                const d = previewDirectory.find((entry) => entry.uid === s.uid);
                const cls =
                  allClasses.find((c) => c.id === (d?.classId || s.classId))?.className || '';
                const count = allAttendanceRecords
                  ? allAttendanceRecords.filter((r) => r.studentId === s.uid).length
                  : 0;
                return (
                  <option key={s.uid} value={s.uid}>
                    {d?.registerNumber ? `${d.registerNumber} — ` : ''}
                    {s.name}
                    {cls ? ` (${cls})` : ''}
                    {allAttendanceRecords ? ` · ${count} day${count === 1 ? '' : 's'}` : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <span className="text-[11px] font-medium text-[#0284C7]">
            Live attendance synced from Admin Panel
            {attendanceUpdatedAt ? ` · Updated ${attendanceUpdatedAt}` : ''}
          </span>
        </div>
      )}

      {/* Persistent Class & Subject Selector */}
      {activeNav !== 'profile' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {isStaff ? (
              <>
                <label className="text-xs font-medium text-slate-500">Preview Standard</label>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {allClasses.map((cls) => (
                    <button
                      key={cls.id}
                      onClick={() => void handleSaveClass(cls.id)}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        effectiveClassId === cls.id
                          ? 'bg-white text-[#0B1B4A] shadow-sm'
                          : 'text-slate-600 hover:text-[#0B1B4A]'
                      }`}
                    >
                      {cls.className}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Your Standard:</span>
                <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-[#0B1B4A] text-white">
                  {studentClassLabel}
                </span>
                <span
                  className={`px-2 py-1 text-[11px] font-bold rounded-lg border ${
                    studentBand === 'junior'
                      ? 'bg-sky-50 text-[#0284C7] border-sky-200'
                      : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  }`}
                >
                  {studentBandLabel}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="subject-select" className="text-xs font-medium text-slate-500">
              Subject
            </label>
            <select
              id="subject-select"
              value={effectiveSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0B1B4A] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30"
            >
              {classSubjects.length === 0 ? (
                <option value="">{usingSharedCurriculum ? 'AI Courses (Shared)' : 'No subjects available'}</option>
              ) : (
                classSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.subjectName}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      )}

      {/* STUDENT DASHBOARD */}
      {activeNav === 'dashboard' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200/80 rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src="/assets/aistudio/skillx_junior_aa8762b5.png"
                alt="nattonskillxjunior"
                referrerPolicy="no-referrer"
                className="h-12 sm:h-14 w-auto object-contain shrink-0"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-bold tracking-wide text-[#0284C7]">
                  nattonskillxjunior
                </div>
                <div className="font-display text-base sm:text-lg font-bold text-[#0B1B4A] truncate">
                  Welcome, {profile.name}
                </div>
              </div>
            </div>
            {(studentDirEntry?.registerNumber || studentDirEntry?.schoolName) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                {studentDirEntry?.registerNumber && (
                  <span>
                    Reg. No.: <strong className="font-mono text-[#0284C7]">{studentDirEntry.registerNumber}</strong>
                  </span>
                )}
                {studentDirEntry?.schoolName && (
                  <span className="truncate max-w-[220px]">
                    School: <strong className="text-[#0B1B4A]">{studentDirEntry.schoolName}</strong>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="grid lg:grid-cols-12 gap-6 items-stretch">
            {/* My Learning Progress Card */}
            <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-2xl overflow-hidden flex flex-col justify-between">
              <div className="h-1 w-full bg-[#00A8E8]" />
              <div className="p-6 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
                    <LayoutDashboard className="w-3.5 h-3.5 text-[#00A8E8]" />
                    My Learning
                  </div>
                  <h1 className="font-display text-2xl font-bold text-[#0B1B4A]">
                    {selectedClassName}
                  </h1>
                  <p className="text-sm text-slate-600 mt-0.5">{selectedSubjectName}</p>
                  {(studentDirEntry?.registerNumber || studentDirEntry?.schoolName) && (
                    <div className="mt-3 pt-3 border-t border-slate-100 space-y-1 text-xs">
                      {studentDirEntry?.registerNumber && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500">Register No.</span>
                          <span className="font-mono font-bold text-[#0284C7]">
                            {studentDirEntry.registerNumber}
                          </span>
                        </div>
                      )}
                      {studentDirEntry?.schoolName && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 shrink-0">School</span>
                          <span className="font-medium text-[#0B1B4A] truncate">
                            {studentDirEntry.schoolName}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-8">
                  <div className="flex items-baseline justify-between mb-2">
                    <span className="text-xs text-slate-500">Overall Course Progress</span>
                    <span className="font-display text-3xl font-bold text-[#0B1B4A] tabular-nums">{pct}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-[#EEF4FB] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#7CB518] rounded-full transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500 mt-3 tabular-nums">
                    <span>{completedInSubject} / {currentLessons.length} days completed</span>
                    <span>{liveProgress.filter((p) => p.bookmarked).length} bookmarked</span>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">Assignment Score</span>
                    {assignmentScoreStats.avgScorePercent !== null ? (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border font-mono font-bold tabular-nums ${getAssignmentScoreBadgeClass(
                          assignmentScoreStats.avgScorePercent
                        )}`}
                      >
                        {assignmentScoreStats.avgScorePercent}% avg · {assignmentScoreStats.checkedCount} checked
                      </span>
                    ) : assignmentScoreStats.submittedCount > 0 ? (
                      <span className="text-amber-700 font-medium">
                        {assignmentScoreStats.submittedCount} submitted · Pending check
                      </span>
                    ) : (
                      <span className="text-slate-400">No scores yet</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Today's Lesson Hero Card */}
            <div className="lg:col-span-7 bg-[#0B1B4A] text-white rounded-2xl overflow-hidden flex flex-col justify-between">
              <div className="h-1.5 w-full flex shrink-0">
                <div className="flex-1 bg-[#00A8E8]" />
                <div className="flex-1 bg-[#F15A29]" />
                <div className="flex-1 bg-[#7CB518]" />
                <div className="flex-1 bg-[#FBB03B]" />
              </div>
              <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between">
                {todayLesson ? (
                  <>
                    <div>
                      <div className="text-xs text-[#7DD3FC] font-medium mb-2 tabular-nums">
                        Today’s Lesson · Day {todayLesson.dayNumber} ({getLessonWeekendLabel(todayLesson)}) · {todayLesson.chapterName || 'Chapter'}
                        {todayLesson.scheduledDate ? ` · ${todayLesson.scheduledDate}` : ''}
                      </div>
                      <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight mb-3">
                        {todayLesson.title}
                      </h2>
                      <p className="text-sm text-slate-200 leading-relaxed max-w-xl">
                        {studentOnly
                          ? todayLesson.hook ||
                            todayLesson.learningObjective ||
                            'Access your Lesson Notes, PPT slides, Quick Quiz, and Daily Assignment for today’s topic.'
                          : todayLesson.hook || todayLesson.learningObjective || 'Start today’s story-first lesson to learn with real-world examples.'}
                      </p>
                    </div>
                    <div className="mt-8 flex flex-wrap items-center gap-3">
                      {!studentOnly ? (
                        <>
                          <button
                            onClick={() => openLesson(todayLesson.id, 'all')}
                            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#00A8E8] text-[#06102E] text-sm font-semibold rounded-lg hover:bg-sky-300 transition-colors cursor-pointer"
                          >
                            <BookOpen className="w-4 h-4" />
                            Start Lesson
                          </button>
                          <button
                            onClick={() => openLesson(todayLesson.id, 'ppt')}
                            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 text-white text-sm font-medium rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
                          >
                            <Presentation className="w-4 h-4" />
                            View PPT
                          </button>
                          <button
                            onClick={() => openLesson(todayLesson.id, 'assignment')}
                            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 text-white text-sm font-medium rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
                          >
                            <ClipboardCheck className="w-4 h-4" />
                            View Assignment
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => openLesson(todayLesson.id, hasLessonNotes(todayLesson) ? 'theory' : 'ppt')}
                            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#00A8E8] text-[#06102E] text-sm font-semibold rounded-lg hover:bg-sky-300 transition-colors cursor-pointer"
                          >
                            <BookOpen className="w-4 h-4" />
                            {hasLessonNotes(todayLesson) ? 'Read Notes' : 'Open Lesson'}
                          </button>
                          <button
                            onClick={() => openLesson(todayLesson.id, 'ppt')}
                            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 text-white text-sm font-medium rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
                          >
                            <Presentation className="w-4 h-4" />
                            View PPT
                          </button>
                          <button
                            onClick={() => openLesson(todayLesson.id, 'quiz')}
                            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 text-white text-sm font-medium rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
                          >
                            <ListChecks className="w-4 h-4" />
                            Take Quiz
                          </button>
                          <button
                            onClick={() => openLesson(todayLesson.id, 'assignment')}
                            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 text-white text-sm font-medium rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
                          >
                            <ClipboardCheck className="w-4 h-4" />
                            View Assignment
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="py-8">
                    <GraduationCap className="w-8 h-8 text-sky-300 mb-3" />
                    <h2 className="font-display text-2xl font-bold mb-2">No published lessons yet</h2>
                    <p className="text-sm text-slate-300 max-w-md">
                      {isStaff
                        ? 'Open the Admin Panel to seed starter Classes 4–9 or upload a syllabus to generate daily lessons.'
                        : 'Your teacher is preparing lessons for this class and subject. Check another class or check back soon.'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* What We Taught — Saturday & Sunday Classes (Synced Live from Admin Panel) */}
          {currentLessons.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                    What We Taught · Saturday &amp; Sunday Classes
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Day-wise syllabus synced automatically from Admin Panel showing covered and upcoming topics.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-emerald-700">
                    {currentLessons.filter((l) => getEffectiveTeachingStatus(l) === 'completed').length} / {currentLessons.length} Covered
                  </span>
                  {isStaff && (
                    <a
                      href={buildAllCoveredTopicsWhatsAppUrl(currentLessons, studentClassLabel)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#16A34A] text-white text-[11px] font-semibold rounded-lg hover:bg-emerald-700"
                      title={`Share to ${OFFICIAL_BATCH_GROUP_NAME} (+91 ${OFFICIAL_TEACHER_PHONE})`}
                    >
                      Send to {OFFICIAL_BATCH_GROUP_NAME}
                    </a>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
                {(
                  [
                    { label: 'Saturday Classes', accent: '#0284C7', items: saturdayLessons },
                    { label: 'Sunday Classes', accent: '#F15A29', items: sundayLessons },
                  ] as const
                ).map((bucket) => (
                  <div key={bucket.label} className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-[#0B1B4A]" style={{ color: bucket.accent }}>
                        {bucket.label}
                      </h3>
                      <span className="text-[11px] font-medium text-slate-500">
                        {bucket.items.filter((x) => getEffectiveTeachingStatus(x) === 'completed').length} / {bucket.items.length} covered
                      </span>
                    </div>
                    {bucket.items.length === 0 ? (
                      <div className="text-xs text-slate-400 py-3">No {bucket.label.toLowerCase()} scheduled yet.</div>
                    ) : (
                      <div className="space-y-2.5">
                        {bucket.items.slice(0, 6).map((l) => {
                          const covered = getEffectiveTeachingStatus(l) === 'completed';
                          return (
                            <div
                              key={l.id}
                              className={`p-3 rounded-xl border transition-colors ${
                                covered ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50/70 border-slate-200'
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => openLesson(l.id, hasLessonNotes(l) ? 'theory' : 'ppt')}
                                  className="text-left cursor-pointer"
                                >
                                  <div className="text-[11px] font-mono font-semibold text-slate-500">
                                    Day {l.dayNumber}
                                    {l.scheduledDate ? ` · ${l.scheduledDate}` : ''}
                                  </div>
                                  <div className="text-xs sm:text-sm font-bold text-[#0B1B4A] hover:underline">
                                    {l.title}
                                  </div>
                                </button>
                                {isStaff ? (
                                  <select
                                    value={covered ? 'completed' : 'on_process'}
                                    disabled={updatingCoverageId === l.id}
                                    onChange={(e) =>
                                      void handleToggleTopicCoverage(
                                        l,
                                        e.target.value as TeachingProgressStatus
                                      )
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-semibold border rounded-md cursor-pointer ${
                                      covered
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                        : 'bg-amber-50 border-amber-300 text-amber-800'
                                    }`}
                                  >
                                    <option value="on_process">Not Covered</option>
                                    <option value="completed">Covered ✓</option>
                                  </select>
                                ) : (
                                  <span
                                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                                      covered
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {covered ? 'Covered ✓' : 'Not Covered'}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 mt-2">
                                <button
                                  type="button"
                                  onClick={() => openLesson(l.id, hasLessonNotes(l) ? 'theory' : 'ppt')}
                                  className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                                >
                                  Notes
                                </button>
                                <span className="text-slate-300">·</span>
                                <button
                                  type="button"
                                  onClick={() => openLesson(l.id, 'assignment')}
                                  className="text-[11px] font-semibold text-[#0B1B4A] hover:underline cursor-pointer"
                                >
                                  Assignment
                                </button>
                                <span className="text-slate-300">·</span>
                                <button
                                  type="button"
                                  onClick={() => openLesson(l.id, 'video')}
                                  className="text-[11px] font-semibold text-[#F15A29] hover:underline cursor-pointer"
                                >
                                  30s Video
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Weekend Attendance (Saturday & Sunday) — synced live from Admin Panel */}
          {latestWeekend && (() => {
            const latestWaMsg = buildWeekendAttendanceWhatsAppMessage({
              studentName: activeAttendanceStudent.name,
              registerNumber: activeAttendanceDir?.registerNumber || undefined,
              schoolName: activeAttendanceDir?.schoolName || undefined,
              className: activeAttendanceClassLabel,
              saturdayDate: latestWeekend.saturdayDate,
              sundayDate: latestWeekend.sundayDate,
              saturdayStatus: latestWeekend.saturdayRecord?.status || null,
              sundayStatus: latestWeekend.sundayRecord?.status || null,
              saturdayNote: latestWeekend.saturdayRecord?.note || undefined,
              sundayNote: latestWeekend.sundayRecord?.note || undefined,
            });
            const latestWaHref = buildWhatsAppHref(latestWaMsg, activeAttendanceDir?.phone);
            return (
              <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
                <div className="h-1 w-full bg-[#7CB518]" />
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#65A30D] mb-0.5">
                        <CalendarCheck2 className="w-4 h-4" />
                        Weekend Class Attendance · {latestWeekend.label}
                        {isStaff && activeAttendanceStudent.uid !== profile.uid
                          ? ` · ${activeAttendanceStudent.name}`
                          : ''}
                      </div>
                      <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                        Saturday &amp; Sunday Status
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-600 tabular-nums mr-1">
                        Rate: {overallAttendancePct !== null ? `${overallAttendancePct}%` : '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void refreshAttendanceNow()}
                        disabled={refreshingAttendance}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 bg-white rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingAttendance ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                      <a
                        href={latestWaHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp Parent
                      </a>
                      <button
                        type="button"
                        onClick={() => onChangeNav('attendance')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer px-1"
                      >
                        All Weeks
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className={`rounded-xl border p-4 flex items-center justify-between gap-3 ${getAttendanceBadgeClass(latestWeekend.saturdayRecord?.status)}`}>
                      <div>
                        <div className="text-xs font-semibold opacity-80">Saturday Class</div>
                        <div className="font-mono text-xs mt-0.5">{formatReadableDate(latestWeekend.saturdayDate)}</div>
                        {latestWeekend.saturdayRecord?.note && (
                          <div className="text-[11px] mt-1 opacity-85">{latestWeekend.saturdayRecord.note}</div>
                        )}
                      </div>
                      <div className="text-sm font-bold text-right">
                        {formatAttendanceStatus(latestWeekend.saturdayRecord?.status)}
                      </div>
                    </div>

                    <div className={`rounded-xl border p-4 flex items-center justify-between gap-3 ${getAttendanceBadgeClass(latestWeekend.sundayRecord?.status)}`}>
                      <div>
                        <div className="text-xs font-semibold opacity-80">Sunday Class</div>
                        <div className="font-mono text-xs mt-0.5">{formatReadableDate(latestWeekend.sundayDate)}</div>
                        {latestWeekend.sundayRecord?.note && (
                          <div className="text-[11px] mt-1 opacity-85">{latestWeekend.sundayRecord.note}</div>
                        )}
                      </div>
                      <div className="text-sm font-bold text-right">
                        {formatAttendanceStatus(latestWeekend.sundayRecord?.status)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Weekend Study Plan: Saturday Homework (and Sunday Pre-Class Reading for staff/full access) */}
          {todayLesson && (() => {
            const satLesson = findPairedSaturdayLesson(todayLesson, currentLessons);
            const sunLesson = !studentOnly ? findPairedSundayLesson(todayLesson, currentLessons) : null;
            if (!satLesson && !sunLesson) return null;
            const satHw = satLesson ? buildSaturdayHomework(satLesson) : [];
            const sunPrep = sunLesson ? buildSundayPreRead(sunLesson) : null;
            return (
              <div className={`grid gap-6 items-stretch ${sunPrep ? 'lg:grid-cols-2' : 'lg:grid-cols-1'}`}>
                {satLesson && (
                  <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden flex flex-col justify-between">
                    <div className="h-1 w-full bg-[#F15A29]" />
                    <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#F15A29] mb-1">
                          <CalendarCheck2 className="w-4 h-4" />
                          Saturday Homework · Day {satLesson.dayNumber}
                        </div>
                        <h3 className="font-display text-lg font-bold text-[#0B1B4A] mb-2">
                          Practice: {satLesson.title}
                        </h3>
                        <ul className="space-y-2 text-sm text-slate-700">
                          {satHw.slice(0, 3).map((item, idx) => (
                            <li key={item.id} className="flex items-start gap-2.5">
                              <span className="font-mono text-xs font-bold text-[#F15A29] mt-0.5 tabular-nums">
                                {idx + 1}.
                              </span>
                              <span>
                                <strong className="text-[#0B1B4A]">{item.label}:</strong> {item.detail}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <button
                        onClick={() => openLesson(satLesson.id, 'assignment')}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F15A29] hover:underline self-start cursor-pointer"
                      >
                        Open Saturday Assignment
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {sunPrep && (
                  <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden flex flex-col justify-between">
                    <div className="h-1 w-full bg-[#00A8E8]" />
                    <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#0284C7] mb-1">
                          <BookOpen className="w-4 h-4" />
                          Before Coming to Sunday’s Class · Day {sunPrep.lesson.dayNumber}
                        </div>
                        <h3 className="font-display text-lg font-bold text-[#0B1B4A] mb-2">
                          Pre-Read: {sunPrep.topicLabel}
                        </h3>
                        <p className="text-sm text-slate-700 leading-relaxed mb-3">
                          {sunPrep.teaser}
                        </p>
                        {sunPrep.keyTerms.length > 0 && (
                          <div className="text-xs text-slate-600 mb-2">
                            <strong className="text-[#0B1B4A]">Words to glance at:</strong>{' '}
                            {sunPrep.keyTerms.join(', ')}
                          </div>
                        )}
                        <div className="text-xs text-slate-600">
                          <strong className="text-[#0B1B4A]">Think before class:</strong>{' '}
                          {sunPrep.prepQuestions[0]}
                        </div>
                      </div>
                      <button
                        onClick={() => openLesson(sunPrep.lesson.id, 'all')}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0284C7] hover:underline self-start cursor-pointer"
                      >
                        Go Through Sunday’s Topic Now
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Course Overview — Ordered Track 1 (AI Explorer) → Track 2 (AI Creator) */}
          <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-[#0B1B4A] flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#00A8E8]" />
                  Course Overview — AI Explorer → AI Creator
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedClassName} · Finish <strong>AI Explorer</strong> (Intro &amp; AI Tools) first, then start <strong>AI Creator</strong> (Python &amp; Projects)
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChangeNav('curriculum')}
                className="text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer"
              >
                Full Roadmap
              </button>
            </div>

            <div className="p-4 sm:p-5 grid md:grid-cols-2 gap-4 bg-[#F8FBFF]">
              {/* Track 1: AI Explorer */}
              <div className="bg-white border border-sky-200 rounded-xl p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold text-[#0284C7] uppercase tracking-wider flex items-center gap-1">
                        <Compass className="w-3.5 h-3.5" />
                        Track 1 · Finish First
                      </div>
                      <h3 className="font-display text-base font-bold text-[#0B1B4A] mt-0.5">
                        AI Explorer
                      </h3>
                    </div>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded border shrink-0 ${
                        explorerFinished
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-sky-50 border-sky-200 text-[#0284C7]'
                      }`}
                    >
                      {explorerFinished ? 'Completed ✓' : `${explorerDoneCount}/${explorerItems.length || 10}`}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs text-slate-600">
                    <div className="flex items-center justify-between gap-2">
                      <span>1. Basic Introduction to AI</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {explorerItems.filter((x) => x.track.stageId === 'basic_intro').length || 4} days
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>2. Basic to Advanced AI Tools</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {explorerItems.filter((x) => x.track.stageId === 'ai_tools').length || 6} days
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-[#EEF4FB] rounded-full overflow-hidden">
                    <div className="h-full bg-[#0284C7] rounded-full transition-all" style={{ width: `${explorerPct}%` }} />
                  </div>
                </div>
                {explorerItems[0] ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {(() => {
                      const basicIntroItems = explorerItems.filter((x) => x.track.stageId === 'basic_intro');
                      const nextExp =
                        explorerItems.find((x) => !isTrackItemDone(x.lesson))?.lesson ||
                        basicIntroItems[0]?.lesson ||
                        explorerItems[0].lesson;
                      const expQuiz = getStudentQuizInfo(nextExp);
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() => openLesson(nextExp.id, hasLessonNotes(nextExp) ? 'theory' : 'ppt')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#0B1B4A] text-white rounded-md hover:bg-[#132866] cursor-pointer"
                          >
                            {hasLessonNotes(nextExp) ? 'Read Notes' : 'Open Day'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openLesson(nextExp.id, 'ppt')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold border border-slate-200 text-slate-700 bg-white rounded-md hover:bg-slate-50 cursor-pointer"
                          >
                            PPT
                          </button>
                          <button
                            type="button"
                            onClick={() => openLesson(nextExp.id, 'quiz')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold border border-amber-300 bg-amber-50 text-amber-900 rounded-md hover:bg-amber-100 cursor-pointer"
                            title={`Open ${expQuiz.shortLabel} for Day ${nextExp.dayNumber}`}
                          >
                            Quiz{expQuiz.count > 0 ? ` (${expQuiz.count})` : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => openLesson(nextExp.id, 'assignment')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold border border-slate-200 text-slate-700 bg-white rounded-md hover:bg-slate-50 cursor-pointer"
                            title={`Open ${studentBandShort} Assignment for Day ${nextExp.dayNumber}`}
                          >
                            Assignment
                          </button>
                        </>
                      );
                    })()}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onChangeNav('curriculum')}
                    className="self-start text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer"
                  >
                    Preview Track 1 Roadmap →
                  </button>
                )}
              </div>

              {/* Track 2: AI Creator */}
              <div className="bg-white border border-orange-200 rounded-xl p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold text-[#F15A29] uppercase tracking-wider flex items-center gap-1">
                        <Code2 className="w-3.5 h-3.5" />
                        Track 2 · Starts After Explorer
                      </div>
                      <h3 className="font-display text-base font-bold text-[#0B1B4A] mt-0.5">
                        AI Creator
                      </h3>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border shrink-0 ${
                        explorerFinished
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      {explorerFinished ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          {creatorDoneCount}/{creatorItems.length || 10}
                        </>
                      ) : (
                        <>
                          <Lock className="w-3 h-3" />
                          Locked
                        </>
                      )}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs text-slate-600">
                    <div className="flex items-center justify-between gap-2">
                      <span>3. Python Programming Foundations</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {creatorItems.filter((x) => x.track.stageId === 'python_foundations').length || 6} days
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>4. Python + AI Creator Projects</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {creatorItems.filter((x) => x.track.stageId === 'ai_creator_projects').length || 4} days
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-orange-50 rounded-full overflow-hidden">
                    <div className="h-full bg-[#F15A29] rounded-full transition-all" style={{ width: `${creatorPct}%` }} />
                  </div>
                </div>
                {explorerFinished && creatorItems[0] ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {(() => {
                      const nextCr = creatorItems.find((x) => !isTrackItemDone(x.lesson))?.lesson || creatorItems[0].lesson;
                      return (
                        <button
                          type="button"
                          onClick={() => openLesson(nextCr.id, hasLessonNotes(nextCr) ? 'theory' : 'ppt')}
                          className="px-3 py-1.5 text-[11px] font-semibold bg-[#F15A29] text-white rounded-md hover:bg-orange-600 cursor-pointer"
                        >
                          Continue AI Creator
                        </button>
                      );
                    })()}
                  </div>
                ) : (
                  <div className="text-[11px] text-amber-800 font-medium">
                    Complete all AI Explorer days first to unlock Python &amp; AI Creator.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Upcoming Lessons List */}
          <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#0B1B4A]">
                  Day-Wise Content ({selectedClassName} · {selectedSubjectName})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Ordered from Admin Panel: <strong>1. AI Explorer</strong> first → <strong>2. AI Creator</strong> after ({orderedLessons.length || 0} days)
                </p>
              </div>
              <button
                onClick={() => onChangeNav('curriculum')}
                className="text-xs font-medium text-[#0284C7] hover:underline cursor-pointer"
              >
                View Full Course
              </button>
            </div>
            {orderedLessons.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No lessons published for this selection yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {orderedLessons.map((l) => {
                  const p = progressMap.get(l.id);
                  const trackInfo = classifyLessonTrack(l, chapterMap.get(l.chapterId));
                  const qInfo = getStudentQuizInfo(l);
                  const stateLabel =
                    p?.status === 'completed'
                      ? 'Completed'
                      : p?.status === 'in_progress'
                        ? 'In Progress'
                        : 'Not Started';
                  return (
                    <button
                      key={l.id}
                      onClick={() => openLesson(l.id)}
                      className="w-full text-left px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <span className="font-mono text-xs font-medium text-[#0284C7] tabular-nums w-12 shrink-0">
                          Day {l.dayNumber}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                trackInfo.trackId === 'ai_creator'
                                  ? 'bg-orange-50 text-[#F15A29]'
                                  : 'bg-sky-50 text-[#0284C7]'
                              }`}
                            >
                              {trackInfo.trackLabel} · {trackInfo.stageLabel}
                            </span>
                            {qInfo.count > 0 && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                {qInfo.shortLabel} · {qInfo.count} Qs
                              </span>
                            )}
                          </div>
                          <div className="font-medium text-sm text-[#0B1B4A] truncate">{l.title}</div>
                          <div className="text-xs text-slate-500 truncate">
                            {l.chapterName}
                            {l.scheduledDate ? ` · ${l.scheduledDate}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 text-xs">
                        {(() => {
                          const ac = parseAutoCheckResult(p?.assignmentResponses);
                          if (ac) {
                            return (
                              <span
                                className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded border font-mono text-[11px] font-bold tabular-nums ${getAssignmentScoreBadgeClass(
                                  ac.scorePercent
                                )}`}
                              >
                                Score: {ac.scorePercent}% ({ac.correctCount}/{ac.totalQuestions})
                              </span>
                            );
                          }
                          return null;
                        })()}
                        {p?.bookmarked && <Bookmark className="w-3.5 h-3.5 text-amber-500" fill="currentColor" />}
                        <span
                          className={
                            p?.status === 'completed'
                              ? 'text-emerald-700 font-medium'
                              : p?.status === 'in_progress'
                                ? 'text-[#0284C7] font-medium'
                                : 'text-slate-500'
                          }
                        >
                          {stateLabel}
                        </span>
                        <ArrowRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* COURSE OVERVIEW (ORDERED: TRACK 1 AI EXPLORER -> TRACK 2 AI CREATOR) */}
      {activeNav === 'curriculum' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#0B1B4A]">
                Course Overview — {selectedClassName}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                {selectedSubjectName} · Ordered from Admin Panel: <strong>1. AI Explorer</strong> (Basic Introduction → AI Tools) completed first, then <strong>2. AI Creator</strong> starts in exact Admin day-wise order.
              </p>
            </div>
            <span className="text-xs font-mono text-[#0284C7] tabular-nums">
              {currentLessons.length > 0 ? `${currentLessons.length} Days · ${currentLessons.length * 2} hrs` : '20-Day Blueprint · 40 hrs'}
            </span>
          </div>

          {/* Two-Track Journey Banner */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-white border border-sky-200 rounded-2xl p-5 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold text-[#0284C7] uppercase tracking-wider flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5" />
                    Track 1 · Finish First
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0B1B4A] mt-0.5">AI Explorer</h2>
                  <p className="text-xs text-slate-600">Basic Introduction → Basic to Advanced AI Tools</p>
                </div>
                <span
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border shrink-0 ${
                    explorerFinished
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-sky-50 border-sky-200 text-[#0284C7]'
                  }`}
                >
                  {explorerFinished ? 'Completed ✓' : `${explorerDoneCount}/${explorerItems.length || 10} Done`}
                </span>
              </div>
              <div className="w-full h-2 bg-[#EEF4FB] rounded-full overflow-hidden">
                <div className="h-full bg-[#0284C7] rounded-full transition-all" style={{ width: `${explorerPct}%` }} />
              </div>
            </div>

            <div className="bg-white border border-orange-200 rounded-2xl p-5 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold text-[#F15A29] uppercase tracking-wider flex items-center gap-1.5">
                    <Code2 className="w-3.5 h-3.5" />
                    Track 2 · After AI Explorer
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0B1B4A] mt-0.5">AI Creator</h2>
                  <p className="text-xs text-slate-600">Python Foundations → Python + AI Projects</p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border shrink-0 ${
                    explorerFinished
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  {explorerFinished ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" />
                      Unlocked ({creatorDoneCount}/{creatorItems.length || 10})
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3" />
                      Complete Track 1 First
                    </>
                  )}
                </span>
              </div>
              <div className="w-full h-2 bg-orange-50 rounded-full overflow-hidden">
                <div className="h-full bg-[#F15A29] rounded-full transition-all" style={{ width: `${creatorPct}%` }} />
              </div>
            </div>
          </div>

          {currentLessons.length === 0 ? (
            /* Clean Roadmap Preview when no lessons published yet */
            <div className="space-y-6">
              {COURSE_TRACKS.map((track) => (
                <div key={track.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="h-1 w-full" style={{ backgroundColor: track.accentHex }} />
                  <div className="px-6 py-4 bg-[#F8FAFC] border-b border-slate-200">
                    <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: track.accentHex }}>
                      {track.badge}
                    </div>
                    <h2 className="font-display text-lg font-bold text-[#0B1B4A] mt-0.5">{track.name}</h2>
                    <p className="text-xs text-slate-500">{track.subtitle}</p>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {track.stages.map((stage) => {
                      const stageDays = AI_COURSE_ROADMAP_DAYS.filter((d) => d.stageId === stage.id);
                      return (
                        <div key={stage.id} className="p-5 space-y-3">
                          <div>
                            <div className="text-[11px] font-mono font-semibold text-slate-500">
                              Stage {stage.chapterNumber} · {stage.label}
                            </div>
                            <h3 className="font-display text-sm font-bold text-[#0B1B4A]">
                              {stage.chapterName}
                            </h3>
                          </div>
                          <div className="grid sm:grid-cols-2 gap-2.5">
                            {stageDays.map((d) => (
                              <div key={d.dayNumber} className="border border-slate-200 rounded-xl p-3.5 space-y-1 bg-[#FAFCFF]">
                                <div className="text-[11px] font-mono text-[#0284C7] font-semibold">
                                  Day {d.dayNumber} · 2 hrs
                                </div>
                                <div className="text-sm font-semibold text-[#0B1B4A]">{d.title}</div>
                                <div className="text-[11px] text-slate-500">
                                  <span className="text-[#0284C7] font-medium">H1:</span> {d.hour1Title} ·{' '}
                                  <span className="text-[#F15A29] font-medium">H2:</span> {d.hour2Title}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              {COURSE_TRACKS.map((track) => {
                const trackItems = classifiedLessons.filter((x) => x.track.trackId === track.id);
                if (trackItems.length === 0) return null;
                const isCreatorPending = track.id === 'ai_creator' && !explorerFinished;
                return (
                  <div key={track.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="h-1 w-full" style={{ backgroundColor: track.accentHex }} />
                    <div className="px-6 py-4 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: track.accentHex }}>
                          {track.badge}
                        </div>
                        <h2 className="font-display text-lg font-bold text-[#0B1B4A] mt-0.5">{track.name}</h2>
                        <p className="text-xs text-slate-500">
                          {track.id === 'ai_explorer'
                            ? 'Complete all days here first (Basic Introduction → AI Tools) in Admin day-wise order.'
                            : 'Starts directly after AI Explorer in exact Admin Panel day-wise order.'}
                        </p>
                      </div>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {trackItems.length} day{trackItems.length === 1 ? '' : 's'} · {trackItems.length * 2} hrs
                      </span>
                    </div>

                    {isCreatorPending && (
                      <div className="px-6 py-3 bg-amber-50/70 border-b border-amber-200/80 text-xs text-amber-900 flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        Complete all <strong>AI Explorer</strong> days first ({explorerItems.length - explorerDoneCount} remaining) before starting <strong>AI Creator</strong>.
                      </div>
                    )}

                    <div className="divide-y divide-slate-100">
                      {trackItems.map(({ lesson: l, track: trackInfo }) => {
                        const p = progressMap.get(l.id);
                        const tStatus = getLessonTeachingStatus(l);
                        const plan = getLessonSessionPlan(l);
                        const notesReady = hasLessonNotes(l);
                        const qInfo = getStudentQuizInfo(l);
                        const statusLabel =
                          tStatus === 'completed' || p?.status === 'completed'
                            ? 'Completed ✓'
                            : p?.assignmentSubmitted
                              ? 'Submitted ✓'
                              : p?.theoryCompleted
                                ? 'Notes done ✓'
                                : p?.pptViewed
                                  ? 'PPT viewed'
                                  : 'On-Process';
                        return (
                          <div key={l.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/60">
                            <div className="min-w-0 max-w-2xl space-y-1">
                              <div className="text-xs font-mono text-[#0284C7] tabular-nums flex flex-wrap items-center gap-2">
                                <span className="font-bold">Day {l.dayNumber} · 2 hrs</span>
                                <span
                                  className={`font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                    trackInfo.trackId === 'ai_creator'
                                      ? 'bg-orange-50 text-[#F15A29]'
                                      : 'bg-sky-50 text-[#0284C7]'
                                  }`}
                                >
                                  {trackInfo.stageLabel}
                                </span>
                                <span
                                  className={`font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                    tStatus === 'completed' || p?.status === 'completed'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {statusLabel}
                                </span>
                                {notesReady && (
                                  <span className="font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-[#0284C7] border border-sky-200">
                                    Notes Ready
                                  </span>
                                )}
                                {qInfo.count > 0 && (
                                  <span
                                    className={`font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                      qInfo.level === 'advanced'
                                        ? 'bg-orange-50 text-[#F15A29] border-orange-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    {qInfo.shortLabel} · {qInfo.count} Qs
                                  </span>
                                )}
                                {(() => {
                                  const ac = parseAutoCheckResult(p?.assignmentResponses);
                                  if (!ac) return null;
                                  return (
                                    <span
                                      className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${getAssignmentScoreBadgeClass(
                                        ac.scorePercent
                                      )}`}
                                    >
                                      Score: {ac.scorePercent}% ({ac.correctCount}/{ac.totalQuestions})
                                    </span>
                                  );
                                })()}
                              </div>
                              <div className="font-medium text-[#0B1B4A]">{l.title}</div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                                <Clock className="w-3 h-3 shrink-0 text-slate-400" />
                                <span className="truncate">
                                  <strong className="text-[#0284C7]">H1:</strong> {plan.hour1.title} ·{' '}
                                  <strong className="text-[#F15A29]">H2:</strong> {plan.hour2.title}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                onClick={() => openLesson(l.id, 'theory')}
                                className="px-3 py-1.5 text-xs font-medium bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer"
                              >
                                {notesReady ? 'Notes' : 'Lesson'}
                              </button>
                              {hasRealPracticalLab(l) && (
                                <button
                                  onClick={() => openLesson(l.id, 'practical')}
                                  className="px-3 py-1.5 text-xs font-medium border border-sky-200 text-[#0284C7] bg-sky-50 rounded-lg hover:bg-sky-100 cursor-pointer"
                                >
                                  Practical
                                </button>
                              )}
                              <button
                                onClick={() => openLesson(l.id, 'ppt')}
                                className="px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                              >
                                PPT
                              </button>
                              <button
                                onClick={() => openLesson(l.id, 'quiz')}
                                className="px-3 py-1.5 text-xs font-medium border border-amber-300 text-amber-900 bg-amber-50 rounded-lg hover:bg-amber-100 cursor-pointer"
                                title={`Open ${qInfo.shortLabel}`}
                              >
                                Quiz{qInfo.count > 0 ? ` (${qInfo.count})` : ''}
                              </button>
                              {(() => {
                                const ac = parseAutoCheckResult(p?.assignmentResponses);
                                return (
                                  <button
                                    onClick={() => openLesson(l.id, 'assignment')}
                                    className="px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                                    title={`Open ${studentBandShort} Assignment`}
                                  >
                                    Assignment{ac ? ` · ${ac.scorePercent}%` : ''}
                                  </button>
                                );
                              })()}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ASSIGNMENTS — Track 1 (AI Explorer) First → Track 2 (AI Creator) After, Admin Day-Wise Order */}
      {activeNav === 'assignments' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl px-6 py-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-bold text-[#0B1B4A]">Day-Wise Assignments</h1>
                <span
                  className={`px-2 py-0.5 text-[11px] font-bold rounded-md border ${
                    studentBand === 'junior'
                      ? 'bg-sky-50 text-[#0284C7] border-sky-200'
                      : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  }`}
                >
                  {studentBandLabel}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Showing {studentBandShort} Questions-Only assignments and quizzes fetched from the Admin Panel: <strong>1. AI Explorer</strong> first → <strong>2. AI Creator</strong> after, for {isStaff ? activeViewClassLabel : studentClassLabel}.
                {usingSharedCurriculum ? ` Using shared course curriculum with ${studentBandShort} questions.` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {assignmentScoreStats.avgScorePercent !== null ? (
                <span
                  className={`inline-flex items-center px-2.5 py-1 text-xs font-bold rounded-lg border font-mono tabular-nums ${getAssignmentScoreBadgeClass(
                    assignmentScoreStats.avgScorePercent
                  )}`}
                >
                  Avg Score: {assignmentScoreStats.avgScorePercent}% ({assignmentScoreStats.checkedCount} checked)
                </span>
              ) : assignmentScoreStats.submittedCount > 0 ? (
                <span className="inline-flex items-center px-2.5 py-1 text-xs font-semibold rounded-lg border border-amber-200 bg-amber-50 text-amber-800">
                  {assignmentScoreStats.submittedCount} Submitted · Open to Auto-Check
                </span>
              ) : null}
              <span className="text-xs font-semibold text-emerald-700">
                {orderedLessons.filter((l) => getEffectiveTeachingStatus(l) === 'completed').length} / {orderedLessons.length} Topics Covered
              </span>
              <button
                type="button"
                onClick={() => triggerProgressRefresh(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                title="Refresh latest assignment scores"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>
          </div>

          {autoSyncStatus.running && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 flex items-center gap-2 text-xs text-[#0B1B4A]">
              <Loader2 className="w-4 h-4 animate-spin text-[#0284C7] shrink-0" />
              <span>
                Auto-checking your submitted assignments ({autoSyncStatus.done}/{autoSyncStatus.total})… Scores will update automatically.
              </span>
            </div>
          )}

          {orderedLessons.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              No assignments available yet.
            </div>
          ) : (
            COURSE_TRACKS.map((track) => {
              const trackItems = classifiedLessons.filter((x) => x.track.trackId === track.id);
              if (trackItems.length === 0) return null;
              const isCreatorPending = track.id === 'ai_creator' && !explorerFinished;
              const trackStats = computeStudentAssignmentScoreStats(
                trackItems
                  .map((x) => progressMap.get(x.lesson.id))
                  .filter((p): p is StudentProgress => Boolean(p))
              );
              return (
                <div key={track.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="h-1 w-full" style={{ backgroundColor: track.accentHex }} />
                  <div className="px-6 py-3.5 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: track.accentHex }}>
                        {track.badge}
                      </div>
                      <h2 className="font-display text-base font-bold text-[#0B1B4A]">{track.name} Assignments</h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                      <span className="text-slate-500">
                        {trackStats.submittedCount} / {trackItems.length} Submitted
                      </span>
                      {trackStats.avgScorePercent !== null && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border font-mono font-bold ${getAssignmentScoreBadgeClass(
                            trackStats.avgScorePercent
                          )}`}
                        >
                          Avg {trackStats.avgScorePercent}%
                        </span>
                      )}
                    </div>
                  </div>
                  {isCreatorPending && (
                    <div className="px-6 py-2.5 bg-amber-50/70 border-b border-amber-200/80 text-xs text-amber-900 flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      Complete all <strong>AI Explorer</strong> days first ({explorerItems.length - explorerDoneCount} remaining) before starting <strong>AI Creator</strong> assignments.
                    </div>
                  )}
                  <div className="divide-y divide-slate-100">
                    {trackItems.map(({ lesson: l, track: trackInfo }) => {
                      const p = progressMap.get(l.id);
                      const weekendDay = getLessonWeekendLabel(l);
                      const covered = getEffectiveTeachingStatus(l) === 'completed';
                      const plan = getLessonSessionPlan(l);
                      const isBasicIntro = trackInfo.stageId === 'basic_intro';
                      const qInfo = getStudentQuizInfo(l);
                      return (
                        <div key={l.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70">
                          <div className="space-y-1 min-w-[240px] flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                              <span className="font-mono font-bold text-[#0284C7]">Day {l.dayNumber}</span>
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                                  weekendDay === 'Saturday'
                                    ? 'bg-sky-50 text-[#0284C7]'
                                    : 'bg-orange-50 text-[#F15A29]'
                                }`}
                              >
                                {weekendDay}
                              </span>
                              {isBasicIntro ? (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-violet-50 text-violet-700 border border-violet-200">
                                  Basic Intro
                                </span>
                              ) : (
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded ${
                                    trackInfo.trackId === 'ai_creator'
                                      ? 'bg-orange-50 text-[#F15A29]'
                                      : 'bg-sky-50 text-[#0284C7]'
                                  }`}
                                >
                                  {trackInfo.stageLabel}
                                </span>
                              )}
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-slate-100 text-slate-700">
                                {studentBandShort}
                              </span>
                              {qInfo.count > 0 && (
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                                    qInfo.level === 'advanced'
                                      ? 'bg-orange-50 text-[#F15A29] border-orange-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {qInfo.shortLabel} · {qInfo.count} Qs
                                </span>
                              )}
                              {l.scheduledDate && <span>· {l.scheduledDate}</span>}
                              {l.chapterName && <span>· {l.chapterName}</span>}
                            </div>
                            <div className="font-semibold text-[#0B1B4A]">{l.title} — {studentBandShort} Assignment</div>
                            <div className="text-[11px] text-slate-500">
                              Hour 1: {plan.hour1.title} · Hour 2: {plan.hour2.title}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            {isStaff ? (
                              <select
                                value={covered ? 'completed' : 'on_process'}
                                disabled={updatingCoverageId === l.id}
                                onChange={(e) =>
                                  void handleToggleTopicCoverage(
                                    l,
                                    e.target.value as TeachingProgressStatus
                                  )
                                }
                                className={`px-2 py-1 text-[11px] font-semibold border rounded-lg cursor-pointer ${
                                  covered
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                    : 'bg-amber-50 border-amber-300 text-amber-800'
                                }`}
                              >
                                <option value="on_process">Not Covered</option>
                                <option value="completed">Covered ✓</option>
                              </select>
                            ) : (
                              <span
                                className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                                  covered
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {covered ? 'Covered ✓' : 'Not Covered'}
                              </span>
                            )}
                            {(() => {
                              const ac = parseAutoCheckResult(p?.assignmentResponses);
                              if (ac) {
                                return (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-mono font-bold tabular-nums ${getAssignmentScoreBadgeClass(
                                      ac.scorePercent
                                    )}`}
                                    title={`${ac.correctCount} correct, ${ac.partialCount} partial, ${ac.wrongCount} wrong out of ${ac.totalQuestions}`}
                                  >
                                    Score: {ac.scorePercent}% ({ac.correctCount}/{ac.totalQuestions})
                                  </span>
                                );
                              }
                              if (p?.assignmentSubmitted) {
                                return (
                                  <span className="text-xs font-medium text-emerald-700">
                                    Submitted ✓ · Check pending
                                  </span>
                                );
                              }
                              return <span className="text-xs font-medium text-amber-700">Pending</span>;
                            })()}
                            <button
                              onClick={() => openLesson(l.id, 'quiz')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-amber-300 text-amber-900 bg-amber-50 rounded-lg hover:bg-amber-100 cursor-pointer"
                              title={`Open ${qInfo.shortLabel}`}
                            >
                              Quiz{qInfo.count > 0 ? ` (${qInfo.count})` : ''}
                            </button>
                            <button
                              onClick={() => void handleDownloadAssignment(l, false)}
                              disabled={downloadingId === `assignq_${l.id}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                              title={`Download ${studentBandShort} Questions Only PDF`}
                            >
                              {downloadingId === `assignq_${l.id}` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              PDF
                            </button>
                            <button
                              onClick={() => openLesson(l.id, 'assignment')}
                              className="px-3.5 py-1.5 text-xs font-medium bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer"
                            >
                              {p?.assignmentSubmitted ? 'Review' : 'Start'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ATTENDANCE — Weekly Saturday & Sunday + Full History */}
      {activeNav === 'attendance' && (() => {
        const satAttendedCount = weekendWeeks.filter((w) =>
          isAttendedStatus(w.saturdayRecord?.status)
        ).length;
        const sunAttendedCount = weekendWeeks.filter((w) =>
          isAttendedStatus(w.sundayRecord?.status)
        ).length;

        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#0B1B4A]">
                  {isStaff && activeAttendanceStudent.uid !== profile.uid
                    ? `${activeAttendanceStudent.name} — Class Attendance`
                    : 'My Class Attendance'}
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  nattonskillxjunior · Live Saturday &amp; Sunday attendance synced automatically from Admin Panel
                  {attendanceUpdatedAt ? ` · Updated ${attendanceUpdatedAt}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshAttendanceNow()}
                disabled={refreshingAttendance}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingAttendance ? 'animate-spin' : ''}`} />
                {refreshingAttendance ? 'Refreshing...' : 'Refresh Attendance'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500 mb-1">Attendance Rate</div>
                <div className="font-display text-3xl font-bold text-[#0B1B4A] tabular-nums">
                  {overallAttendancePct !== null ? `${overallAttendancePct}%` : '—'}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500 mb-1">Classes Attended</div>
                <div className="font-display text-3xl font-bold text-emerald-700 tabular-nums">
                  {totalAttendedCount}
                  <span className="text-sm font-medium text-slate-400"> / {liveAttendance.length}</span>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500 mb-1">Saturdays Attended</div>
                <div className="font-display text-3xl font-bold text-[#0284C7] tabular-nums">
                  {satAttendedCount}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500 mb-1">Sundays Attended</div>
                <div className="font-display text-3xl font-bold text-[#F15A29] tabular-nums">
                  {sunAttendedCount}
                </div>
              </div>
            </div>

            {/* Every Week — Saturday & Sunday Summary */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                    Weekly Saturday &amp; Sunday Attendance
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Every week&apos;s Saturday and Sunday class status with one-click parent WhatsApp sharing.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  {weekendWeeks.length} week{weekendWeeks.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3 font-medium">Weekend</th>
                      <th className="px-4 py-3 font-medium">Saturday</th>
                      <th className="px-4 py-3 font-medium">Sunday</th>
                      <th className="px-4 py-3 font-medium">Notes</th>
                      <th className="px-6 py-3 font-medium text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {weekendWeeks.map((week) => {
                      const waMsg = buildWeekendAttendanceWhatsAppMessage({
                        studentName: activeAttendanceStudent.name,
                        registerNumber: activeAttendanceDir?.registerNumber || undefined,
                        schoolName: activeAttendanceDir?.schoolName || undefined,
                        className: activeAttendanceClassLabel,
                        saturdayDate: week.saturdayDate,
                        sundayDate: week.sundayDate,
                        saturdayStatus: week.saturdayRecord?.status || null,
                        sundayStatus: week.sundayRecord?.status || null,
                        saturdayNote: week.saturdayRecord?.note || undefined,
                        sundayNote: week.sundayRecord?.note || undefined,
                      });
                      const waHref = buildWhatsAppHref(waMsg, activeAttendanceDir?.phone);
                      const notes = [
                        week.saturdayRecord?.note ? `Sat: ${week.saturdayRecord.note}` : '',
                        week.sundayRecord?.note ? `Sun: ${week.sundayRecord.note}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <tr key={week.key} className="hover:bg-slate-50">
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="font-semibold text-[#0B1B4A]">{week.label}</div>
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                              {week.saturdayDate} &amp; {week.sundayDate}
                            </div>
                          </td>
                          <td className="px-4 py-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-semibold ${getAttendanceBadgeClass(week.saturdayRecord?.status)}`}
                            >
                              {formatAttendanceStatus(week.saturdayRecord?.status)}
                            </span>
                          </td>
                          <td className="px-4 py-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-semibold ${getAttendanceBadgeClass(week.sundayRecord?.status)}`}
                            >
                              {formatAttendanceStatus(week.sundayRecord?.status)}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-xs text-slate-600 max-w-xs">
                            {notes || '—'}
                          </td>
                          <td className="px-6 py-4 text-right whitespace-nowrap">
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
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
            </div>

            {/* Complete Date-Wise Attendance History */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100">
                <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                  All Attendance Records ({liveAttendance.length})
                </h2>
              </div>
              {liveAttendance.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No attendance marked yet. Once your teacher saves attendance in the Admin Panel, it will appear here automatically.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-6 py-3 font-medium">Date</th>
                        <th className="px-4 py-3 font-medium">Day</th>
                        <th className="px-4 py-3 font-medium">Class</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Note</th>
                        <th className="px-6 py-3 font-medium">Marked By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {liveAttendance.map((r) => (
                        <tr key={r.id}>
                          <td className="px-6 py-3 font-mono text-xs tabular-nums whitespace-nowrap">{r.date}</td>
                          <td className="px-4 py-3 text-xs text-slate-700 font-medium whitespace-nowrap">
                            {getDayOfWeekLabel(r.date) || '—'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {classes.find((c) => c.id === r.classId)?.className || r.classId}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${getAttendanceBadgeClass(r.status)}`}
                            >
                              {formatAttendanceStatus(r.status)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">{r.note || '—'}</td>
                          <td className="px-6 py-3 text-xs text-slate-500">{r.markedByName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* PROGRESS */}
      {activeNav === 'progress' && (() => {
        const quizScores = liveProgress
          .map((p) => p.score)
          .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
        const avgQuiz =
          quizScores.length > 0
            ? `${Math.round(quizScores.reduce((a, b) => a + b, 0) / quizScores.length)}%`
            : '—';
        const attendedCount = liveAttendance.filter((r) => isAttendedStatus(r.status)).length;
        const attendancePct =
          liveAttendance.length > 0
            ? `${Math.round((attendedCount / liveAttendance.length) * 100)}%`
            : '—';

        const overallCompletion = computeOverallCourseCompletion(orderedLessons, liveProgress);
        const courseCertData: CertificateData = {
          studentName: profile.name,
          className: selectedClassName || 'Class A',
          subject: 'AI Courses',
          registerNumber: studentDirEntry?.registerNumber || undefined,
          schoolName: studentDirEntry?.schoolName || undefined,
        };

        const orderedIdSet = new Set(orderedLessons.map((l) => l.id));
        const extraProgressRows = liveProgress.filter(
          (p) =>
            !orderedIdSet.has(p.lessonId) &&
            (p.assignmentSubmitted ||
              typeof p.score === 'number' ||
              Boolean(parseAutoCheckResult(p.assignmentResponses)))
        );

        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#0B1B4A]">My Progress &amp; Performance</h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically updated from your lessons, quizzes, assignments, and attendance.
                </p>
              </div>
              <button
                type="button"
                onClick={() => triggerProgressRefresh(true)}
                disabled={refreshingProgress}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingProgress ? 'animate-spin' : ''}`} />
                {refreshingProgress ? 'Refreshing…' : 'Refresh Scores'}
              </button>
            </div>
            {autoSyncStatus.running && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 flex items-center gap-2 text-xs text-[#0B1B4A]">
                <Loader2 className="w-4 h-4 animate-spin text-[#0284C7] shrink-0" />
                <span>
                  Auto-checking your submitted assignments ({autoSyncStatus.done}/{autoSyncStatus.total})… Scores will appear here automatically.
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500 mb-1">
                  {studentOnly ? 'Days Completed' : 'Completed Lessons'}
                </div>
                <div className="font-display text-3xl font-bold text-[#0B1B4A] tabular-nums">
                  {completedInSubject}
                  <span className="text-sm font-medium text-slate-400"> / {currentLessons.length}</span>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500 mb-1">Assignments Submitted</div>
                <div className="font-display text-3xl font-bold text-[#65A30D] tabular-nums">
                  {assignmentScoreStats.submittedCount}
                  <span className="text-sm font-medium text-slate-400">
                    {' '}
                    / {Math.max(orderedLessons.length, assignmentScoreStats.submittedCount)}
                  </span>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500 mb-1">Assignment Score Avg</div>
                <div
                  className={`font-display text-3xl font-bold tabular-nums ${
                    assignmentScoreStats.avgScorePercent !== null
                      ? getAssignmentScoreTextClass(assignmentScoreStats.avgScorePercent)
                      : 'text-slate-400'
                  }`}
                >
                  {assignmentScoreStats.avgScorePercent !== null
                    ? `${assignmentScoreStats.avgScorePercent}%`
                    : '—'}
                </div>
                {assignmentScoreStats.checkedCount > 0 ? (
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {assignmentScoreStats.checkedCount} checked · {assignmentScoreStats.totalCorrect}/{assignmentScoreStats.totalQuestions} right
                  </div>
                ) : assignmentScoreStats.submittedCount > 0 ? (
                  <div className="text-[11px] text-amber-700 mt-0.5">
                    Open assignment to auto-check
                  </div>
                ) : null}
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500 mb-1">Quiz Average</div>
                <div className="font-display text-3xl font-bold text-[#0284C7] tabular-nums">
                  {avgQuiz}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5 col-span-2 sm:col-span-1">
                <div className="text-xs text-slate-500 mb-1">Attendance Rate</div>
                <div className="font-display text-3xl font-bold text-[#F15A29] tabular-nums">
                  {attendancePct}
                </div>
              </div>
            </div>

            {/* Overall Course Completion Certificate (Unlocked only after finishing the entire course) */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      overallCompletion.isCompleted
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-[#EEF4FB] text-[#0B1B4A]'
                    }`}
                  >
                    {overallCompletion.isCompleted ? (
                      <Award className="w-5 h-5" />
                    ) : (
                      <Lock className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                      Overall Course Certificate
                    </h2>
                    <p className="text-xs text-slate-500">
                      Generated only after completing the entire course (AI Explorer &amp; AI Creator) — not per individual assignment.
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                    overallCompletion.isCompleted
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {overallCompletion.isCompleted
                    ? 'Course Completed · Unlocked'
                    : `${overallCompletion.completedDays} / ${overallCompletion.totalDays} Days Done`}
                </span>
              </div>
              <div className="p-6">
                {overallCompletion.isCompleted ? (
                  <div className="space-y-4">
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
                      Congratulations, <strong>{profile.name}</strong>! You have completed all{' '}
                      <strong>{overallCompletion.totalDays}</strong> course days across the overall course. Your official completion certificate is ready to download below.
                    </div>
                    <CertificateCard data={courseCertData} />
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-[#0B1B4A]">
                        Certificate locked until overall course completion
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#0284C7] tabular-nums">
                        {overallCompletion.pct}% complete
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0284C7] rounded-full transition-all"
                        style={{ width: `${overallCompletion.pct}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {overallCompletion.totalDays === 0 ? (
                        'Course days are not published yet. Once your full course is published and completed, your certificate will appear here automatically.'
                      ) : (
                        <>
                          You have completed <strong>{overallCompletion.completedDays}</strong> of{' '}
                          <strong>{overallCompletion.totalDays}</strong> total course days (
                          <strong>{overallCompletion.remainingDays}</strong> remaining). Complete all lessons across{' '}
                          <strong>AI Explorer</strong> and <strong>AI Creator</strong> to unlock your single overall course certificate.
                        </>
                      )}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100">
                <h2 className="font-display text-lg font-bold text-[#0B1B4A]">Lesson Progress History</h2>
              </div>
              {currentLessons.length === 0 && extraProgressRows.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No lessons available for {selectedClassName} · {selectedSubjectName} yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-6 py-3 font-medium">Day</th>
                        <th className="px-6 py-3 font-medium">Lesson</th>
                        <th className="px-6 py-3 font-medium">Notes</th>
                        <th className="px-6 py-3 font-medium">PPT</th>
                        <th className="px-6 py-3 font-medium">Quiz</th>
                        <th className="px-6 py-3 font-medium">Assignment</th>
                        <th className="px-6 py-3 font-medium">Assignment Score</th>
                        <th className="px-6 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orderedLessons.map((l) => {
                        const p = progressMap.get(l.id);
                        const ac = parseAutoCheckResult(p?.assignmentResponses);
                        return (
                          <tr
                            key={l.id}
                            onClick={() => openLesson(l.id, studentOnly ? (hasLessonNotes(l) ? 'theory' : 'ppt') : 'all')}
                            className="hover:bg-slate-50 cursor-pointer"
                          >
                            <td className="px-6 py-3 font-mono text-xs tabular-nums">Day {l.dayNumber}</td>
                            <td className="px-6 py-3 font-medium text-[#0B1B4A]">{l.title}</td>
                            <td className="px-6 py-3 text-xs">{p?.theoryCompleted ? 'Done ✓' : hasLessonNotes(l) ? 'Ready' : 'Pending'}</td>
                            <td className="px-6 py-3 text-xs">{p?.pptViewed ? 'Viewed ✓' : 'Pending'}</td>
                            <td className="px-6 py-3 font-mono text-xs text-[#0284C7] font-semibold tabular-nums">
                              {typeof p?.score === 'number' ? `${p.score}%` : '—'}
                            </td>
                            <td className="px-6 py-3 text-xs">{p?.assignmentSubmitted ? 'Submitted ✓' : 'Pending'}</td>
                            <td className="px-6 py-3 text-xs whitespace-nowrap">
                              {ac ? (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded border font-mono font-bold tabular-nums ${getAssignmentScoreBadgeClass(
                                    ac.scorePercent
                                  )}`}
                                >
                                  {ac.scorePercent}% ({ac.correctCount}/{ac.totalQuestions})
                                </span>
                              ) : p?.assignmentSubmitted ? (
                                <span className="text-amber-700 font-medium">Check pending</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-6 py-3 text-xs font-medium text-slate-700 capitalize">
                              {(() => {
                                if (!p) return 'not started';
                                if (
                                  p.status === 'completed' ||
                                  (p.assignmentSubmitted &&
                                    (p.pptViewed || p.theoryCompleted || typeof p.score === 'number'))
                                ) {
                                  return 'completed';
                                }
                                if (
                                  p.pptViewed ||
                                  p.theoryCompleted ||
                                  p.assignmentSubmitted ||
                                  typeof p.score === 'number'
                                ) {
                                  return 'in progress';
                                }
                                return 'not started';
                              })()}
                            </td>
                          </tr>
                        );
                      })}
                      {extraProgressRows.map((p) => {
                        const matchedLesson = lessons.find((item) => item.id === p.lessonId);
                        const ac = parseAutoCheckResult(p.assignmentResponses);
                        return (
                          <tr
                            key={`extra_${p.id}`}
                            onClick={() => matchedLesson && openLesson(matchedLesson.id, 'assignment')}
                            className={matchedLesson ? 'hover:bg-slate-50 cursor-pointer' : ''}
                          >
                            <td className="px-6 py-3 font-mono text-xs tabular-nums">
                              Day {matchedLesson?.dayNumber ?? p.dayNumber ?? '?'}
                            </td>
                            <td className="px-6 py-3 font-medium text-[#0B1B4A]">
                              {matchedLesson?.title || p.lessonId}
                            </td>
                            <td className="px-6 py-3 text-xs">{p.theoryCompleted ? 'Done ✓' : '—'}</td>
                            <td className="px-6 py-3 text-xs">{p.pptViewed ? 'Viewed ✓' : '—'}</td>
                            <td className="px-6 py-3 font-mono text-xs text-[#0284C7] font-semibold tabular-nums">
                              {typeof p.score === 'number' ? `${p.score}%` : '—'}
                            </td>
                            <td className="px-6 py-3 text-xs">{p.assignmentSubmitted ? 'Submitted ✓' : 'Pending'}</td>
                            <td className="px-6 py-3 text-xs whitespace-nowrap">
                              {ac ? (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded border font-mono font-bold tabular-nums ${getAssignmentScoreBadgeClass(
                                    ac.scorePercent
                                  )}`}
                                >
                                  {ac.scorePercent}% ({ac.correctCount}/{ac.totalQuestions})
                                </span>
                              ) : p.assignmentSubmitted ? (
                                <span className="text-amber-700 font-medium">Check pending</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-6 py-3 text-xs font-medium text-slate-700 capitalize">
                              {p.status.replace('_', ' ')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-[#0B1B4A]">My Attendance History</h2>
                <button
                  type="button"
                  onClick={() => onChangeNav('attendance')}
                  className="text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer"
                >
                  Weekly Sat &amp; Sun View
                </button>
              </div>
              {liveAttendance.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No attendance marked yet. Your teacher will mark attendance here after class.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-6 py-3 font-medium">Date</th>
                        <th className="px-4 py-3 font-medium">Day</th>
                        <th className="px-4 py-3 font-medium">Class</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Note</th>
                        <th className="px-6 py-3 font-medium">Marked By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {liveAttendance.map((r) => (
                        <tr key={r.id}>
                          <td className="px-6 py-3 font-mono text-xs tabular-nums">{r.date}</td>
                          <td className="px-4 py-3 text-xs text-slate-700 font-medium">
                            {getDayOfWeekLabel(r.date) || '—'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {classes.find((c) => c.id === r.classId)?.className || r.classId}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold capitalize">
                            <span
                              className={
                                r.status === 'present'
                                  ? 'text-emerald-700'
                                  : r.status === 'absent'
                                    ? 'text-red-600'
                                    : r.status === 'late'
                                      ? 'text-amber-600'
                                      : 'text-sky-700'
                              }
                            >
                              {formatAttendanceStatus(r.status)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">{r.note || '—'}</td>
                          <td className="px-6 py-3 text-xs text-slate-500">{r.markedByName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* DOWNLOADS */}
      {activeNav === 'downloads' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h1 className="font-display text-xl font-bold text-[#0B1B4A]">Lesson Downloads</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {studentOnly
                ? 'Download Notes (Theory PDF), PPTX Decks, Quiz PDFs (Questions only), and Assignment PDFs (Questions only).'
                : `Download Theory PDFs, Quiz PDFs (Questions only${showStaffActions ? ' & Questions + Answers' : ''}), Assignment PDFs (Questions only${showStaffActions ? ' & Questions + Answers' : ''}), PPTX Decks, or Complete ZIP packs.`}
            </p>
            {downloadError && (
              <div className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
                {downloadError}
              </div>
            )}
          </div>
          {currentLessons.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">No downloadable lessons yet.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {orderedLessons.map((l) => {
                const isBasicIntro = classifyLessonTrack(l, chapterMap.get(l.chapterId)).stageId === 'basic_intro';
                const qInfo = getStudentQuizInfo(l);
                return (
                <div key={l.id} className="px-6 py-4 flex flex-col gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#0284C7] tabular-nums">
                      <span>Day {l.dayNumber}</span>
                      {isBasicIntro && (
                        <span className="font-sans px-1.5 py-0.5 text-[10px] font-bold rounded bg-violet-50 text-violet-700 border border-violet-200">
                          Basic Intro
                        </span>
                      )}
                      {qInfo.count > 0 && (
                        <span
                          className={`font-sans px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                            qInfo.level === 'advanced'
                              ? 'bg-orange-50 text-[#F15A29] border-orange-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {qInfo.shortLabel} · {qInfo.count} Qs
                        </span>
                      )}
                    </div>
                    <div className="font-medium text-[#0B1B4A]">{l.title}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(!studentOnly || hasLessonNotes(l)) && (
                      <button
                        onClick={() => void handleDownloadPdf(l)}
                        disabled={downloadingId === `pdf_${l.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                      >
                        {downloadingId === `pdf_${l.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                        {studentOnly ? 'Notes PDF' : 'Theory PDF'}
                      </button>
                    )}
                    <button
                      onClick={() => void handleDownloadQuiz(l, false)}
                      disabled={downloadingId === `quizq_${l.id}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-amber-300 text-amber-900 bg-amber-50 rounded-lg hover:bg-amber-100 cursor-pointer disabled:opacity-60"
                    >
                      {downloadingId === `quizq_${l.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                      {showStaffActions ? 'Quiz (Questions)' : `${qInfo.shortLabel} (Q)`}
                    </button>
                    {showStaffActions && (
                      <button
                        onClick={() => void handleDownloadQuiz(l, true)}
                        disabled={downloadingId === `quizqa_${l.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#F15A29]/40 text-[#F15A29] bg-orange-50 rounded-lg hover:bg-orange-100 cursor-pointer disabled:opacity-60"
                      >
                        {downloadingId === `quizqa_${l.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                        Quiz (Q + Answers)
                      </button>
                    )}
                    <button
                      onClick={() => void handleDownloadAssignment(l, false)}
                      disabled={downloadingId === `assignq_${l.id}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                    >
                      {downloadingId === `assignq_${l.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ClipboardCheck className="w-3.5 h-3.5" />}
                      Assignment (Questions)
                    </button>
                    {showStaffActions && (
                      <button
                        onClick={() => void handleDownloadAssignment(l, true)}
                        disabled={downloadingId === `assignqa_${l.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-emerald-300 text-emerald-800 bg-emerald-50 rounded-lg hover:bg-emerald-100 cursor-pointer disabled:opacity-60"
                      >
                        {downloadingId === `assignqa_${l.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ClipboardCheck className="w-3.5 h-3.5" />}
                        Assignment (Q + Answers)
                      </button>
                    )}
                    <button
                      onClick={() => void handleDownloadPptx(l)}
                      disabled={downloadingId === `ppt_${l.id}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#0284C7]/40 text-[#0284C7] rounded-lg hover:bg-sky-50 cursor-pointer disabled:opacity-60"
                    >
                      {downloadingId === `ppt_${l.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Presentation className="w-3.5 h-3.5" />}
                      PPTX Deck
                    </button>
                    {!studentOnly && (
                      <button
                        onClick={() => void handleDownloadBundle(l)}
                        disabled={downloadingId === `zip_${l.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-60"
                      >
                        {downloadingId === `zip_${l.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileArchive className="w-3.5 h-3.5" />}
                        Complete ZIP
                      </button>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PROFILE */}
      {activeNav === 'profile' && (
        <div className="max-w-xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <UserCircle2 className="w-9 h-9 text-[#0B1B4A]" />
            <div>
              <h1 className="font-display text-xl font-bold text-[#0B1B4A]">My Profile</h1>
              <p className="text-xs text-slate-500">{profile.email} · {profile.role.replace('_', ' ')}</p>
            </div>
          </div>
          <div className="space-y-4">
            <div className="bg-[#F8FBFF] border border-slate-200 rounded-xl p-4 grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-500">Institution</div>
                <div className="font-bold text-[#0B1B4A] mt-0.5">nattonskillxjunior</div>
              </div>
              {studentDirEntry && (
                <>
                  <div>
                    <div className="text-slate-500">Register No.</div>
                    <div className="font-mono font-bold text-[#0284C7] mt-0.5">
                      {studentDirEntry.registerNumber || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">School Name</div>
                    <div className="font-semibold text-[#0B1B4A] mt-0.5">
                      {studentDirEntry.schoolName || '—'}
                    </div>
                  </div>
                  {studentDirEntry.username && (
                    <div>
                      <div className="text-slate-500">Username</div>
                      <div className="font-mono font-semibold text-[#0B1B4A] mt-0.5">
                        {studentDirEntry.username}
                      </div>
                    </div>
                  )}
                  {studentDirEntry.phone && (
                    <div>
                      <div className="text-slate-500">Parent Phone</div>
                      <div className="font-mono font-semibold text-[#0B1B4A] mt-0.5">
                        {studentDirEntry.phone}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 text-base sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Default Class</label>
              <select
                value={effectiveClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0284C7]/30"
              >
                {classes.length === 0 ? (
                  <option value={effectiveClassId}>Class 4</option>
                ) : (
                  classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.className}</option>
                  ))
                )}
              </select>
            </div>
            {profileError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
                {profileError}
              </div>
            )}
            {profileSaved && (
              <div className="text-xs text-emerald-700 font-medium">Profile saved across all devices!</div>
            )}
            <button
              onClick={() => void handleProfileSave()}
              disabled={savingProfile}
              className="px-5 py-2.5 bg-[#0B1B4A] text-white text-sm font-medium rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-60"
            >
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
