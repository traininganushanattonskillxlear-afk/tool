import { Award, ClipboardCheck, ListChecks, X } from 'lucide-react';
import { useState } from 'react';
import type {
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
  onClose,
}: StudentSubmissionsModalProps) {
  const [activeTab, setActiveTab] = useState<'report' | 'certificate'>(initialTab);
  const className = classes.find((c) => c.id === student.classId)?.className || 'Class 4';
  const classLessons = lessons.filter(
    (l) => l.status === 'published' && (!student.classId || l.classId === student.classId)
  );
  const completedCount = progressRecords.filter(
    (p) =>
      p.status === 'completed' ||
      Boolean(p.assignmentSubmitted && (p.pptViewed || p.theoryCompleted || typeof p.score === 'number'))
  ).length;
  const pptViewedCount = progressRecords.filter((p) => p.pptViewed).length;
  const assignmentsCount = progressRecords.filter((p) => p.assignmentSubmitted).length;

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
                onClick={() => setActiveTab('report')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  activeTab === 'report'
                    ? 'bg-[#0B1B4A] text-white'
                    : 'text-[#0B1B4A]/70 hover:text-[#0B1B4A]'
                }`}
              >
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
                <Award className="w-3.5 h-3.5 text-[#FBB03B]" />
                Certificate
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
            <CertificateCard data={certData} />
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5">
                  <div className="text-xs text-slate-500">Days Done</div>
                  <div className="font-display text-xl font-bold text-[#0B1B4A] tabular-nums">
                    {completedCount}
                    <span className="text-xs font-medium text-slate-400"> / {classLessons.length}</span>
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
                  <div className="text-xs text-slate-500">Quiz Average</div>
                  <div className="font-display text-xl font-bold text-amber-600 tabular-nums">
                    {avgQuiz !== null ? `${avgQuiz}%` : '—'}
                  </div>
                </div>
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3.5 col-span-2 sm:col-span-1">
                  <div className="text-xs text-slate-500">Attendance</div>
                  <div className="font-display text-xl font-bold text-[#F15A29] tabular-nums">
                    {attendancePct !== null ? `${attendancePct}%` : '—'}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="font-display text-sm font-bold text-[#0B1B4A] flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-[#0284C7]" />
                  Day-Wise Lessons, Quizzes &amp; Assignments ({sortedProgress.length})
                </h3>
                {sortedProgress.length === 0 ? (
                  <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-6 text-center">
                    No lesson activity, quiz attempts, or assignment submissions recorded yet.
                  </div>
                ) : (
                  sortedProgress.map((p) => {
                    const lesson = lessons.find((l) => l.id === p.lessonId);
                    const responses = Object.entries(p.assignmentResponses || {}).filter(([k, val]) =>
                      !k.startsWith('_') && String(val || '').trim()
                    );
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
                            <span className="text-slate-300">|</span>
                            <span
                              className={
                                p.assignmentSubmitted ? 'text-emerald-700 font-medium' : 'text-amber-600'
                              }
                            >
                              {p.assignmentSubmitted ? 'Submitted ✓' : 'Pending'}
                            </span>
                          </div>
                        </div>
                        {responses.length > 0 && (
                          <div className="pt-2 border-t border-slate-100 space-y-1.5">
                            <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                              <ListChecks className="w-3.5 h-3.5" />
                              Submitted Assignment Responses
                            </div>
                            {responses.map(([qId, answer]) => (
                              <div key={qId} className="text-xs bg-[#F8FAFC] rounded-lg px-3 py-2">
                                <span className="font-mono font-semibold text-[#0B1B4A] mr-2">
                                  {qId}:
                                </span>
                                <span className="text-slate-700 whitespace-pre-wrap">{answer}</span>
                              </div>
                            ))}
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
                            <td className="px-4 py-2 capitalize font-medium text-[#0B1B4A]">{r.status}</td>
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
