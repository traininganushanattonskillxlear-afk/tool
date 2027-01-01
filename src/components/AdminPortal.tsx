import {
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Database,
  Download,
  Eye,
  KeyRound,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  Play,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  apiGenerateAssignment,
  apiGenerateLesson,
  apiGenerateVideo,
  apiGenerateWeeklyAssignment,
  downloadWeeklyWorksheetPdf,
} from '../lib/apiClient.ts';
import { buildTwoLevelAssignmentPayload } from '../lib/assignmentLevels.ts';
import {
  classifyLessonTrack,
  seedOrderedAICourseRoadmap,
  type CourseTrackId,
} from '../lib/aiCourseRoadmap.ts';
import { mergeClassesWithDefaults } from '../lib/classOptions.ts';
import {
  adminUpdateUser,
  collectUsedRegisterNumbers,
  deleteClassLevel,
  deleteLesson,
  deleteSubject,
  deleteSyllabusRecord,
  extractRegisterNumberFromUser,
  extractRegisterSequence,
  fetchStudentPasswords,
  formatRegisterNumber,
  getNextRegisterSequence,
  logAuditEvent,
  publishLessonBundle,
  clearPendingPasswordSync,
  readLocalStudentPasswords,
  readPendingPasswordSync,
  resolveRoleRequest,
  saveAnswerKey,
  saveAssignment,
  saveClassLevel,
  saveLesson,
  saveStudentDirectoryEntry,
  saveStudentPasswordsBatch,
  saveSubject,
  saveVideoContent,
  saveWeeklyWorksheet,
  writeLocalStudentPasswords,
} from '../lib/curriculumService.ts';
import { seedStarterCurriculum } from '../lib/seedData.ts';
import {
  formatQuizBadge,
  getLessonSessionPlan,
  getLessonTeachingStatus,
  getQuizByLevel,
  hasRealPracticalLab,
  mergePracticalPreservingMeta,
  withSessionMeta,
} from '../lib/sessionPlanUtils.ts';
import {
  buildAllCoveredTopicsWhatsAppUrl,
  buildSingleCoveredTopicWhatsAppUrl,
  OFFICIAL_BATCH_GROUP_NAME,
  OFFICIAL_TEACHER_PHONE,
} from '../lib/coveredTopicsShare.ts';
import { getLessonWeekendLabel } from '../lib/weekendPrep.ts';
import type {
  AttendanceRecord,
  AuditLog,
  Chapter,
  ClassLevel,
  Lesson,
  RoleRequest,
  StudentDirectoryEntry,
  StudentProgress,
  Subject,
  Syllabus,
  TeachingProgressStatus,
  Topic,
  UserProfile,
  UserRole,
} from '../types/curriculum.ts';
import { AdminCertificatePanel } from './admin/AdminCertificatePanel.tsx';
import { AdminCourseOverviewPanel } from './admin/AdminCourseOverviewPanel.tsx';
import { AttendancePanel } from './admin/AttendancePanel.tsx';
import { BulkRegisterStudentsModal } from './admin/BulkRegisterStudentsModal.tsx';
import { ChangePasswordModal } from './admin/ChangePasswordModal.tsx';
import { LessonEditorModal } from './admin/LessonEditorModal.tsx';
import { ShareCredentialsModal } from './admin/ShareCredentialsModal.tsx';
import { StudentRegisterPanel } from './admin/StudentRegisterPanel.tsx';
import { AssignmentSubmissionsPanel } from './admin/AssignmentSubmissionsPanel.tsx';
import { StudentSubmissionsModal } from './admin/StudentSubmissionsModal.tsx';
import { ViewStudentRegisterPanel } from './admin/ViewStudentRegisterPanel.tsx';
import {
  SyllabusUploadPanel,
  type SyllabusCommitResult,
} from './admin/SyllabusUploadPanel.tsx';
import { VideoGuidePanel } from './admin/VideoGuidePanel.tsx';
import { LessonViewer, type LessonViewerTab } from './LessonViewer.tsx';

export type AdminNavKey =
  | 'overview'
  | 'course_overview'
  | 'daily_content'
  | 'syllabus'
  | 'classes_subjects'
  | 'student_register'
  | 'view_student_register'
  | 'assignment_submissions'
  | 'attendance'
  | 'certificate'
  | 'video_guide'
  | 'users_reports'
  | 'audit_logs';

interface AdminPortalProps {
  activeNav: AdminNavKey;
  onChangeNav: (key: AdminNavKey) => void;
  actor: UserProfile;
  isAdmin: boolean;
  classes: ClassLevel[];
  subjects: Subject[];
  syllabi: Syllabus[];
  chapters: Chapter[];
  topics: Topic[];
  lessons: Lesson[];
  users: UserProfile[];
  studentDirectory?: StudentDirectoryEntry[];
  studentDirectorySynced?: boolean;
  allProgress: StudentProgress[];
  attendanceRecords?: AttendanceRecord[];
  attendanceSynced?: boolean;
  roleRequests?: RoleRequest[];
  auditLogs: AuditLog[];
  onRefreshAll: () => Promise<void>;
}

