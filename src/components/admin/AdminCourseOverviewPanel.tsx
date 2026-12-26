import { Layers, Presentation } from 'lucide-react';
import { useMemo, useState } from 'react';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import type { Chapter, ClassLevel, Lesson, Subject } from '../../types/curriculum.ts';

interface AdminCourseOverviewPanelProps {
  classes: ClassLevel[];
  subjects: Subject[];
  chapters: Chapter[];
  lessons: Lesson[];
  onPreviewLesson: (lessonId: string) => void;
}

export function AdminCourseOverviewPanel({
  classes,
  subjects,
  chapters,
  lessons,
  onPreviewLesson,
}: AdminCourseOverviewPanelProps) {
  const allClasses = useMemo(() => mergeClassesWithDefaults(classes), [classes]);
  const [selectedClassId, setSelectedClassId] = useState(allClasses[0]?.id || 'class_4');
  const classSubjects = useMemo(
    () => subjects.filter((s) => s.classId === selectedClassId),
    [subjects, selectedClassId]
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const effectiveSubjectId = classSubjects.some((s) => s.id === selectedSubjectId)
    ? selectedSubjectId
    : classSubjects[0]?.id || '';

  const currentChapters = useMemo(
    () =>
      chapters
        .filter((ch) => ch.classId === selectedClassId && (!effectiveSubjectId || ch.subjectId === effectiveSubjectId))
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters, selectedClassId, effectiveSubjectId]
  );

  const currentLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.classId === selectedClassId && (!effectiveSubjectId || l.subjectId === effectiveSubjectId))
        .sort((a, b) => a.dayNumber - b.dayNumber),
    [lessons, selectedClassId, effectiveSubjectId]
  );

  const selectedClassName =
    allClasses.find((c) => c.id === selectedClassId)?.className || 'Class 4';
  const selectedSubjectName =
    classSubjects.find((s) => s.id === effectiveSubjectId)?.subjectName || 'All Subjects';

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Class</span>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {allClasses.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => setSelectedClassId(cls.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                  selectedClassId === cls.id
                    ? 'bg-white text-[#0B1B4A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0B1B4A]'
                }`}
              >
                {cls.className}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-500">Subject</label>
          <select
            value={effectiveSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0B1B4A]"
          >
            {classSubjects.length === 0 ? (
              <option value="">No subjects yet</option>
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

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B1B4A] flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#00A8E8]" />
              Course Overview — {selectedClassName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {selectedSubjectName} · Shared identically with all registered students once published.
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {currentChapters.length} chapters · {currentLessons.length} lessons
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-100 bg-[#F8FBFF] border-b border-slate-100">
          <div className="p-4 text-center">
            <div className="font-display text-2xl font-bold text-[#0B1B4A] tabular-nums">
              {currentChapters.length}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Chapters</div>
          </div>
          <div className="p-4 text-center">
            <div className="font-display text-2xl font-bold text-[#0284C7] tabular-nums">
              {currentLessons.length}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Day-Wise Lessons</div>
          </div>
          <div className="p-4 text-center">
            <div className="font-display text-2xl font-bold text-emerald-700 tabular-nums">
              {currentLessons.filter((l) => l.status === 'published').length}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Published</div>
          </div>
          <div className="p-4 text-center">
            <div className="font-display text-2xl font-bold text-amber-600 tabular-nums">
              {currentLessons.filter((l) => (l.quizQuestions?.length || 0) > 0).length}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Quizzes</div>
          </div>
        </div>

        {currentChapters.length === 0 && currentLessons.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No chapters or lessons created for {selectedClassName} yet. Use <strong>Syllabus Upload</strong> or <strong>Day-Wise Content</strong> to add them.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {currentChapters.map((ch) => {
              const chLessons = currentLessons.filter((l) => l.chapterId === ch.id);
              return (
                <div key={ch.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-mono font-semibold text-[#0284C7]">
                        Chapter {ch.chapterNumber}
                      </div>
                      <h3 className="font-display text-base font-bold text-[#0B1B4A]">
                        {ch.chapterName}
                      </h3>
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {chLessons.length} lesson{chLessons.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  {chLessons.length > 0 && (
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {chLessons.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => onPreviewLesson(l.id)}
                          className="text-left border border-slate-200 rounded-xl p-3 hover:border-[#0284C7] hover:bg-[#F8FBFF] transition-colors cursor-pointer flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-mono text-[#0284C7] flex items-center gap-2">
                              <span>Day {l.dayNumber}</span>
                              <span
                                className={`font-sans font-semibold capitalize ${
                                  l.status === 'published' ? 'text-emerald-700' : 'text-amber-600'
                                }`}
                              >
                                {l.status}
                              </span>
                            </div>
                            <div className="text-sm font-medium text-[#0B1B4A] truncate mt-0.5">
                              {l.title}
                            </div>
                          </div>
                          <Presentation className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
