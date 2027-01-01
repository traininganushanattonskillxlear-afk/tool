import { Award, CheckCircle2, Lock, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import {
  computeOverallCourseCompletion,
  getCourseLessonsForClass,
} from '../../lib/courseCompletion.ts';
import { extractRegisterNumberFromUser } from '../../lib/curriculumService.ts';
import type {
  ClassLevel,
  Lesson,
  StudentDirectoryEntry,
  StudentProgress,
  UserProfile,
} from '../../types/curriculum.ts';
import { CertificateCard, type CertificateData } from '../CertificateCard.tsx';

interface AdminCertificatePanelProps {
  students: UserProfile[];
  directory: StudentDirectoryEntry[];
  classes: ClassLevel[];
  lessons?: Lesson[];
  allProgress?: StudentProgress[];
}

function todayReadable(): string {
  return new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function AdminCertificatePanel({
  students,
  directory,
  classes,
  lessons = [],
  allProgress = [],
}: AdminCertificatePanelProps) {
  const allClasses = useMemo(() => mergeClassesWithDefaults(classes), [classes]);
  const dirByUid = useMemo(() => {
    const map = new Map<string, StudentDirectoryEntry>();
    for (const d of directory) map.set(d.uid, d);
    return map;
  }, [directory]);

  const progressByStudent = useMemo(() => {
    const map = new Map<string, StudentProgress[]>();
    for (const p of allProgress) {
      const list = map.get(p.studentId);
      if (list) list.push(p);
      else map.set(p.studentId, [p]);
    }
    return map;
  }, [allProgress]);

  const completionByStudent = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeOverallCourseCompletion>>();
    for (const s of students) {
      const classId = s.classId || dirByUid.get(s.uid)?.classId;
      const courseLessons = getCourseLessonsForClass(lessons, classId);
      map.set(
        s.uid,
        computeOverallCourseCompletion(courseLessons, progressByStudent.get(s.uid) || [])
      );
    }
    return map;
  }, [students, dirByUid, lessons, progressByStudent]);

  const [selectedUid, setSelectedUid] = useState('');
  const [studentName, setStudentName] = useState('');
  const [className, setClassName] = useState('Class A');
  const [subject, setSubject] = useState('AI Courses');
  const [registerNumber, setRegisterNumber] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [certificateId, setCertificateId] = useState('');
  const [issueDate, setIssueDate] = useState(todayReadable);

  const handleSelectStudent = (uid: string) => {
    setSelectedUid(uid);
    if (!uid) return;
    const student = students.find((s) => s.uid === uid);
    if (!student) return;
    const dir = dirByUid.get(uid);
    const regNo = extractRegisterNumberFromUser(student, dir) || '';
    const matchedClass =
      allClasses.find((c) => c.id === (student.classId || dir?.classId))?.className || 'Class A';
    setStudentName(student.name);
    setClassName(matchedClass);
    setRegisterNumber(regNo);
    setSchoolName(dir?.schoolName || '');
    setCertificateId(regNo ? `NSXJ-${new Date().getFullYear()}-${regNo.toUpperCase()}` : '');
  };

  const handleReset = () => {
    setSelectedUid('');
    setStudentName('');
    setClassName('Class A');
    setSubject('AI Courses');
    setRegisterNumber('');
    setSchoolName('');
    setCertificateId('');
    setIssueDate(todayReadable());
  };

  const certData: CertificateData = {
    studentName,
    className,
    subject,
    registerNumber: registerNumber || undefined,
    schoolName: schoolName || undefined,
    certificateId: certificateId || undefined,
    issueDate: issueDate || undefined,
  };

  const selectedCompletion = selectedUid ? completionByStudent.get(selectedUid) || null : null;
  const isCertificateBlocked = Boolean(selectedUid && selectedCompletion && !selectedCompletion.isCompleted);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Award className="w-5 h-5 text-[#F15A29]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                Overall Course Certificate Builder
              </h2>
              <p className="text-xs text-slate-500">
                Certificates are generated only after completing the overall course (all days across AI Explorer &amp; AI Creator) — not for individual assignments.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Clear Form
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
              Quick Pick Registered Student (Optional)
            </label>
            <select
              value={selectedUid}
              onChange={(e) => handleSelectStudent(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
            >
              <option value="">— Type manually —</option>
              {students.map((s) => {
                const reg = extractRegisterNumberFromUser(s, dirByUid.get(s.uid));
                const comp = completionByStudent.get(s.uid);
                const statusTag =
                  lessons.length > 0 && comp
                    ? comp.isCompleted
                      ? ' · Completed ✓'
                      : ` · ${comp.completedDays}/${comp.totalDays} days`
                    : '';
                return (
                  <option key={s.uid} value={s.uid}>
                    {reg ? `${reg} — ${s.name}` : s.name}
                    {statusTag}
                  </option>
                );
              })}
            </select>
            {selectedCompletion && lessons.length > 0 && (
              <p
                className={`mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold ${
                  selectedCompletion.isCompleted ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {selectedCompletion.isCompleted ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Overall course completed ({selectedCompletion.completedDays}/{selectedCompletion.totalDays} days)
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    Incomplete ({selectedCompletion.completedDays}/{selectedCompletion.totalDays} days · {selectedCompletion.remainingDays} left)
                  </>
                )}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
              Certificate Name (Student Name)
            </label>
            <input
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="Enter student name to print"
              className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
              Class
            </label>
            <input
              type="text"
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              placeholder="Class A"
              list="cert-class-options"
              className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
            />
            <datalist id="cert-class-options">
              <option value="Class A" />
              {allClasses.map((c) => (
                <option key={c.id} value={c.className} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
              Subject (Leave blank for line)
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="AI Courses"
              className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
              Register No. (Optional)
            </label>
            <input
              type="text"
              value={registerNumber}
              onChange={(e) => setRegisterNumber(e.target.value)}
              placeholder="e.g. na001"
              className="w-full px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
              School Name (Optional)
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
              Issue Date
            </label>
            <input
              type="text"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              placeholder="26 December 2026"
              className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1B4A] mb-1">
              Certificate ID (Optional)
            </label>
            <input
              type="text"
              value={certificateId}
              onChange={(e) => setCertificateId(e.target.value)}
              placeholder={`NSXJ-${new Date().getFullYear()}`}
              className="w-full px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg"
            />
          </div>
        </div>
      </div>

      {isCertificateBlocked && selectedCompletion ? (
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-[#0B1B4A]">
                Certificate Not Eligible Yet
              </h3>
              <p className="text-sm text-slate-700 leading-relaxed">
                <strong>{studentName || 'This student'}</strong> has completed{' '}
                <strong>{selectedCompletion.completedDays}</strong> of{' '}
                <strong>{selectedCompletion.totalDays}</strong> course days. Certificates can only be generated after completing the <strong>overall course</strong> — not for individual assignments.
              </p>
            </div>
          </div>
          <div className="bg-white border border-amber-200/80 rounded-xl p-4 space-y-2">
            <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0284C7] rounded-full transition-all"
                style={{ width: `${selectedCompletion.pct}%` }}
              />
            </div>
            <p className="text-xs text-slate-600">
              {selectedCompletion.totalDays === 0
                ? 'No published course days are available for this student yet.'
                : `${selectedCompletion.remainingDays} course ${selectedCompletion.remainingDays === 1 ? 'day' : 'days'} remaining to unlock the overall course certificate.`}
            </p>
          </div>
        </div>
      ) : (
        <CertificateCard data={certData} />
      )}
    </div>
  );
}