export function AdminPortal({
  activeNav,
  onChangeNav,
  actor,
  isAdmin,
  classes,
  subjects,
  syllabi,
  chapters,
  topics,
  lessons,
  users,
  studentDirectory = [],
  studentDirectorySynced = true,
  allProgress,
  attendanceRecords = [],
  attendanceSynced = true,
  roleRequests = [],
  auditLogs,
  onRefreshAll,
}: AdminPortalProps) {
  const adminStoreKey = `skillx_admin_view_${actor.uid}`;
  const readAdminState = () => {
    try {
      const raw = localStorage.getItem(adminStoreKey);
      return raw ? (JSON.parse(raw) as Partial<{ filterClassId: string; filterStatus: string; previewLessonId: string | null; previewLessonTab: LessonViewerTab }>) : {};
    } catch {
      return {};
    }
  };
  const savedAdmin = useMemo(() => readAdminState(), [adminStoreKey]);

  const [filterClassId, setFilterClassId] = useState(savedAdmin.filterClassId || 'all');
  const [filterStatus, setFilterStatus] = useState(savedAdmin.filterStatus || 'all');
  const [previewLessonId, setPreviewLessonId] = useState<string | null>(savedAdmin.previewLessonId || null);
  const [previewLessonTab, setPreviewLessonTab] = useState<LessonViewerTab>(savedAdmin.previewLessonTab || 'all');
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [batchPreparing, setBatchPreparing] = useState(false);
  const [batchStatus, setBatchStatus] = useState('');
  const [weeklyGenerating, setWeeklyGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeWaUrl, setNoticeWaUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'student' | 'staff'>('all');
  const [userClassFilter, setUserClassFilter] = useState<string>('all');
  const [userSearch, setUserSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<UserProfile | null>(null);
  const [selectedStudentTab, setSelectedStudentTab] = useState<'report' | 'certificate'>('report');
  const [showBulkRegister, setShowBulkRegister] = useState(false);
  const [shareTargetUser, setShareTargetUser] = useState<UserProfile | null>(null);
  const [passwordTargetUser, setPasswordTargetUser] = useState<UserProfile | null>(null);
  const [passwordInitialCode, setPasswordInitialCode] = useState<string | undefined>(undefined);
  // Persisted locally and synced via staff-only Firestore student_credentials so generated student passwords stay ready to share across devices
  const [sessionPasswords, setSessionPasswords] = useState<Record<string, string>>(() =>
    readLocalStudentPasswords()
  );
  const saveStudentPasswords = (patch: Record<string, string>) => {
    setSessionPasswords((prev) => {
      const next = { ...prev, ...patch };
      writeLocalStudentPasswords(next);
      return next;
    });
    const studentPatch: Record<string, string> = {};
    for (const [uid, pwd] of Object.entries(patch)) {
      const matchedUser = users.find((u) => u.uid === uid);
      if (!matchedUser || matchedUser.role === 'student') {
        studentPatch[uid] = pwd;
      }
    }
    if (Object.keys(studentPatch).length > 0) {
      void saveStudentPasswordsBatch(studentPatch, actor.uid);
    }
  };
  const removeStudentPassword = (uid: string) => {
    setSessionPasswords((prev) => {
      if (!(uid in prev)) return prev;
      const next = { ...prev };
      delete next[uid];
      writeLocalStudentPasswords(next);
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    const syncAndFetch = async () => {
      const pendingSync = readPendingPasswordSync();
      const pendingKeys = Object.keys(pendingSync);
      if (pendingKeys.length > 0) {
        const { synced } = await saveStudentPasswordsBatch(pendingSync, actor.uid);
        if (synced) {
          clearPendingPasswordSync(pendingKeys);
        }
      }
      const { passwords } = await fetchStudentPasswords();
      if (!active) return;
      setSessionPasswords((prev) => {
        const merged = { ...prev, ...passwords, ...pendingSync };
        writeLocalStudentPasswords(merged);
        return merged;
      });
    };
    void syncAndFetch();
    return () => {
      active = false;
    };
  }, [actor.uid, studentDirectory.length]);

  useEffect(() => {
    if (!isAdmin || users.length === 0 || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const resetUid = params.get('reset_uid')?.trim();
    const verifyCode = params.get('verify')?.trim();
    if (!resetUid || !verifyCode) return;
    const matched = users.find((u) => u.uid === resetUid && u.role === 'student');
    if (!matched) return;
    onChangeNav('student_register');
    setPasswordInitialCode(verifyCode);
    setPasswordTargetUser(matched);
    params.delete('mode');
    params.delete('reset_uid');
    params.delete('verify');
    params.delete('reg');
    const cleanQuery = params.toString();
    const nextUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }, [isAdmin, users, onChangeNav]);

  const allClasses = useMemo(() => mergeClassesWithDefaults(classes), [classes]);
  const dirByUid = useMemo(() => {
    const map = new Map<string, StudentDirectoryEntry>();
    for (const d of studentDirectory) map.set(d.uid, d);
    return map;
  }, [studentDirectory]);

  useEffect(() => {
    try {
      localStorage.setItem(
        adminStoreKey,
        JSON.stringify({ filterClassId, filterStatus, previewLessonId, previewLessonTab })
      );
    } catch {
      // ignore storage errors
    }
  }, [adminStoreKey, filterClassId, filterStatus, previewLessonId, previewLessonTab]);

  // Add Day form
  const [showAddDay, setShowAddDay] = useState(false);
  const [newDayTitle, setNewDayTitle] = useState('');
  const [newDaySubtopic, setNewDaySubtopic] = useState('');
  const [newDaySchedule, setNewDaySchedule] = useState('');
  const [newDayHour1, setNewDayHour1] = useState('');
  const [newDayHour2, setNewDayHour2] = useState('');
  const [newDayTeachingStatus, setNewDayTeachingStatus] = useState<TeachingProgressStatus>('on_process');
  const [newDayNum, setNewDayNum] = useState(1);
  const [newDayClassId, setNewDayClassId] = useState(classes[0]?.id || 'class_4');
  const [newDaySubjectId, setNewDaySubjectId] = useState('');
  const [filterTeachingStatus, setFilterTeachingStatus] = useState<'all' | TeachingProgressStatus>('all');
  const [filterTrack, setFilterTrack] = useState<'all' | CourseTrackId>('all');
  const [filterSyllabusId, setFilterSyllabusId] = useState<string>('all');
  const [loadingRoadmap, setLoadingRoadmap] = useState(false);
  const [dayViewMode, setDayViewMode] = useState<'syllabus' | 'calendar' | 'table'>('syllabus');
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  // Add Class / Subject forms
  const [newClassName, setNewClassName] = useState('');
  const [newGradeNum, setNewGradeNum] = useState(10);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectClassId, setNewSubjectClassId] = useState(classes[0]?.id || 'class_4');

  const students = users.filter((u) => u.role === 'student');
  const teachers = users.filter((u) => u.role === 'teacher' || u.role === 'admin' || u.role === 'super_admin');
  const publishedCount = lessons.filter((l) => l.status === 'published').length;
  const readyUnpublishedLessons = useMemo(
    () => lessons.filter((l) => l.status === 'ready'),
    [lessons]
  );
  const [publishingReady, setPublishingReady] = useState(false);
  const draftCount = lessons.filter((l) => l.status !== 'published').length;
  const assignmentReadyCount = lessons.filter((l) => l.assignmentStatus === 'ready').length;
  const completionPct =
    allProgress.length > 0
      ? Math.round((allProgress.filter((p) => p.theoryCompleted).length / allProgress.length) * 100)
      : 0;

  const chartData = useMemo(
    () =>
      classes.map((cls) => ({
        name: cls.className,
        Published: lessons.filter((l) => l.classId === cls.id && l.status === 'published').length,
        Draft: lessons.filter((l) => l.classId === cls.id && l.status !== 'published').length,
      })),
    [classes, lessons]
  );

  const chapterMap = useMemo(() => {
    const map = new Map<string, Chapter>();
    for (const ch of chapters) map.set(ch.id, ch);
    return map;
  }, [chapters]);

  const syllabusMap = useMemo(() => {
    const map = new Map<string, Syllabus>();
    for (const s of syllabi) map.set(s.id, s);
    return map;
  }, [syllabi]);

  const filteredLessons = useMemo(
    () =>
      lessons
        .filter((l) => (filterClassId === 'all' ? true : l.classId === filterClassId))
        .filter((l) => (filterStatus === 'all' ? true : l.status === filterStatus))
        .filter((l) =>
          filterSyllabusId === 'all'
            ? true
            : filterSyllabusId === '__unlinked__'
              ? !l.syllabusId || !syllabusMap.has(l.syllabusId)
              : l.syllabusId === filterSyllabusId
        )
        .filter((l) =>
          filterTeachingStatus === 'all' ? true : getLessonTeachingStatus(l) === filterTeachingStatus
        )
        .filter((l) =>
          filterTrack === 'all'
            ? true
            : classifyLessonTrack(l, chapterMap.get(l.chapterId)).trackId === filterTrack
        )
        .sort((a, b) => a.dayNumber - b.dayNumber),
    [lessons, filterClassId, filterStatus, filterSyllabusId, syllabusMap, filterTeachingStatus, filterTrack, chapterMap]
  );

  const groupedBySyllabus = useMemo(() => {
    const buckets = new Map<string, { key: string; title: string; summary?: string; meta?: string; lessons: Lesson[] }>();
    for (const l of filteredLessons) {
      const syl = l.syllabusId ? syllabusMap.get(l.syllabusId) : undefined;
      const key = syl ? syl.id : '__general__';
      const existing = buckets.get(key);
      if (existing) {
        existing.lessons.push(l);
      } else {
        const clsLabel = classes.find((c) => c.id === l.classId)?.className || '';
        const subLabel = subjects.find((s) => s.id === l.subjectId)?.subjectName || '';
        buckets.set(key, {
          key,
          title: syl?.fileName || `${clsLabel || 'General'} · AI Explorer → AI Creator Roadmap`,
          summary:
            syl?.extractedSummary ||
            'Ordered curriculum sessions covering AI Explorer (basic intro & tools) followed by AI Creator (Python & projects).',
          meta: syl
            ? `${syl.fileType} · ${syl.academicYear}${syl.totalChapters ? ` · ${syl.totalChapters} chapters` : ''}`
            : [clsLabel, subLabel].filter(Boolean).join(' · '),
          lessons: [l],
        });
      }
    }
    return Array.from(buckets.values());
  }, [filteredLessons, syllabusMap, classes, subjects]);

  const classScopeLessons = useMemo(
    () => lessons.filter((l) => (filterClassId === 'all' ? true : l.classId === filterClassId)),
    [lessons, filterClassId]
  );
  const completedDaysTotal = classScopeLessons.filter(
    (l) => getLessonTeachingStatus(l) === 'completed'
  ).length;
  const onProcessDaysTotal = classScopeLessons.length - completedDaysTotal;
  const twoLevelQuizReadyTotal = classScopeLessons.filter(
    (l) => getQuizByLevel(l).hasTwoLevels
  ).length;

  const handleSeed = async () => {
    setSeeding(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await seedStarterCurriculum({ uid: actor.uid, name: actor.name });
      await logAuditEvent({
        actorId: actor.uid,
        actorName: actor.name,
        action: 'seed_curriculum',
        targetType: 'system',
        targetId: 'starter',
        summary: 'Seeded Classes 4–9, core subjects, and published starter lessons.',
      });
      await onRefreshAll();
      setNotice('Starter Classes 4–9, subjects, and sample published lessons loaded!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to seed starter data.');
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateDay = async () => {
    const chosenSubId =
      newDaySubjectId || subjects.find((s) => s.classId === newDayClassId)?.id || subjects[0]?.id;
    if (!newDayTitle.trim() || !chosenSubId) {
      setErrorMsg('Enter a topic title and select a class/subject.');
      return;
    }
    const chId =
      chapters.find((c) => c.classId === newDayClassId && c.subjectId === chosenSubId)?.id ||
      chapters[0]?.id ||
      'chap_manual';
    const subParts = newDaySubtopic
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const sessionPlan = {
      hour1: {
        title: newDayHour1.trim() || `Concepts: ${newDayTitle.trim()}`,
        focus: `Introduce ${newDayTitle.trim()} with story-first explanation, definition, and examples.`,
        subtopics: subParts.length > 0 ? subParts : [newDayTitle.trim()],
        durationMinutes: 60,
      },
      hour2: {
        title: newDayHour2.trim() || 'Hands-On Practice, Assignment & 2-Level Quiz',
        focus: `Complete topic-based assignment and Basic + Advanced (Class 8–10) quiz.`,
        subtopics: ['Practical Activity', 'Topic Assignment', 'Basic & Advanced Quiz'],
        durationMinutes: 60,
      },
    };
    try {
      await saveLesson({
        classId: newDayClassId,
        subjectId: chosenSubId,
        chapterId: chId,
        chapterName: chapters.find((c) => c.id === chId)?.chapterName || 'Custom Chapter',
        topicName: newDayTitle.trim(),
        subtopic: newDaySubtopic.trim(),
        dayNumber: Number(newDayNum) || 1,
        scheduledDate: newDaySchedule.trim(),
        title: newDayTitle.trim(),
        practicalActivity: withSessionMeta(undefined, {
          teachingStatus: newDayTeachingStatus,
          sessionPlan,
        }),
        status: 'draft',
        pptStatus: 'pending',
        videoStatus: 'pending',
        assignmentStatus: 'pending',
        versionNumber: 1,
        updatedBy: actor.uid,
        updatedByName: actor.name,
      });
      setNewDayTitle('');
      setNewDaySubtopic('');
      setNewDaySchedule('');
      setNewDayHour1('');
      setNewDayHour2('');
      setNewDayTeachingStatus('on_process');
      setShowAddDay(false);
      await onRefreshAll();
      setNotice('Added new 2-hour day to the calendar. Click Edit to customize or generate AI content.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create day.');
    }
  };

  const handleTeachingStatusChange = async (lesson: Lesson, nextStatus: TeachingProgressStatus) => {
    setUpdatingStatusId(lesson.id);
    setErrorMsg(null);
    try {
      const plan = getLessonSessionPlan(lesson);
      await saveLesson(
        {
          classId: lesson.classId,
          subjectId: lesson.subjectId,
          chapterId: lesson.chapterId,
          dayNumber: lesson.dayNumber,
          title: lesson.title,
          status: lesson.status,
          practicalActivity: withSessionMeta(lesson.practicalActivity, {
            teachingStatus: nextStatus,
            sessionPlan: plan,
          }),
          versionNumber: lesson.versionNumber || 1,
          updatedBy: actor.uid,
          updatedByName: actor.name,
        },
        lesson.id
      );
      await onRefreshAll();
      if (nextStatus === 'completed') {
        const clsLbl = classes.find((c) => c.id === lesson.classId)?.className;
        const subLbl = subjects.find((s) => s.id === lesson.subjectId)?.subjectName;
        setNoticeWaUrl(buildSingleCoveredTopicWhatsAppUrl(lesson, clsLbl, subLbl));
        setNotice(`Day ${lesson.dayNumber} marked as Covered! Ready to send to ${OFFICIAL_BATCH_GROUP_NAME}.`);
      } else {
        setNoticeWaUrl(null);
        setNotice(`Day ${lesson.dayNumber} marked as Not Covered (On-Process).`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update class status.');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleAddClass = async () => {
    if (!newClassName.trim()) return;
    try {
      await saveClassLevel({
        className: newClassName.trim(),
        gradeNumber: newGradeNum,
        difficultyTier: 'Custom',
        isActive: true,
        orderIndex: classes.length + 1,
      });
      setNewClassName('');
      await onRefreshAll();
      setNotice('Added new class level.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add class.');
    }
  };

  const handleAddSubject = async () => {
    if (!newSubjectName.trim() || !newSubjectClassId) return;
    try {
      await saveSubject({
        subjectName: newSubjectName.trim(),
        classId: newSubjectClassId,
        isActive: true,
        orderIndex: subjects.length + 1,
      });
      setNewSubjectName('');
      await onRefreshAll();
      setNotice('Added new subject.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add subject.');
    }
  };

  const handleRoleChange = async (uid: string, nextRole: UserRole) => {
    try {
      await adminUpdateUser(uid, { role: nextRole });
      await logAuditEvent({
        actorId: actor.uid,
        actorName: actor.name,
        action: 'role_changed',
        targetType: 'user',
        targetId: uid,
        summary: `Updated user role to ${nextRole}`,
      });
      await onRefreshAll();
      setNotice('User role updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update role.');
    }
  };

  const handleUserClassChange = async (uid: string, classId: string) => {
    try {
      await adminUpdateUser(uid, { classId });
      await onRefreshAll();
      setNotice('User class updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update class.');
    }
  };

  const handleUserStatusToggle = async (u: UserProfile) => {
    const nextStatus = u.status === 'active' ? 'inactive' : 'active';
    try {
      await adminUpdateUser(u.uid, { status: nextStatus });
      await onRefreshAll();
      setNotice(`${u.name} marked as ${nextStatus}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update status.');
    }
  };

  const handleTeacherRequestAction = async (req: RoleRequest, decision: 'approved' | 'rejected') => {
    setErrorMsg(null);
    try {
      if (decision === 'approved') {
        await adminUpdateUser(req.uid, { role: 'teacher' });
        await logAuditEvent({
          actorId: actor.uid,
          actorName: actor.name,
          action: 'teacher_approved',
          targetType: 'user',
          targetId: req.uid,
          summary: `Approved teacher registration for ${req.name} (${req.email})`,
        });
      }
      await resolveRoleRequest(req.uid, decision);
      await onRefreshAll();
      setNotice(
        decision === 'approved'
          ? `Approved ${req.name} as a Teacher!`
          : `Declined teacher request for ${req.name}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process teacher request.');
    }
  };

  const handleExportUsersReportCsv = () => {
    const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const headers = ['Name', 'Email', 'Role', 'Class', 'Status', 'Theory Done', 'Assignments Submitted', 'Quiz Average %', 'Attendance %'];
    const rows = users.map((u) => {
      const prog = allProgress.filter((p) => p.studentId === u.uid);
      const scores = prog.map((p) => p.score).filter((s): s is number => typeof s === 'number');
      const quizAvg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : '';
      const att = attendanceRecords.filter((r) => r.studentId === u.uid);
      const attPct = att.length
        ? Math.round((att.filter((r) => r.status === 'present' || r.status === 'late').length / att.length) * 100)
        : '';
      return [
        u.name,
        u.email,
        u.role,
        classes.find((c) => c.id === u.classId)?.className || u.classId || '',
        u.status,
        prog.filter((p) => p.theoryCompleted).length,
        prog.filter((p) => p.assignmentSubmitted).length,
        quizAvg,
        attPct,
      ];
    });
    const csv = [headers, ...rows].map((row) => row.map(escape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skillx_users_report_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSyllabusCommitted = async (result?: SyllabusCommitResult) => {
    await onRefreshAll();
    if (result?.syllabusId) {
      setFilterClassId(result.classId);
      setFilterSyllabusId(result.syllabusId);
      setFilterStatus('all');
      setDayViewMode('syllabus');
      if (result.firstLessonId) {
        setPreviewLessonId(result.firstLessonId);
        setPreviewLessonTab('all');
      }
      onChangeNav('daily_content');
      setNotice('New syllabus added safely — all previous syllabi remain preserved! Opened Day 1.');
    }
  };

  const handlePreparePendingDays = async () => {
    const pending = filteredLessons
      .filter((l) => !l.hook || !l.practicalActivity || !l.quizQuestions?.length || l.videoStatus !== 'ready')
      .slice(0, 5);
    if (!pending.length) {
      setNotice('All visible days already have Theory, Practical, Quiz & Video Script prepared!');
      return;
    }
    setBatchPreparing(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      let done = 0;
      for (const l of pending) {
        setBatchStatus(`Preparing Day ${l.dayNumber}: ${l.title} (${done + 1}/${pending.length})...`);
        const clsName = classes.find((c) => c.id === l.classId)?.className || 'Class 4';
        const subName = subjects.find((s) => s.id === l.subjectId)?.subjectName || 'Artificial Intelligence';
        const sylCtx = syllabi.find((s) => s.id === l.syllabusId)?.extractedSummary || '';
        const { lesson: generated } = await apiGenerateLesson({
          className: clsName,
          subjectName: subName,
          syllabusContext: sylCtx,
          chapterName: l.chapterName || 'Chapter',
          dayNumber: l.dayNumber,
          topicName: l.topicName || l.title,
          subtopic: l.subtopic || l.title,
          learningObjective: l.learningObjective,
        });
        const merged = {
          ...l,
          ...generated,
          practicalActivity: mergePracticalPreservingMeta(
            l.practicalActivity,
            generated.practicalActivity
          ),
        };
        const [assignPacket, videoPacket] = await Promise.all([
          apiGenerateAssignment({
            className: clsName,
            subjectName: subName,
            lesson: merged as unknown as Record<string, unknown>,
          }),
          apiGenerateVideo({
            className: clsName,
            subjectName: subName,
            lesson: merged as unknown as Record<string, unknown>,
          }),
        ]);
        const assignRes = assignPacket.result;
        const vidRes = videoPacket.video;
        const { assignment: nextAssign, answerKey: nextKey } = buildTwoLevelAssignmentPayload({
          lessonId: l.id,
          classId: l.classId,
          className: clsName,
          result: assignRes,
        });
        await Promise.all([
          saveAssignment(nextAssign),
          saveAnswerKey(nextKey),
          saveVideoContent({
            lessonId: l.id,
            classId: l.classId,
            durationMinutes: vidRes.durationMinutes,
            voiceoverTone: vidRes.voiceoverTone,
            status: 'published',
            scenes: vidRes.scenes,
          }),
          saveLesson(
            {
              ...merged,
              classId: l.classId,
              subjectId: l.subjectId,
              chapterId: l.chapterId,
              dayNumber: l.dayNumber,
              title: String(merged.title || l.title),
              status: 'published',
              assignmentStatus: 'ready',
              videoStatus: 'ready',
              versionNumber: (l.versionNumber || 1) + 1,
              updatedBy: actor.uid,
              updatedByName: actor.name,
            },
            l.id,
            { label: 'Batch Prepared Bundle', authorId: actor.uid, authorName: actor.name }
          ),
        ]);
        done += 1;
      }
      await onRefreshAll();
      setNotice(`Prepared Theory, Practical, Quiz, Video Script & Assignment for ${done} day${done === 1 ? '' : 's'}!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Batch preparation stopped early.');
      await onRefreshAll();
    } finally {
      setBatchPreparing(false);
      setBatchStatus('');
    }
  };

  const handleDownloadWeeklyWorksheet = async () => {
    if (!filteredLessons.length) {
      setErrorMsg('No lessons available to build a weekly worksheet.');
      return;
    }
    setWeeklyGenerating(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const firstLesson = filteredLessons[0];
      const weekLessons = filteredLessons
        .filter((l) => l.classId === firstLesson.classId && l.subjectId === firstLesson.subjectId)
        .sort((a, b) => a.dayNumber - b.dayNumber)
        .slice(0, 2);
      const selected = weekLessons.length ? weekLessons : [firstLesson];
      const clsName = classes.find((c) => c.id === selected[0].classId)?.className || 'Class 4';
      const subName = subjects.find((s) => s.id === selected[0].subjectId)?.subjectName || 'Artificial Intelligence';
      const dayNums = selected.map((l) => l.dayNumber);
      const weekLabel =
        dayNums.length > 1
          ? `Week 1 · Days ${dayNums[0]}–${dayNums[dayNums.length - 1]}`
          : `Week 1 · Day ${dayNums[0]}`;
      const { worksheet } = await apiGenerateWeeklyAssignment({
        className: clsName,
        subjectName: subName,
        weekLabel,
        lessons: selected,
      });
      await saveWeeklyWorksheet({
        lessonId: selected[0].id,
        classId: selected[0].classId,
        status: 'published',
        worksheet,
      });
      await downloadWeeklyWorksheetPdf(worksheet, clsName, subName);
      setNotice(`Saved to cloud & downloaded questions-only Sunday Weekly PDF (${worksheet.weekLabel})!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate Sunday Weekly PDF.');
    } finally {
      setWeeklyGenerating(false);
    }
  };

  const handlePublishAllReady = async () => {
    if (!readyUnpublishedLessons.length) return;
    setPublishingReady(true);
    setErrorMsg(null);
    setNotice(null);
    let synced = 0;
    try {
      for (const l of readyUnpublishedLessons) {
        await publishLessonBundle(l, { uid: actor.uid, name: actor.name });
        synced += 1;
      }
      await onRefreshAll();
      setNotice(`Published ${synced} ready lesson${synced === 1 ? '' : 's'} — now live in Student View & Student Portal!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not publish all ready lessons.');
      await onRefreshAll();
    } finally {
      setPublishingReady(false);
    }
  };

  const handleLoadRoadmapForFilter = async () => {
    const targetClassId =
      filterClassId !== 'all' ? filterClassId : classes[0]?.id || 'class_4';
    const targetClassName =
      classes.find((c) => c.id === targetClassId)?.className || 'Class 4';
    setLoadingRoadmap(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      let targetSubject = subjects.find((s) => s.classId === targetClassId);
      let targetSubjectId = targetSubject?.id || '';
      let targetSubjectName = targetSubject?.subjectName || 'Artificial Intelligence';
      if (!targetSubjectId) {
        targetSubjectId = await saveSubject({
          classId: targetClassId,
          subjectName: targetSubjectName,
          code: `AI-${targetClassName.replace(/\D+/g, '') || 'X'}`,
          description: 'AI Explorer (Basic Intro & Tools) followed by AI Creator (Python & AI Projects).',
          isActive: true,
          orderIndex: 1,
        });
      }
      const res = await seedOrderedAICourseRoadmap({
        classId: targetClassId,
        className: targetClassName,
        subjectId: targetSubjectId,
        subjectName: targetSubjectName,
        existingLessons: lessons,
        actor: { uid: actor.uid, name: actor.name },
      });
      await onRefreshAll();
      setFilterClassId(targetClassId);
      setNotice(
        `Loaded ${res.createdLessons} ordered day-wise session${res.createdLessons === 1 ? '' : 's'} for ${targetClassName} (AI Explorer → AI Creator)${res.skippedDays ? ` · Kept ${res.skippedDays} existing day(s).` : '!'}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load roadmap.');
    } finally {
      setLoadingRoadmap(false);
    }
  };

  const previewLesson = previewLessonId ? lessons.find((l) => l.id === previewLessonId) : null;

  return (
    <div className="space-y-6">
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm px-4 py-3 rounded-lg flex flex-wrap items-center justify-between gap-3">
          <span>{notice}</span>
          {noticeWaUrl && (
            <a
              href={noticeWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#16A34A] text-white text-xs font-semibold rounded-lg hover:bg-emerald-700"
            >
              <Share2 className="w-3.5 h-3.5" />
              Send to {OFFICIAL_BATCH_GROUP_NAME}
            </a>
          )}
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm px-4 py-3 rounded-lg">
          {errorMsg}
        </div>
      )}

      {/* OVERVIEW */}
      {activeNav === 'overview' && (
        <div className="space-y-6">
          {isAdmin && classes.length === 0 && (
            <div className="bg-[#0B1B4A] text-white rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold mb-1">Welcome to NATTON SkillX Junior</h2>
                <p className="text-sm text-slate-300">
                  Initialize Classes 4–9, core subjects, and complete sample published AI lessons (with PPT decks, video scripts, and hidden answer keys) in one click.
                </p>
              </div>
              <button
                onClick={() => void handleSeed()}
                disabled={seeding}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#00A8E8] text-[#06102E] text-sm font-semibold rounded-lg hover:bg-sky-300 cursor-pointer disabled:opacity-60"
              >
                {seeding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                {seeding ? 'Loading Starter Data...' : 'Load Starter Classes 4–9'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Classes', val: classes.length, dot: 'bg-[#0B1B4A]' },
              { label: 'Total Subjects', val: subjects.length, dot: 'bg-[#00A8E8]' },
              { label: 'Chapters', val: chapters.length, dot: 'bg-[#F15A29]' },
              { label: 'Topics', val: topics.length, dot: 'bg-[#7CB518]' },
              { label: 'Total Lessons', val: lessons.length, dot: 'bg-[#0B1B4A]' },
              { label: 'Published Lessons', val: publishedCount, dot: 'bg-[#7CB518]' },
              { label: 'Draft Lessons', val: draftCount, dot: 'bg-[#FBB03B]' },
              { label: 'Assignments Ready', val: assignmentReadyCount, dot: 'bg-[#00A8E8]' },
              { label: 'Students', val: students.length, dot: 'bg-[#0284C7]' },
              { label: 'Teachers & Admins', val: teachers.length, dot: 'bg-[#F15A29]' },
              { label: 'Uploaded Syllabi', val: syllabi.length, dot: 'bg-[#0B1B4A]' },
              { label: 'Lesson Completion', val: `${completionPct}%`, dot: 'bg-[#7CB518]' },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
                <div className={`h-1 w-full ${kpi.dot}`} />
                <div className="p-5">
                  <div className="text-xs text-slate-500 mb-1">{kpi.label}</div>
                  <div className="font-display text-2xl font-bold text-[#0B1B4A] tabular-nums">{kpi.val}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200/80 rounded-2xl p-6">
            <h3 className="font-display text-base font-bold text-[#0B1B4A] mb-4">
              Lessons by Class (Published vs Draft)
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                  <Tooltip />
                  <Bar dataKey="Published" fill="#0B1B4A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Draft" fill="#00A8E8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* COURSE OVERVIEW (Admin Panel) */}
      {activeNav === 'course_overview' && (
        <AdminCourseOverviewPanel
          classes={classes}
          subjects={subjects}
          chapters={chapters}
          lessons={lessons}
          actor={{ uid: actor.uid, name: actor.name }}
          onPreviewLesson={(lessonId) => {
            setPreviewLessonTab('all');
            setPreviewLessonId(lessonId);
            onChangeNav('daily_content');
          }}
          onRefreshAll={onRefreshAll}
        />
      )}

      {/* DAILY CONTENT MATRIX */}
      {activeNav === 'daily_content' && previewLesson && (
        <LessonViewer
          lesson={previewLesson}
          classNameLabel={classes.find((c) => c.id === previewLesson.classId)?.className || 'Class 4'}
          subjectNameLabel={subjects.find((s) => s.id === previewLesson.subjectId)?.subjectName || 'Artificial Intelligence'}
          syllabusContext={syllabi.find((s) => s.id === previewLesson.syllabusId)?.extractedSummary || ''}
          syllabusTitle={syllabi.find((s) => s.id === previewLesson.syllabusId)?.fileName || ''}
          chapterLessons={lessons.filter(
            (l) => l.subjectId === previewLesson.subjectId && l.chapterId === previewLesson.chapterId
          )}
          allSubjectLessons={lessons.filter(
            (l) => l.classId === previewLesson.classId && l.subjectId === previewLesson.subjectId
          )}
          onSelectLesson={(lessonId, nextTab) => {
            setPreviewLessonTab(nextTab || 'all');
            setPreviewLessonId(lessonId);
          }}
          actorName={actor.name}
          totalDaysInSubject={lessons.filter((l) => l.subjectId === previewLesson.subjectId).length || 1}
          completedDaysCount={0}
          progress={allProgress.find((p) => p.studentId === actor.uid && p.lessonId === previewLesson.id) || null}
          studentId={actor.uid}
          isStaff={true}
          initialTab={previewLessonTab}
          onTabChange={setPreviewLessonTab}
          onBack={() => setPreviewLessonId(null)}
          onOpenEditor={() => setEditingLesson(previewLesson)}
          onProgressUpdated={() => void onRefreshAll()}
        />
      )}

      {activeNav === 'daily_content' && !previewLesson && (
        <div className="space-y-4">
          {/* Day-Wise 2-Hour Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-medium text-slate-500">Total 2-Hour Days</div>
              <div className="font-display text-2xl font-bold text-[#0B1B4A] tabular-nums mt-0.5">
                {classScopeLessons.length}
              </div>
            </div>
            <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-4">
              <div className="text-[11px] font-medium text-emerald-700">Completed</div>
              <div className="font-display text-2xl font-bold text-emerald-800 tabular-nums mt-0.5">
                {completedDaysTotal}
              </div>
            </div>
            <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-4">
              <div className="text-[11px] font-medium text-amber-800">On-Process</div>
              <div className="font-display text-2xl font-bold text-amber-900 tabular-nums mt-0.5">
                {onProcessDaysTotal}
              </div>
            </div>
            <div className="bg-sky-50/60 border border-sky-200 rounded-xl p-4">
              <div className="text-[11px] font-medium text-[#0284C7]">2-Level Quizzes Ready</div>
              <div className="font-display text-2xl font-bold text-[#0284C7] tabular-nums mt-0.5">
                {twoLevelQuizReadyTotal}
                <span className="text-xs font-medium text-slate-500 ml-1">/ {classScopeLessons.length}</span>
              </div>
            </div>
          </div>

          {readyUnpublishedLessons.length > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-emerald-900">
                <strong>{readyUnpublishedLessons.length} ready lesson{readyUnpublishedLessons.length === 1 ? '' : 's'}</strong> can be synced live to all students in the Student View &amp; Student Portal.
              </div>
              <button
                type="button"
                onClick={() => void handlePublishAllReady()}
                disabled={publishingReady || batchPreparing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800 cursor-pointer disabled:opacity-60"
              >
                {publishingReady ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                {publishingReady ? 'Publishing...' : 'Sync Ready to Student View'}
              </button>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={filterClassId}
                onChange={(e) => setFilterClassId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-[#F8FAFC]"
              >
                <option value="all">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.className}</option>
                ))}
              </select>
              <select
                value={filterSyllabusId}
                onChange={(e) => setFilterSyllabusId(e.target.value)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-[#F8FAFC] max-w-[240px]"
              >
                <option value="all">All Uploaded Syllabi ({syllabi.length})</option>
                {syllabi.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fileName}
                  </option>
                ))}
                <option value="__unlinked__">Roadmap / Manual Days</option>
              </select>
              <select
                value={filterTrack}
                onChange={(e) => setFilterTrack(e.target.value as 'all' | CourseTrackId)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-[#F8FAFC]"
              >
                <option value="all">All Tracks (Explorer → Creator)</option>
                <option value="ai_explorer">Track 1: AI Explorer (Intro &amp; Tools)</option>
                <option value="ai_creator">Track 2: AI Creator (Python &amp; Projects)</option>
              </select>
              <select
                value={filterTeachingStatus}
                onChange={(e) => setFilterTeachingStatus(e.target.value as 'all' | TeachingProgressStatus)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-[#F8FAFC]"
              >
                <option value="all">All Class Progress</option>
                <option value="on_process">On-Process</option>
                <option value="completed">Completed</option>
              </select>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-[#F8FAFC]"
              >
                <option value="all">All Content Status</option>
                <option value="published">Published</option>
                <option value="ready">Ready</option>
                <option value="draft">Draft</option>
                <option value="updated">Updated</option>
              </select>
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setDayViewMode('syllabus')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    dayViewMode === 'syllabus' ? 'bg-white text-[#0B1B4A] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  By Syllabus
                </button>
                <button
                  type="button"
                  onClick={() => setDayViewMode('calendar')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    dayViewMode === 'calendar' ? 'bg-white text-[#0B1B4A] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  2-Hr Calendar
                </button>
                <button
                  type="button"
                  onClick={() => setDayViewMode('table')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    dayViewMode === 'table' ? 'bg-white text-[#0B1B4A] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  Table
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={buildAllCoveredTopicsWhatsAppUrl(
                  filteredLessons,
                  filterClassId === 'all'
                    ? undefined
                    : classes.find((c) => c.id === filterClassId)?.className
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#16A34A] text-white text-xs font-semibold rounded-lg hover:bg-emerald-700"
                title={`Send covered topics to ${OFFICIAL_BATCH_GROUP_NAME} (+91 ${OFFICIAL_TEACHER_PHONE})`}
              >
                <Share2 className="w-3.5 h-3.5" />
                Send to {OFFICIAL_BATCH_GROUP_NAME}
              </a>
              <button
                onClick={() => void handleDownloadWeeklyWorksheet()}
                disabled={weeklyGenerating || batchPreparing || filteredLessons.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-200 text-[#0B1B4A] text-xs font-semibold rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                {weeklyGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                {weeklyGenerating ? 'Building PDF...' : 'Sunday Weekly PDF'}
              </button>
              <button
                onClick={() => void handlePreparePendingDays()}
                disabled={batchPreparing || weeklyGenerating || filteredLessons.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-50 border border-sky-200 text-[#0284C7] text-xs font-semibold rounded-lg hover:bg-sky-100 cursor-pointer disabled:opacity-50"
              >
                {batchPreparing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {batchPreparing ? batchStatus || 'Preparing...' : 'Prepare Pending Days'}
              </button>
              <button
                type="button"
                onClick={() => void handleLoadRoadmapForFilter()}
                disabled={loadingRoadmap || batchPreparing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold rounded-lg hover:bg-amber-100 cursor-pointer disabled:opacity-50"
              >
                {loadingRoadmap ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {loadingRoadmap ? 'Loading...' : 'Load Explorer → Creator'}
              </button>
              <button
                onClick={() => setShowAddDay((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B1B4A] text-white text-xs font-medium rounded-lg hover:bg-[#132866] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Day
              </button>
            </div>
          </div>

          {showAddDay && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="text-xs font-bold text-[#0B1B4A] flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#0284C7]" />
                Add New 2-Hour Day-Wise Session
              </div>
              <div className="grid sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">Day #</label>
                  <input
                    type="number"
                    min={1}
                    value={newDayNum}
                    onChange={(e) => setNewDayNum(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">Class</label>
                  <select
                    value={newDayClassId}
                    onChange={(e) => setNewDayClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  >
                    {classes.map((c) => <option key={c.id} value={c.id}>{c.className}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs text-slate-500 mb-1">Subject</label>
                  <select
                    value={newDaySubjectId}
                    onChange={(e) => setNewDaySubjectId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  >
                    {subjects.filter((s) => s.classId === newDayClassId).map((s) => (
                      <option key={s.id} value={s.id}>{s.subjectName}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs text-slate-500 mb-1">Main Topic Title</label>
                  <input
                    type="text"
                    value={newDayTitle}
                    onChange={(e) => setNewDayTitle(e.target.value)}
                    placeholder="e.g., How AI Sees Pictures"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">Class Status</label>
                  <select
                    value={newDayTeachingStatus}
                    onChange={(e) => setNewDayTeachingStatus(e.target.value as TeachingProgressStatus)}
                    className="w-full px-2.5 py-2 text-xs font-semibold border border-slate-200 rounded-lg"
                  >
                    <option value="on_process">On-Process</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </div>
              <div className="grid sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-3">
                  <label className="block text-xs text-slate-500 mb-1">Sub-Topics (comma-separated)</label>
                  <input
                    type="text"
                    value={newDaySubtopic}
                    onChange={(e) => setNewDaySubtopic(e.target.value)}
                    placeholder="Pixels, Patterns, Labels"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs text-slate-500 mb-1">Date &amp; 2-Hr Timing</label>
                  <input
                    type="text"
                    value={newDaySchedule}
                    onChange={(e) => setNewDaySchedule(e.target.value)}
                    placeholder="Sat, 02 Jan · 4 PM–6 PM"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">Hour 1 Topic</label>
                  <input
                    type="text"
                    value={newDayHour1}
                    onChange={(e) => setNewDayHour1(e.target.value)}
                    placeholder="Concept & Examples"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">Hour 2 Topic</label>
                  <input
                    type="text"
                    value={newDayHour2}
                    onChange={(e) => setNewDayHour2(e.target.value)}
                    placeholder="Task & 2-Level Quiz"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    onClick={() => void handleCreateDay()}
                    className="w-full px-4 py-2 bg-[#0B1B4A] text-white text-sm font-medium rounded-lg cursor-pointer"
                  >
                    Create Day
                  </button>
                </div>
              </div>
            </div>
          )}

          {dayViewMode === 'syllabus' ? (
            groupedBySyllabus.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
                No lessons match your filters. Upload a syllabus or add a day to get started.
              </div>
            ) : (
              <div className="space-y-6">
                {groupedBySyllabus.map((group) => {
                  const completedInGroup = group.lessons.filter(
                    (l) => getLessonTeachingStatus(l) === 'completed'
                  ).length;
                  return (
                    <section
                      key={group.key}
                      className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs"
                    >
                      <div className="px-5 py-4 bg-[#0B1B4A] text-white flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 max-w-3xl">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-sky-300">
                            <span>Uploaded Syllabus Heading</span>
                            {group.meta && (
                              <>
                                <span>·</span>
                                <span className="text-sky-200/80">{group.meta}</span>
                              </>
                            )}
                          </div>
                          <h3 className="font-display text-lg font-bold text-white">
                            {group.title}
                          </h3>
                          {group.summary && (
                            <p className="text-xs text-slate-200/90 leading-relaxed line-clamp-2">
                              {group.summary}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2.5 py-1 text-xs font-semibold bg-white/15 border border-white/20 rounded-lg tabular-nums">
                            {group.lessons.length} day{group.lessons.length === 1 ? '' : 's'} · {completedInGroup} done
                          </span>
                        </div>
                      </div>

                      <div className="p-4 sm:p-5 grid md:grid-cols-2 gap-4 bg-[#F8FAFC]">
                        {group.lessons.map((l) => {
                          const status = getLessonTeachingStatus(l);
                          const plan = getLessonSessionPlan(l);
                          const quizLabel = formatQuizBadge(l);
                          const hasTwoLevel = getQuizByLevel(l).hasTwoLevels;
                          const summaryText =
                            l.learningObjective ||
                            l.recap?.[0] ||
                            l.conceptIntro ||
                            l.definition ||
                            `2-hour lesson on ${l.title}.`;
                          return (
                            <div
                              key={l.id}
                              className={`bg-white border rounded-xl p-4 space-y-3 ${
                                status === 'completed' ? 'border-emerald-200' : 'border-slate-200'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#0284C7]">
                                    <span className="font-bold">Day {l.dayNumber}</span>
                                    <span
                                      className={`font-sans text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                        getLessonWeekendLabel(l) === 'Saturday'
                                          ? 'bg-sky-50 text-[#0284C7]'
                                          : 'bg-orange-50 text-[#F15A29]'
                                      }`}
                                    >
                                      {getLessonWeekendLabel(l)}
                                    </span>
                                    {l.scheduledDate && (
                                      <span className="text-slate-500">· {l.scheduledDate}</span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPreviewLessonTab('all');
                                      setPreviewLessonId(l.id);
                                    }}
                                    className="text-left font-display text-sm sm:text-base font-bold text-[#0B1B4A] hover:text-[#0284C7] hover:underline mt-0.5 cursor-pointer"
                                  >
                                    {l.title}
                                  </button>
                                </div>
                                <select
                                  value={status}
                                  disabled={updatingStatusId === l.id}
                                  onChange={(e) =>
                                    void handleTeachingStatusChange(
                                      l,
                                      e.target.value as TeachingProgressStatus
                                    )
                                  }
                                  className={`px-2 py-1 text-[11px] font-semibold border rounded-md cursor-pointer shrink-0 ${
                                    status === 'completed'
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                      : 'bg-amber-50 border-amber-300 text-amber-800'
                                  }`}
                                >
                                  <option value="on_process">Not Covered (On-Process)</option>
                                  <option value="completed">Covered (Completed) ✓</option>
                                </select>
                              </div>

                              <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                                <strong className="text-[#0B1B4A]">Summary:</strong> {summaryText}
                              </p>

                              <div className="grid sm:grid-cols-2 gap-2 text-[11px]">
                                <div className="bg-sky-50/70 border border-sky-100 rounded-lg px-2.5 py-2">
                                  <div className="font-bold text-[#0284C7]">Hour 1</div>
                                  <div className="text-slate-700 truncate">{plan.hour1.title}</div>
                                </div>
                                <div className="bg-orange-50/60 border border-orange-100 rounded-lg px-2.5 py-2">
                                  <div className="font-bold text-[#F15A29]">Hour 2</div>
                                  <div className="text-slate-700 truncate">{plan.hour2.title}</div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                  <span
                                    className={
                                      l.assignmentStatus === 'ready'
                                        ? 'text-emerald-700 font-semibold'
                                        : 'text-slate-400'
                                    }
                                  >
                                    Assignment: {l.assignmentStatus === 'ready' ? 'Ready' : 'Pending'}
                                  </span>
                                  <span
                                    className={
                                      hasTwoLevel
                                        ? 'text-[#0284C7] font-semibold'
                                        : quizLabel !== 'Pending'
                                          ? 'text-amber-700 font-semibold'
                                          : 'text-slate-400'
                                    }
                                  >
                                    Quiz: {quizLabel}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  {status === 'completed' && (
                                    <a
                                      href={buildSingleCoveredTopicWhatsAppUrl(
                                        l,
                                        classes.find((c) => c.id === l.classId)?.className,
                                        subjects.find((s) => s.id === l.subjectId)?.subjectName
                                      )}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-md hover:bg-emerald-100"
                                      title={`Share to ${OFFICIAL_BATCH_GROUP_NAME} (+91 ${OFFICIAL_TEACHER_PHONE})`}
                                    >
                                      <Share2 className="w-3 h-3" />
                                      Share Group
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPreviewLessonTab('video');
                                      setPreviewLessonId(l.id);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-sky-50 border border-sky-200 text-[#0284C7] rounded-md hover:bg-sky-100 cursor-pointer"
                                    title="Watch 30s Chiku & Anaya Mascot Video"
                                  >
                                    <Play className="w-3 h-3" />
                                    30s Video
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPreviewLessonTab('all');
                                      setPreviewLessonId(l.id);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#0B1B4A] text-white rounded-md hover:bg-[#132866] cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    Open
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            )
          ) : dayViewMode === 'calendar' ? (
            filteredLessons.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
                No lessons match your filters. Upload a syllabus or add a day to get started.
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-4">
                {filteredLessons.map((l) => {
                  const status = getLessonTeachingStatus(l);
                  const plan = getLessonSessionPlan(l);
                  const clsName = classes.find((c) => c.id === l.classId)?.className || l.classId;
                  const quizLabel = formatQuizBadge(l);
                  const hasTwoLevel = getQuizByLevel(l).hasTwoLevels;
                  const trackInfo = classifyLessonTrack(l, chapterMap.get(l.chapterId));
                  return (
                    <div
                      key={l.id}
                      className={`bg-white border rounded-2xl overflow-hidden flex flex-col justify-between ${
                        status === 'completed' ? 'border-emerald-200' : 'border-slate-200'
                      }`}
                    >
                      <div className={`h-1 w-full ${status === 'completed' ? 'bg-emerald-500' : trackInfo.trackId === 'ai_creator' ? 'bg-[#F15A29]' : 'bg-[#0284C7]'}`} />
                      <div className="p-5 space-y-3.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#0284C7]">
                              <span className="font-bold">Day {l.dayNumber}</span>
                              <span className="font-sans text-slate-500">· {clsName}</span>
                              <span
                                className={`font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                  trackInfo.trackId === 'ai_creator'
                                    ? 'bg-orange-50 text-[#F15A29]'
                                    : 'bg-sky-50 text-[#0284C7]'
                                }`}
                              >
                                {trackInfo.trackLabel} · {trackInfo.stageLabel}
                              </span>
                              {l.scheduledDate && (
                                <span className="text-slate-600">· {l.scheduledDate}</span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewLessonTab('all');
                                setPreviewLessonId(l.id);
                              }}
                              className="text-left font-display text-base font-bold text-[#0B1B4A] hover:text-[#0284C7] hover:underline mt-0.5 cursor-pointer"
                            >
                              {l.title}
                            </button>
                            {l.subtopic && (
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                Sub-topics: {l.subtopic}
                              </div>
                            )}
                          </div>
                          <select
                            value={status}
                            disabled={updatingStatusId === l.id}
                            onChange={(e) => void handleTeachingStatusChange(l, e.target.value as TeachingProgressStatus)}
                            className={`px-2.5 py-1 text-xs font-semibold border rounded-lg cursor-pointer shrink-0 ${
                              status === 'completed'
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : 'bg-amber-50 border-amber-300 text-amber-800'
                            }`}
                          >
                            <option value="on_process">Not Covered (On-Process)</option>
                            <option value="completed">Covered (Completed) ✓</option>
                          </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <div className="bg-[#F8FBFF] border border-sky-100 rounded-lg p-3 space-y-1">
                            <div className="font-bold text-[#0284C7] flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              Hour 1 ({plan.hour1.durationMinutes || 60}m)
                            </div>
                            <div className="font-semibold text-[#0B1B4A] line-clamp-1">
                              {plan.hour1.title}
                            </div>
                            {plan.hour1.subtopics.length > 0 && (
                              <div className="text-[11px] text-slate-600 line-clamp-2">
                                {plan.hour1.subtopics.join(' · ')}
                              </div>
                            )}
                          </div>
                          <div className="bg-orange-50/40 border border-orange-100 rounded-lg p-3 space-y-1">
                            <div className="font-bold text-[#F15A29] flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              Hour 2 ({plan.hour2.durationMinutes || 60}m)
                            </div>
                            <div className="font-semibold text-[#0B1B4A] line-clamp-1">
                              {plan.hour2.title}
                            </div>
                            {plan.hour2.subtopics.length > 0 && (
                              <div className="text-[11px] text-slate-600 line-clamp-2">
                                {plan.hour2.subtopics.join(' · ')}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className={l.assignmentStatus === 'ready' ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                              Assignment: {l.assignmentStatus === 'ready' ? 'Ready' : 'Pending'}
                            </span>
                            <span className={hasTwoLevel ? 'text-[#0284C7] font-semibold' : quizLabel !== 'Pending' ? 'text-amber-700 font-semibold' : 'text-slate-400'}>
                              Quiz: {quizLabel}
                            </span>
                            <span className="capitalize text-slate-500">
                              {l.status}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewLessonTab('all');
                                setPreviewLessonId(l.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#0B1B4A] text-white rounded-md hover:bg-[#132866] cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingLesson(l)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0B1B4A] border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => void deleteLesson(l.id).then(onRefreshAll)}
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                                aria-label="Delete lesson"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-medium">Day</th>
                      <th className="px-4 py-3 font-medium">Schedule</th>
                      <th className="px-4 py-3 font-medium">Topic &amp; 2-Hour Coverage</th>
                      <th className="px-4 py-3 font-medium">Class Status</th>
                      <th className="px-4 py-3 font-medium">Theory</th>
                      <th className="px-4 py-3 font-medium">Practical</th>
                      <th className="px-4 py-3 font-medium">2-Level Quiz</th>
                      <th className="px-4 py-3 font-medium">Assignment</th>
                      <th className="px-4 py-3 font-medium">Content</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLessons.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-5 py-10 text-center text-slate-500">
                          No lessons match your filters. Upload a syllabus or add a day to get started.
                        </td>
                      </tr>
                    ) : (
                      filteredLessons.map((l) => {
                        const tStatus = getLessonTeachingStatus(l);
                        const plan = getLessonSessionPlan(l);
                        const quizLabel = formatQuizBadge(l);
                        const trackInfo = classifyLessonTrack(l, chapterMap.get(l.chapterId));
                        return (
                          <tr key={l.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-mono text-xs font-medium text-[#0284C7] tabular-nums">
                              {l.dayNumber}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                              {l.scheduledDate || '2-Hr Session'}
                            </td>
                            <td className="px-4 py-3 max-w-[260px]">
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                    trackInfo.trackId === 'ai_creator'
                                      ? 'bg-orange-50 text-[#F15A29]'
                                      : 'bg-sky-50 text-[#0284C7]'
                                  }`}
                                >
                                  {trackInfo.trackLabel} · {trackInfo.stageLabel}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewLessonTab('all');
                                  setPreviewLessonId(l.id);
                                }}
                                className="text-left font-medium text-[#0B1B4A] hover:text-[#0284C7] hover:underline truncate max-w-full block cursor-pointer"
                                title="Open complete lesson page"
                              >
                                {l.title}
                              </button>
                              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                <span className="text-[#0284C7] font-medium">H1:</span> {plan.hour1.title} ·{' '}
                                <span className="text-[#F15A29] font-medium">H2:</span> {plan.hour2.title}
                              </div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <select
                                value={tStatus}
                                disabled={updatingStatusId === l.id}
                                onChange={(e) => void handleTeachingStatusChange(l, e.target.value as TeachingProgressStatus)}
                                className={`px-2 py-1 text-xs font-semibold border rounded-md cursor-pointer ${
                                  tStatus === 'completed'
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                    : 'bg-amber-50 border-amber-300 text-amber-800'
                                }`}
                              >
                                <option value="on_process">On-Process</option>
                                <option value="completed">Completed</option>
                              </select>
                            </td>
                            <td className={`px-4 py-3 text-xs ${l.hook ? 'text-emerald-700 font-medium' : 'text-slate-400'}`}>
                              {l.hook ? 'Ready' : 'Pending'}
                            </td>
                            <td className={`px-4 py-3 text-xs ${hasRealPracticalLab(l) ? 'text-emerald-700 font-medium' : 'text-slate-400'}`}>
                              {hasRealPracticalLab(l) ? 'Ready' : 'Pending'}
                            </td>
                            <td className={`px-4 py-3 text-xs font-mono whitespace-nowrap ${quizLabel !== 'Pending' ? 'text-[#0284C7] font-semibold' : 'text-slate-400'}`}>
                              {quizLabel}
                            </td>
                            <td className={`px-4 py-3 text-xs ${l.assignmentStatus === 'ready' ? 'text-emerald-700 font-medium' : 'text-slate-400'}`}>
                              {l.assignmentStatus === 'ready' ? 'Ready' : 'Pending'}
                            </td>
                            <td className="px-4 py-3 text-xs font-medium capitalize text-slate-700">
                              {l.status}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                onClick={() => {
                                  setPreviewLessonTab('all');
                                  setPreviewLessonId(l.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#0B1B4A] text-white rounded-md hover:bg-[#132866] mr-1.5 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                View
                              </button>
                              <button
                                onClick={() => setEditingLesson(l)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0B1B4A] border border-slate-200 rounded-md hover:bg-slate-100 mr-1.5 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                              {isAdmin && (
                                <button
                                  onClick={() => void deleteLesson(l.id).then(onRefreshAll)}
                                  className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                                  aria-label="Delete lesson"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SYLLABUS MANAGER */}
      {activeNav === 'syllabus' && (
        <div className="space-y-6">
          <SyllabusUploadPanel
            classes={classes}
            subjects={subjects}
            actor={actor}
            onCommitted={(res) => void handleSyllabusCommitted(res)}
          />
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h3 className="font-display font-bold text-[#0B1B4A]">Uploaded Syllabi ({syllabi.length})</h3>
            </div>
            <div className="divide-y divide-slate-100">
              {syllabi.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">No syllabi uploaded yet.</div>
              ) : (
                syllabi.map((s) => (
                  <div key={s.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0B1B4A]">{s.fileName}</div>
                      <div className="text-xs text-slate-500">
                        {s.fileType} · {s.academicYear} · {s.totalChapters ?? 0} chapters · {s.totalDays ?? 0} days
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setFilterSyllabusId(s.id);
                          setFilterClassId('all');
                          setDayViewMode('syllabus');
                          onChangeNav('daily_content');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-sky-50 border border-sky-200 text-[#0284C7] rounded-lg hover:bg-sky-100 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Open Days
                      </button>
                      {isAdmin && (
                        <button
                          onClick={() => void deleteSyllabusRecord(s.id).then(onRefreshAll)}
                          className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label="Delete syllabus"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* CLASSES & SUBJECTS */}
      {activeNav === 'classes_subjects' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#0B1B4A]">Classes ({classes.length})</h2>
            {isAdmin && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="e.g., Class 10"
                  className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={newGradeNum}
                  onChange={(e) => setNewGradeNum(Number(e.target.value) || 10)}
                  className="w-20 px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                />
                <button
                  onClick={() => void handleAddClass()}
                  className="px-4 py-2 bg-[#0B1B4A] text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  Add
                </button>
              </div>
            )}
            <div className="divide-y divide-slate-100">
              {classes.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold text-[#0B1B4A]">{c.className}</div>
                    <div className="text-xs text-slate-500">{c.difficultyTier}</div>
                  </div>
                  {isAdmin && (
                    <button
                      onClick={() => void deleteClassLevel(c.id).then(onRefreshAll)}
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label={`Delete ${c.className}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#0B1B4A]">Subjects ({subjects.length})</h2>
            {isAdmin && (
              <div className="flex flex-wrap gap-2">
                <select
                  value={newSubjectClassId}
                  onChange={(e) => setNewSubjectClassId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.className}</option>)}
                </select>
                <input
                  type="text"
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="e.g., Robotics"
                  className="flex-1 min-w-[140px] px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <button
                  onClick={() => void handleAddSubject()}
                  className="px-4 py-2 bg-[#0B1B4A] text-white text-sm font-medium rounded-lg cursor-pointer"
                >
                  Add
                </button>
              </div>
            )}
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {subjects.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold text-[#0B1B4A]">{s.subjectName}</div>
                    <div className="text-xs text-slate-500">
                      {classes.find((c) => c.id === s.classId)?.className || s.classId}
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      onClick={() => void deleteSubject(s.id).then(onRefreshAll)}
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label={`Delete ${s.subjectName}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STUDENT REGISTER (placed BEFORE Attendance) */}
      {activeNav === 'student_register' && (
        <StudentRegisterPanel
          actor={actor}
          isAdmin={isAdmin}
          classes={classes}
          students={students}
          directory={studentDirectory}
          directorySynced={studentDirectorySynced}
          sessionPasswords={sessionPasswords}
          onUpdateSessionPasswords={saveStudentPasswords}
          onRemoveSessionPassword={removeStudentPassword}
          onRefresh={onRefreshAll}
        />
      )}

      {/* VIEW STUDENT REGISTER (separate tab with all info & Present/Absent counts) */}
      {activeNav === 'view_student_register' && (
        <ViewStudentRegisterPanel
          isAdmin={isAdmin}
          classes={classes}
          students={students}
          directory={studentDirectory}
          attendanceRecords={attendanceRecords}
          sessionPasswords={sessionPasswords}
          onUpdateSessionPasswords={saveStudentPasswords}
          onRefresh={onRefreshAll}
          onOpenAddRegister={() => onChangeNav('student_register')}
          onOpenStudentDetail={(student) => {
            setSelectedStudentTab('report');
            setSelectedStudent(student);
          }}
          onOpenStudentCertificate={(student) => {
            setSelectedStudentTab('certificate');
            setSelectedStudent(student);
          }}
          allProgress={allProgress}
          lessons={lessons}
        />
      )}

      {/* SUBMITTED ASSIGNMENTS (Name, Std, Questions & Answers across all devices) */}
      {activeNav === 'assignment_submissions' && (
        <AssignmentSubmissionsPanel
          classes={classes}
          lessons={lessons}
          users={users}
          studentDirectory={studentDirectory}
          allProgress={allProgress}
          onRefresh={onRefreshAll}
        />
      )}

      {/* ATTENDANCE (Date-wise only) */}
      {activeNav === 'attendance' && (
        <AttendancePanel
          actor={actor}
          classes={classes}
          students={students}
          studentDirectory={studentDirectory}
          attendanceRecords={attendanceRecords}
          attendanceSynced={attendanceSynced}
          onRefresh={onRefreshAll}
        />
      )}

      {/* CERTIFICATE BUILDER (Admin Panel only) */}
      {activeNav === 'certificate' && (
        <AdminCertificatePanel
          students={students}
          directory={studentDirectory}
          classes={classes}
          lessons={lessons}
          allProgress={allProgress}
        />
      )}

      {/* USERS & REPORTS */}
      {activeNav === 'users_reports' && (() => {
        const pendingTeacherReqs = roleRequests.filter(
          (r) => r.status === 'pending' && r.requestedRole === 'teacher'
        );
        const filteredUsers = users.filter((u) => {
          if (userRoleFilter === 'student' && u.role !== 'student') return false;
          if (userRoleFilter === 'staff' && u.role === 'student') return false;
          if (userClassFilter !== 'all' && (u.classId || 'class_4') !== userClassFilter) return false;
          if (userSearch.trim()) {
            const q = userSearch.trim().toLowerCase();
            return `${u.name} ${u.email} ${u.role}`.toLowerCase().includes(q);
          }
          return true;
        });

        return (
          <div className="space-y-5">
            {isAdmin && pendingTeacherReqs.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-3">
                <div className="text-sm font-bold text-[#0B1B4A]">
                  Pending Teacher Requests ({pendingTeacherReqs.length})
                </div>
                <div className="divide-y divide-amber-200/70">
                  {pendingTeacherReqs.map((req) => (
                    <div key={req.uid} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div>
                        <div className="font-semibold text-[#0B1B4A]">{req.name}</div>
                        <div className="text-xs text-slate-600">{req.email}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleTeacherRequestAction(req, 'approved')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve Teacher
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTeacherRequestAction(req, 'rejected')}
                          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                    Users, Assignments, Quizzes &amp; Attendance ({filteredUsers.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Manage student &amp; teacher accounts, review quiz scores and assignment submissions, and export reports.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBulkRegister(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-[#00C2FF]" />
                    Register Students
                  </button>
                  <button
                    type="button"
                    onClick={handleExportUsersReportCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 bg-white text-[#0B1B4A] rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV Report
                  </button>
                </div>
              </div>

              <div className="px-6 py-3 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center gap-3">
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search by name or email..."
                  className="flex-1 min-w-[180px] px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                />
                <select
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value as 'all' | 'student' | 'staff')}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">All Roles</option>
                  <option value="student">Students Only</option>
                  <option value="staff">Teachers &amp; Admins</option>
                </select>
                <select
                  value={userClassFilter}
                  onChange={(e) => setUserClassFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">All Classes (4–9)</option>
                  {allClasses.map((c) => (
                    <option key={c.id} value={c.id}>{c.className}</option>
                  ))}
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3 font-medium">Name</th>
                      <th className="px-4 py-3 font-medium">Class</th>
                      <th className="px-3 py-3 font-medium">Completed / PPT</th>
                      <th className="px-3 py-3 font-medium">Quiz Avg</th>
                      <th className="px-3 py-3 font-medium">Assignments</th>
                      <th className="px-3 py-3 font-medium">Attendance</th>
                      <th className="px-4 py-3 font-medium">Role</th>
                      <th className="px-5 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => {
                      const prog = allProgress.filter((p) => p.studentId === u.uid);
                      const done = prog.filter(
                        (p) =>
                          p.status === 'completed' ||
                          p.theoryCompleted ||
                          Boolean(p.assignmentSubmitted && (p.pptViewed || typeof p.score === 'number'))
                      ).length;
                      const pptViewed = prog.filter((p) => p.pptViewed).length;
                      const submitted = prog.filter((p) => p.assignmentSubmitted).length;
                      const scores = prog.map((p) => p.score).filter((s): s is number => typeof s === 'number');
                      const quizAvg = scores.length
                        ? `${Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)}%`
                        : '—';
                      const att = attendanceRecords.filter((r) => r.studentId === u.uid);
                      const attPct = att.length
                        ? `${Math.round((att.filter((r) => r.status === 'present' || r.status === 'late').length / att.length) * 100)}%`
                        : '—';
                      const isPendingTeacher = pendingTeacherReqs.some((r) => r.uid === u.uid);
                      return (
                        <tr key={u.uid} className="hover:bg-slate-50">
                          <td className="px-5 py-3">
                            <div className="font-medium text-[#0B1B4A] flex items-center gap-2">
                              {extractRegisterNumberFromUser(u, dirByUid.get(u.uid)) && (
                                <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-[#0284C7]">
                                  {extractRegisterNumberFromUser(u, dirByUid.get(u.uid))}
                                </span>
                              )}
                              {u.name}
                              {isPendingTeacher && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                  Teacher Req
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              {dirByUid.get(u.uid)?.schoolName ? `${dirByUid.get(u.uid)?.schoolName} · ` : ''}
                              {dirByUid.get(u.uid)?.username || extractRegisterNumberFromUser(u, dirByUid.get(u.uid)) || u.email}
                              {dirByUid.get(u.uid)?.phone ? ` · ${dirByUid.get(u.uid)?.phone}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {isAdmin ? (
                              <select
                                value={u.classId || 'class_4'}
                                onChange={(e) => void handleUserClassChange(u.uid, e.target.value)}
                                className="px-2 py-1 text-xs border border-slate-200 rounded-md bg-[#F8FAFC]"
                              >
                                {allClasses.map((c) => (
                                  <option key={c.id} value={c.id}>{c.className}</option>
                                ))}
                              </select>
                            ) : (
                              allClasses.find((c) => c.id === u.classId)?.className || '—'
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-xs tabular-nums">
                            {done}
                            <span className="text-slate-400"> / {pptViewed} PPT</span>
                          </td>
                          <td className="px-3 py-3 font-mono text-xs text-[#0284C7] font-semibold tabular-nums">{quizAvg}</td>
                          <td className="px-3 py-3 font-mono text-xs text-emerald-700 font-semibold tabular-nums">{submitted}</td>
                          <td className="px-3 py-3 font-mono text-xs tabular-nums">{attPct}</td>
                          <td className="px-4 py-3">
                            {isAdmin && u.uid !== actor.uid ? (
                              <select
                                value={u.role}
                                onChange={(e) => void handleRoleChange(u.uid, e.target.value as UserRole)}
                                className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-[#F8FAFC]"
                              >
                                <option value="student">Student</option>
                                <option value="teacher">Teacher</option>
                                <option value="admin">Admin</option>
                                <option value="super_admin">Super Admin</option>
                              </select>
                            ) : (
                              <span className="text-xs font-medium capitalize text-slate-700">
                                {u.role.replace('_', ' ')}
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setShareTargetUser(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-sky-200 text-[#0284C7] bg-sky-50 rounded-md hover:bg-sky-100 mr-1.5 cursor-pointer"
                              title="Share login link and username with this user"
                            >
                              <Share2 className="w-3 h-3" />
                              Share
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedStudent(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 text-[#0B1B4A] bg-white rounded-md hover:bg-slate-50 mr-1.5 cursor-pointer"
                            >
                              <ClipboardCheck className="w-3 h-3 text-[#0284C7]" />
                              Report
                            </button>
                            {isAdmin && u.uid !== actor.uid && (
                              <button
                                type="button"
                                onClick={() => setPasswordTargetUser(u)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 text-[#0B1B4A] bg-white rounded-md hover:bg-slate-50 mr-1.5 cursor-pointer"
                                title="Change password (Admin only)"
                              >
                                <KeyRound className="w-3 h-3 text-[#F15A29]" />
                                Password
                              </button>
                            )}
                            {isAdmin && u.uid !== actor.uid && (
                              <button
                                type="button"
                                onClick={() => void handleUserStatusToggle(u)}
                                className={`px-2 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                                  u.status === 'active'
                                    ? 'border-slate-200 text-slate-600 hover:bg-slate-100'
                                    : 'border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                                }`}
                              >
                                {u.status === 'active' ? 'Deactivate' : 'Activate'}
                              </button>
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
        );
      })()}

      {/* VIDEO GUIDE DOCUMENT */}
      {activeNav === 'video_guide' && <VideoGuidePanel />}

      {/* AUDIT LOGS */}
      {activeNav === 'audit_logs' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="font-display text-lg font-bold text-[#0B1B4A]">Activity Audit Logs</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {auditLogs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No audit entries recorded yet.</div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="px-6 py-3.5 flex items-center justify-between gap-4 text-sm">
                  <div>
                    <div className="font-medium text-[#0B1B4A]">{log.summary}</div>
                    <div className="text-xs text-slate-500">
                      {log.actorName} · {log.action} · {log.targetType}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Lesson Editor Modal */}
      {editingLesson && (
        <LessonEditorModal
          lesson={editingLesson}
          classNameLabel={classes.find((c) => c.id === editingLesson.classId)?.className || 'Class 4'}
          subjectNameLabel={subjects.find((s) => s.id === editingLesson.subjectId)?.subjectName || 'AI'}
          syllabusContext={syllabi.find((s) => s.id === editingLesson.syllabusId)?.extractedSummary || ''}
          actor={actor}
          onClose={() => setEditingLesson(null)}
          onSaved={() => void onRefreshAll()}
        />
      )}

      {/* Student Submissions & Quiz Report Modal */}
      {selectedStudent && (
        <StudentSubmissionsModal
          student={selectedStudent}
          directoryEntry={dirByUid.get(selectedStudent.uid)}
          classes={classes}
          lessons={lessons}
          progressRecords={allProgress.filter((p) => p.studentId === selectedStudent.uid)}
          attendanceRecords={attendanceRecords.filter((r) => r.studentId === selectedStudent.uid)}
          initialTab={selectedStudentTab}
          onProgressUpdated={() => void onRefreshAll()}
          onClose={() => {
            setSelectedStudent(null);
            setSelectedStudentTab('report');
          }}
        />
      )}

      {/* Bulk Register Students / Teachers Modal */}
      {showBulkRegister && (
        <BulkRegisterStudentsModal
          actor={actor}
          isAdmin={isAdmin}
          classes={classes}
          onClose={() => setShowBulkRegister(false)}
          onAccountsCreated={async (created) => {
            const patch: Record<string, string> = {};
            for (const item of created) {
              if (item.uid && item.password && item.role === 'student') {
                patch[item.uid] = item.password;
              }
            }
            if (Object.keys(patch).length > 0) saveStudentPasswords(patch);
            const usedRegs = collectUsedRegisterNumbers(studentDirectory, users);
            let nextSeq = getNextRegisterSequence(studentDirectory, users);
            const allocateNext = () => {
              while (usedRegs.has(formatRegisterNumber(nextSeq))) {
                nextSeq += 1;
              }
              const reg = formatRegisterNumber(nextSeq);
              usedRegs.add(reg);
              nextSeq += 1;
              return reg;
            };
            for (const item of created) {
              if (item.uid && item.role === 'student') {
                const candidateSeq = extractRegisterSequence(item.registerNumber || item.email);
                const regNo =
                  candidateSeq > 0 && !usedRegs.has(formatRegisterNumber(candidateSeq))
                    ? (() => {
                        const r = formatRegisterNumber(candidateSeq);
                        usedRegs.add(r);
                        if (candidateSeq >= nextSeq) nextSeq = candidateSeq + 1;
                        return r;
                      })()
                    : allocateNext();
                await saveStudentDirectoryEntry({
                  uid: item.uid,
                  registerNumber: regNo,
                  name: item.name,
                  schoolName: item.schoolName || '',
                  classId: item.classId || 'class_4',
                  username: item.username || regNo,
                  email: item.email,
                  phone: item.phone || undefined,
                  createdBy: actor.uid,
                }).catch(() => undefined);
              }
            }
            await onRefreshAll();
            setNotice(`Registered ${created.length} new account${created.length === 1 ? '' : 's'}! Share credentials from the modal or each user row.`);
          }}
        />
      )}

      {/* Share Single User Login Modal */}
      {shareTargetUser && (
        <ShareCredentialsModal
          user={shareTargetUser}
          classNameLabel={allClasses.find((c) => c.id === shareTargetUser.classId)?.className || shareTargetUser.classId || 'Class 4'}
          registerNumber={extractRegisterNumberFromUser(shareTargetUser, dirByUid.get(shareTargetUser.uid))}
          schoolName={dirByUid.get(shareTargetUser.uid)?.schoolName}
          username={dirByUid.get(shareTargetUser.uid)?.username || extractRegisterNumberFromUser(shareTargetUser, dirByUid.get(shareTargetUser.uid))}
          phone={dirByUid.get(shareTargetUser.uid)?.phone}
          sessionPassword={sessionPasswords[shareTargetUser.uid]}
          isAdmin={isAdmin}
          onSaveDetails={async ({ schoolName: nextSchool, phone: nextPhone }) => {
            const existing = dirByUid.get(shareTargetUser.uid);
            const resolvedReg =
              extractRegisterNumberFromUser(shareTargetUser, existing) ||
              formatRegisterNumber(getNextRegisterSequence(studentDirectory, users));
            await saveStudentDirectoryEntry({
              uid: shareTargetUser.uid,
              registerNumber: resolvedReg,
              name: existing?.name || shareTargetUser.name,
              schoolName: nextSchool || existing?.schoolName || '',
              classId: existing?.classId || shareTargetUser.classId || 'class_4',
              username: existing?.username || resolvedReg,
              email: existing?.email || shareTargetUser.email,
              phone: nextPhone || undefined,
              createdBy: existing?.createdBy || actor.uid,
            });
            await onRefreshAll();
          }}
          onSavePassword={(nextPass) => saveStudentPasswords({ [shareTargetUser.uid]: nextPass })}
          onOpenPasswordReset={
            isAdmin
              ? () => {
                  const target = shareTargetUser;
                  setShareTargetUser(null);
                  setPasswordInitialCode(undefined);
                  setPasswordTargetUser(target);
                }
              : undefined
          }
          onClose={() => setShareTargetUser(null)}
        />
      )}

      {/* Change Password Modal (Admin Only) */}
      {passwordTargetUser && (
        <ChangePasswordModal
          uid={passwordTargetUser.uid}
          studentName={passwordTargetUser.name}
          registerNumber={extractRegisterNumberFromUser(passwordTargetUser, dirByUid.get(passwordTargetUser.uid))}
          schoolName={dirByUid.get(passwordTargetUser.uid)?.schoolName}
          classNameLabel={allClasses.find((c) => c.id === passwordTargetUser.classId)?.className || passwordTargetUser.classId || 'Class 4'}
          phone={dirByUid.get(passwordTargetUser.uid)?.phone}
          username={dirByUid.get(passwordTargetUser.uid)?.username || extractRegisterNumberFromUser(passwordTargetUser, dirByUid.get(passwordTargetUser.uid))}
          email={passwordTargetUser.email}
          knownCurrentPassword={sessionPasswords[passwordTargetUser.uid]}
          initialVerificationCode={passwordInitialCode}
          onClose={() => {
            setPasswordTargetUser(null);
            setPasswordInitialCode(undefined);
          }}
          onPasswordChanged={(nextPass) => saveStudentPasswords({ [passwordTargetUser.uid]: nextPass })}
        />
      )}
    </div>
  );
}
