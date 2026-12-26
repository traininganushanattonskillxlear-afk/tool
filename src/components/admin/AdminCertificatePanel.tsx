import { Award, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import { extractRegisterNumberFromUser } from '../../lib/curriculumService.ts';
import type {
  ClassLevel,
  StudentDirectoryEntry,
  UserProfile,
} from '../../types/curriculum.ts';
import { CertificateCard, type CertificateData } from '../CertificateCard.tsx';

interface AdminCertificatePanelProps {
  students: UserProfile[];
  directory: StudentDirectoryEntry[];
  classes: ClassLevel[];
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
}: AdminCertificatePanelProps) {
  const allClasses = useMemo(() => mergeClassesWithDefaults(classes), [classes]);
  const dirByUid = useMemo(() => {
    const map = new Map<string, StudentDirectoryEntry>();
    for (const d of directory) map.set(d.uid, d);
    return map;
  }, [directory]);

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

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Award className="w-5 h-5 text-[#F15A29]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#0B1B4A]">
                Certificate Builder
              </h2>
              <p className="text-xs text-slate-500">
                Fill in the certificate name, Class A, and subject (defaults to AI Courses — clear it to print a blank line). Signatures stay blank for signing.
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
                return (
                  <option key={s.uid} value={s.uid}>
                    {reg ? `${reg} — ${s.name}` : s.name}
                  </option>
                );
              })}
            </select>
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

      <CertificateCard data={certData} />
    </div>
  );
}
