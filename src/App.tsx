import {
  Award,
  BookOpen,
  CalendarCheck2,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Download,
  FileUp,
  Film,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Search,
  Shield,
  TrendingUp,
  UserCircle2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminPortal, type AdminNavKey } from './components/AdminPortal.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { StudentPortal, type StudentNavKey } from './components/StudentPortal.tsx';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import {
  fetchAllAttendance,
  fetchAllStudentProgress,
  fetchAllUsers,
  fetchAuditLogs,
  fetchChapters,
  fetchClasses,
  fetchLessons,
  fetchMyStudentDirectoryEntry,
  fetchRoleRequests,
  fetchStudentAttendance,
  fetchStudentDirectory,
  fetchStudentProgress,
  fetchSubjects,
  fetchSyllabi,
  fetchTopics,
  subscribeAllAttendance,
  subscribeStudentAttendance,
} from './lib/curriculumService.ts';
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
  Topic,
  UserProfile,
} from './types/curriculum.ts';

function WorkspaceApp() {
  const {
    firebaseUser,
    profile,
    authReady,
    authError,
    isEmailVerified,
    isAdmin,
    isStaff,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resetPassword,
    resendVerificationEmail,
    refreshVerificationStatus,
    clearAuthError,
    logout,
    refreshProfile,
  } = useAuth();
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<'student' | 'admin'>('student');
  const [studentNav, setStudentNav] = useState<StudentNavKey>('dashboard');
  const [studentNavTick, setStudentNavTick] = useState(0);
  const [adminNav, setAdminNav] = useState<AdminNavKey>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [classes, setClasses] = useState<ClassLevel[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [syllabi, setSyllabi] = useState<Syllabus[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [myProgress, setMyProgress] = useState<StudentProgress[]>([]);
  const [allProgress, setAllProgress] = useState<StudentProgress[]>([]);
  const [myAttendance, setMyAttendance] = useState<AttendanceRecord[]>([]);
  const [allAttendance, setAllAttendance] = useState<AttendanceRecord[]>([]);
  const [attendanceSynced, setAttendanceSynced] = useState(true);
  const [roleRequests, setRoleRequests] = useState<RoleRequest[]>([]);
  const [studentDirectory, setStudentDirectory] = useState<StudentDirectoryEntry[]>([]);
  const [myDirectoryEntry, setMyDirectoryEntry] = useState<StudentDirectoryEntry | null>(null);
  const [studentDirectorySynced, setStudentDirectorySynced] = useState(true);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [studentOnlyEntry] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash.toLowerCase();
    return (
      params.get('login') === 'student' ||
      params.get('portal') === 'student' ||
      hash.includes('student-login') ||
      hash.includes('student-portal')
    );
  });

  const navKey = firebaseUser ? `skillx_nav_${firebaseUser.uid}` : null;
  const [navRestoredKey, setNavRestoredKey] = useState<string | null>(null);

  // Restore saved navigation state on sign-in / refresh
  useEffect(() => {
    if (!firebaseUser || !navKey) return;
    if (studentOnlyEntry) {
      setMode('student');
      setNavRestoredKey(navKey);
      return;
    }
    try {
      const raw = localStorage.getItem(navKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<{
          mode: 'student' | 'admin';
          adminNav: AdminNavKey;
          studentNav: string;
        }>;
        if (saved.adminNav) setAdminNav(saved.adminNav);
        if (saved.studentNav === 'certificate') {
          if (isStaff) {
            setStudentNav('dashboard');
            setAdminNav('certificate');
            setMode('admin');
            setNavRestoredKey(navKey);
            return;
          }
          setStudentNav('dashboard');
        } else if (saved.studentNav) {
          setStudentNav(saved.studentNav as StudentNavKey);
        }
        if (saved.mode === 'admin' && isStaff) {
          setMode('admin');
          setNavRestoredKey(navKey);
          return;
        }
        if (saved.mode === 'student') {
          setMode('student');
          setNavRestoredKey(navKey);
          return;
        }
      }
    } catch {
      // fall through to default
    }
    setMode(isStaff ? 'admin' : 'student');
    setNavRestoredKey(navKey);
  }, [firebaseUser, navKey, isStaff, studentOnlyEntry]);

  useEffect(() => {
    if (!navKey || navRestoredKey !== navKey) return;
    try {
      localStorage.setItem(navKey, JSON.stringify({ mode, adminNav, studentNav }));
    } catch {
      // ignore storage errors
    }
  }, [navKey, navRestoredKey, mode, adminNav, studentNav]);

  const loadWorkspaceData = useCallback(async () => {
    if (!firebaseUser || !profile) return;
    setLoadingData(true);
    try {
      // Probe classes first with the active role scope; if a stale claim ever denies staff listing,
      // refresh the token once and retry or fall back to student-scoped reads to prevent 9-error cascades.
      let effectiveStaff = isStaff;
      let effectiveAdmin = isAdmin;
      let cls: ClassLevel[] = [];
      try {
        cls = await fetchClasses(effectiveStaff);
      } catch (firstErr) {
        if (effectiveStaff) {
          console.warn('Staff classes list denied; refreshing token once before retrying.');
          await firebaseUser.getIdToken(true).catch(() => undefined);
          try {
            cls = await fetchClasses(true);
          } catch {
            effectiveStaff = false;
            effectiveAdmin = false;
            cls = await fetchClasses(false).catch(() => []);
          }
        } else {
          console.warn('Failed to fetch classes:', firstErr);
          cls = [];
        }
      }

      const [sub, chap, les, mine] = await Promise.all([
        fetchSubjects(effectiveStaff).catch(() => []),
        fetchChapters(effectiveStaff).catch(() => []),
        fetchLessons(effectiveStaff).catch(() => []),
        fetchStudentProgress(firebaseUser.uid).catch(() => []),
      ]);
      setClasses(cls);
      setSubjects(sub);
      setChapters(chap);
      setLessons(les);
      setMyProgress(mine);

      if (effectiveStaff) {
        const [syl, top, usr, allProg, logs, attRes, reqRes, dirRes] = await Promise.all([
          fetchSyllabi().catch(() => []),
          fetchTopics(true).catch(() => []),
          fetchAllUsers().catch(() => []),
          fetchAllStudentProgress().catch(() => []),
          effectiveAdmin ? fetchAuditLogs().catch(() => []) : Promise.resolve([]),
          fetchAllAttendance().catch(() => ({ records: [], synced: false })),
          fetchRoleRequests().catch(() => ({ requests: [], synced: false })),
          fetchStudentDirectory().catch(() => ({ entries: [], synced: false })),
        ]);
        setSyllabi(syl);
        setTopics(top);
        setUsers(usr);
        setAllProgress(allProg);
        setAuditLogs(logs);
        setAllAttendance(attRes.records);
        setAttendanceSynced(attRes.synced);
        setMyAttendance(attRes.records.filter((r) => r.studentId === firebaseUser.uid));
        setRoleRequests(reqRes.requests);
        setStudentDirectory(dirRes.entries);
        setMyDirectoryEntry(dirRes.entries.find((e) => e.uid === firebaseUser.uid) || null);
        setStudentDirectorySynced(dirRes.synced);
      } else {
        const [attRes, myDir] = await Promise.all([
          fetchStudentAttendance(firebaseUser.uid).catch(() => ({
            records: [],
            synced: false,
          })),
          fetchMyStudentDirectoryEntry(firebaseUser.uid).catch(() => null),
        ]);
        setSyllabi([]);
        setTopics([]);
        setUsers([]);
        setAllProgress([]);
        setAllAttendance([]);
        setMyAttendance(attRes.records);
        setAttendanceSynced(attRes.synced);
        setRoleRequests([]);
        setStudentDirectory(myDir ? [myDir] : []);
        setMyDirectoryEntry(myDir);
        setAuditLogs([]);
      }
    } finally {
      setLoadingData(false);
    }
  }, [firebaseUser, profile, isStaff, isAdmin]);

  useEffect(() => {
    if (authReady && firebaseUser && profile) {
      void loadWorkspaceData();
    }
  }, [authReady, firebaseUser, profile, loadWorkspaceData]);

  useEffect(() => {
    if (authReady && firebaseUser && profile && isStaff && adminNav === 'assignment_submissions') {
      void loadWorkspaceData();
    }
  }, [adminNav, authReady, firebaseUser, profile, isStaff, loadWorkspaceData]);

  // Keep multiple devices/tabs (including deployed Vercel app) synced without heavy real-time listeners
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    let lastSync = Date.now();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastSync > 60000) {
        lastSync = Date.now();
        void loadWorkspaceData();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [authReady, firebaseUser, profile, loadWorkspaceData]);

  // Real-time attendance sync so updates from Admin Panel reflect automatically in Student View & Student Portal
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    if (isStaff) {
      return subscribeAllAttendance((records, synced) => {
        setAllAttendance(records);
        setAttendanceSynced(synced);
        setMyAttendance(records.filter((r) => r.studentId === firebaseUser.uid));
      });
    }
    return subscribeStudentAttendance(firebaseUser.uid, (records, synced) => {
      setMyAttendance(records);
      setAttendanceSynced(synced);
    });
  }, [authReady, firebaseUser, profile, isStaff]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F4F8FC] flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-[#0B1B4A] animate-spin" />
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return (
      <LandingPage
        onSignInGoogle={() => void signInWithGoogle()}
        onSignInEmail={signInWithEmail}
        onSignUpEmail={signUpWithEmail}
        onResetPassword={resetPassword}
        onClearAuthError={clearAuthError}
        authError={authError}
      />
    );
  }

  const effectiveMode: 'student' | 'admin' =
    studentOnlyEntry || !isStaff ? 'student' : mode;
  const showVerificationBanner =
    !isEmailVerified &&
    !studentOnlyEntry &&
    profile.role !== 'student' &&
    !(firebaseUser.email || '').toLowerCase().endsWith('@skillxjunior.in');

  const studentMenu: Array<{ key: StudentNavKey; label: string; shortLabel: string; icon: typeof LayoutDashboard }> = [
    { key: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
    { key: 'curriculum', label: 'Course Overview', shortLabel: 'Course', icon: Layers },
    { key: 'assignments', label: 'Assignments', shortLabel: 'Tasks', icon: ClipboardCheck },
    { key: 'attendance', label: 'Attendance', shortLabel: 'Attend', icon: CalendarCheck2 },
    { key: 'progress', label: 'Progress', shortLabel: 'Progress', icon: TrendingUp },
    { key: 'downloads', label: 'Downloads', shortLabel: 'Files', icon: Download },
    { key: 'profile', label: 'Profile', shortLabel: 'Profile', icon: UserCircle2 },
  ];

  const adminMenu: Array<{ key: AdminNavKey; label: string; icon: typeof LayoutDashboard }> = [
    { key: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'course_overview', label: 'Course Overview', icon: Layers },
    { key: 'daily_content', label: 'Day-Wise Content', icon: CalendarDays },
    { key: 'syllabus', label: 'Syllabus Upload', icon: FileUp },
    { key: 'classes_subjects', label: 'Classes & Subjects', icon: GraduationCap },
    { key: 'student_register', label: 'Student Register', icon: UserPlus },
    { key: 'view_student_register', label: 'View Student Register', icon: ClipboardList },
    { key: 'assignment_submissions', label: 'Submissions', icon: ClipboardCheck },
    { key: 'attendance', label: 'Attendance', icon: CalendarCheck2 },
    { key: 'certificate', label: 'Certificate', icon: Award },
    { key: 'video_guide', label: 'Video Guide', icon: Film },
    { key: 'users_reports', label: 'Users & Reports', icon: Users },
    ...(isAdmin ? [{ key: 'audit_logs' as AdminNavKey, label: 'Audit Logs', icon: Shield }] : []),
  ];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Subtle 5-color logo stripe along sidebar top */}
      <div className="h-1 w-full flex shrink-0">
        <div className="flex-1 bg-[#0B1B4A]" />
        <div className="flex-1 bg-[#00A8E8]" />
        <div className="flex-1 bg-[#F15A29]" />
        <div className="flex-1 bg-[#7CB518]" />
        <div className="flex-1 bg-[#FBB03B]" />
      </div>

      <div className="px-3 py-4 border-b border-slate-200/80 flex items-center justify-between gap-2 bg-white">
        <img
          src="/assets/aistudio/skillx_junior_aa8762b5.png"
          alt="NATTON SkillX Junior"
          referrerPolicy="no-referrer"
          className="h-20 sm:h-24 w-auto max-w-[252px] object-contain"
        />
        <button
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-[#0B1B4A]"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {isStaff && !studentOnlyEntry && (
        <div className="px-4 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#EEF4FB] rounded-lg">
            <button
              onClick={() => setMode('admin')}
              className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'admin' ? 'bg-[#0B1B4A] text-white shadow-xs' : 'text-[#0B1B4A]/70 hover:text-[#0B1B4A]'
              }`}
            >
              {isAdmin ? 'Admin' : 'Teacher'}
            </button>
            <button
              onClick={() => {
                setMode('student');
                setSearchQuery('');
                setStudentNavTick((t) => t + 1);
                setDrawerOpen(false);
              }}
              className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'student' ? 'bg-[#0B1B4A] text-white shadow-xs' : 'text-[#0B1B4A]/70 hover:text-[#0B1B4A]'
              }`}
            >
              Student View
            </button>
          </div>
        </div>
      )}

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {effectiveMode === 'student'
          ? studentMenu.map((item) => (
              <button
                key={item.key}
                onClick={() => {
                  setStudentNav(item.key);
                  setStudentNavTick((t) => t + 1);
                  setSearchQuery('');
                  setDrawerOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                  studentNav === item.key
                    ? 'bg-[#0B1B4A] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-[#EEF4FB] hover:text-[#0B1B4A]'
                }`}
              >
                <item.icon className={`w-4 h-4 shrink-0 ${studentNav === item.key ? 'text-[#00C2FF]' : ''}`} />
                <span className="truncate">{item.label}</span>
              </button>
            ))
          : adminMenu.map((item) => (
              <button
                key={item.key}
                onClick={() => {
                  setAdminNav(item.key);
                  setDrawerOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                  adminNav === item.key
                    ? 'bg-[#0B1B4A] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-[#EEF4FB] hover:text-[#0B1B4A]'
                }`}
              >
                <item.icon className={`w-4 h-4 shrink-0 ${adminNav === item.key ? 'text-[#00C2FF]' : ''}`} />
                <span className="truncate">{item.label}</span>
              </button>
            ))}
      </nav>

      <div className="p-4 border-t border-slate-200/80 bg-[#F8FBFF] space-y-3">
        <div className="px-2">
          <div className="text-sm font-semibold text-[#0B1B4A] truncate">{profile.name}</div>
          <div className="text-xs text-[#0284C7] font-medium capitalize truncate">
            {profile.role.replace('_', ' ')}
          </div>
        </div>
        <button
          onClick={() => void logout()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#0B1B4A] bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 text-[#F15A29]" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F8FC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-72 bg-white border-r border-slate-200/80 fixed inset-y-0 left-0 z-20">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-72 bg-white border-r border-slate-200 h-full shadow-xl">
            {renderSidebarContent()}
          </div>
          <button
            className="flex-1 bg-slate-900/40"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close overlay"
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-72 flex flex-col min-w-0">
        <div className="h-1 w-full flex shrink-0 sticky top-0 z-20">
          <div className="flex-1 bg-[#0B1B4A]" />
          <div className="flex-1 bg-[#00A8E8]" />
          <div className="flex-1 bg-[#F15A29]" />
          <div className="flex-1 bg-[#7CB518]" />
          <div className="flex-1 bg-[#FBB03B]" />
        </div>
        <header className="sticky top-1 z-10 bg-white/95 backdrop-blur-sm border-b border-slate-200/80 px-4 sm:px-6">
          <div className="h-16 sm:h-20 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={() => setDrawerOpen(true)}
                className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-[#0B1B4A] cursor-pointer shrink-0"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <img
                src="/assets/aistudio/skillx_junior_aa8762b5.png"
                alt="NATTON SkillX Junior"
                referrerPolicy="no-referrer"
                className="h-11 sm:h-14 w-auto object-contain lg:hidden shrink-0"
              />
              <div className="text-sm font-bold text-[#0B1B4A] truncate">
                {effectiveMode === 'admin'
                  ? adminMenu.find((m) => m.key === adminNav)?.label
                  : studentMenu.find((m) => m.key === studentNav)?.label}
              </div>
            </div>

            {effectiveMode === 'student' && (
              <div className="relative flex-1 max-w-sm hidden sm:block">
                <Search className="w-4 h-4 text-[#0284C7] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search class, chapter, or topic..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#F4F8FC] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#00A8E8]/35 focus:border-[#00A8E8]"
                />
              </div>
            )}

            <div className="flex items-center gap-2 shrink-0 text-xs text-slate-600 font-medium">
              <BookOpen className="w-4 h-4 text-[#00A8E8] hidden sm:block" />
              <span className="max-w-[110px] sm:max-w-none truncate">{profile.name}</span>
            </div>
          </div>

          {effectiveMode === 'student' && (
            <div className="pb-2.5 sm:hidden">
              <div className="relative">
                <Search className="w-4 h-4 text-[#0284C7] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search topic, PPT, quiz or task..."
                  className="w-full pl-9 pr-3 py-2 text-base bg-[#F4F8FC] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#00A8E8]/35 focus:border-[#00A8E8]"
                />
              </div>
            </div>
          )}
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-24 lg:pb-8">
          {showVerificationBanner && (
            <div className="mb-5 bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm px-4 py-3 rounded-xl flex flex-wrap items-center justify-between gap-3">
              <span>
                Please verify <strong>{firebaseUser.email}</strong> via the link sent to your inbox to confirm your account (required before receiving teacher or admin roles).
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void refreshVerificationStatus().then((verified) => {
                      setVerifyNotice(
                        verified
                          ? 'Email verified! Refreshing your access...'
                          : 'Still awaiting verification. Click the link in your email inbox, then press Refresh Status.'
                      );
                    });
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-white border border-amber-300 text-[#0B1B4A] rounded-lg hover:bg-amber-100 cursor-pointer"
                >
                  Refresh Status
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void resendVerificationEmail()
                      .then(() => setVerifyNotice('Verification email sent! Please check your inbox.'))
                      .catch(() => setVerifyNotice('Could not send right now. Please try again in a moment.'));
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#0B1B4A] text-white rounded-lg hover:bg-[#132866] cursor-pointer"
                >
                  Resend Verification
                </button>
              </div>
              {verifyNotice && <div className="w-full text-xs text-amber-800">{verifyNotice}</div>}
            </div>
          )}
          {loadingData && classes.length === 0 ? (
            <div className="py-20 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#0B1B4A]" />
              Loading your curriculum...
            </div>
          ) : effectiveMode === 'admin' && isStaff ? (
            <AdminPortal
              activeNav={adminNav}
              onChangeNav={setAdminNav}
              actor={profile}
              isAdmin={isAdmin}
              classes={classes}
              subjects={subjects}
              syllabi={syllabi}
              chapters={chapters}
              topics={topics}
              lessons={lessons}
              users={users}
              studentDirectory={studentDirectory}
              studentDirectorySynced={studentDirectorySynced}
              allProgress={allProgress}
              attendanceRecords={allAttendance}
              attendanceSynced={attendanceSynced}
              roleRequests={roleRequests}
              auditLogs={auditLogs}
              onRefreshAll={loadWorkspaceData}
            />
          ) : (
            <StudentPortal
              activeNav={studentNav}
              navResetTick={studentNavTick}
              onChangeNav={(key) => {
                setStudentNav(key);
                setStudentNavTick((t) => t + 1);
              }}
              profile={profile}
              studentDirEntry={myDirectoryEntry}
              classes={classes}
              subjects={subjects}
              chapters={chapters}
              lessons={lessons}
              progressList={myProgress}
              attendanceRecords={myAttendance}
              previewStudents={isStaff ? users.filter((u) => u.role === 'student') : undefined}
              previewDirectory={isStaff ? studentDirectory : undefined}
              allAttendanceRecords={isStaff ? allAttendance : undefined}
              searchQuery={searchQuery}
              isStaff={isStaff}
              studentOnly={true}
              onRefreshProgress={() => void loadWorkspaceData()}
              onProfileUpdated={(patch) => refreshProfile(patch)}
            />
          )}
        </main>

        {/* Mobile Bottom Navigation for Student Portal */}
        {effectiveMode === 'student' && (
          <nav
            aria-label="Mobile student navigation"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-sm border-t border-slate-200 grid grid-cols-5 px-1 py-1.5"
          >
            {studentMenu.slice(0, 5).map((item) => {
              const active = studentNav === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setStudentNav(item.key);
                    setStudentNavTick((t) => t + 1);
                    setSearchQuery('');
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[10px] font-semibold cursor-pointer transition-colors ${
                    active ? 'text-[#0B1B4A] bg-[#EEF4FB]' : 'text-slate-500 hover:text-[#0B1B4A]'
                  }`}
                >
                  <item.icon className={`w-4 h-4 ${active ? 'text-[#00A8E8]' : ''}`} />
                  <span className="truncate max-w-full">{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <WorkspaceApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
