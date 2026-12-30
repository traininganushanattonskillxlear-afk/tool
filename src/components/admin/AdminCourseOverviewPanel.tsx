import {
  CheckCircle2,
  Clock,
  Code2,
  Compass,
  Layers,
  Loader2,
  Lock,
  Presentation,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  COURSE_TRACKS,
  classifyLessonTrack,
  seedOrderedAICourseRoadmap,
} from '../../lib/aiCourseRoadmap.ts';
import { mergeClassesWithDefaults } from '../../lib/classOptions.ts';
import { saveSubject } from '../../lib/curriculumService.ts';
import {
  formatQuizBadge,
  getLessonSessionPlan,
  getLessonTeachingStatus,
  hasRealPracticalLab,
} from '../../lib/sessionPlanUtils.ts';
import type { Chapter, ClassLevel, Lesson, Subject } from '../../types/curriculum.ts';

interface AdminCourseOverviewPanelProps {
  classes: ClassLevel[];
  subjects: Subject[];
  chapters: Chapter[];
  lessons: Lesson[];
  actor: { uid: string; name: string };
  onPreviewLesson: (lessonId: string) => void;
  onRefreshAll: () => Promise<void>;
}

export function AdminCourseOverviewPanel({
  classes,
  subjects,
  chapters,
  lessons,
  actor,
  onPreviewLesson,
  onRefreshAll,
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

  const [loadingRoadmap, setLoadingRoadmap] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const chapterMap = useMemo(() => {
    const map = new Map<string, Chapter>();
    for (const ch of chapters) map.set(ch.id, ch);
    return map;
  }, [chapters]);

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
    classSubjects.find((s) => s.id === effectiveSubjectId)?.subjectName || 'Artificial Intelligence';

  const classified = useMemo(
    () =>
      currentLessons.map((l) => ({
        lesson: l,
        track: classifyLessonTrack(l, chapterMap.get(l.chapterId)),
      })),
    [currentLessons, chapterMap]
  );

  const explorerItems = classified.filter((x) => x.track.trackId === 'ai_explorer');
  const creatorItems = classified.filter((x) => x.track.trackId === 'ai_creator');
  const explorerCompleted = explorerItems.filter(
    (x) => getLessonTeachingStatus(x.lesson) === 'completed'
  ).length;
  const explorerPct =
    explorerItems.length > 0 ? Math.round((explorerCompleted / explorerItems.length) * 100) : 0;
  const explorerFinished = explorerItems.length > 0 && explorerCompleted === explorerItems.length;

  const creatorCompleted = creatorItems.filter(
    (x) => getLessonTeachingStatus(x.lesson) === 'completed'
  ).length;
  const creatorPct =
    creatorItems.length > 0 ? Math.round((creatorCompleted / creatorItems.length) * 100) : 0;

  const handleLoadRoadmap = async () => {
    setLoadingRoadmap(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      let targetSubjectId = effectiveSubjectId;
      let targetSubjectName = selectedSubjectName;
      if (!targetSubjectId) {
        targetSubjectName = 'Artificial Intelligence';
        targetSubjectId = await saveSubject({
          classId: selectedClassId,
          subjectName: targetSubjectName,
          code: `AI-${selectedClassName.replace(/\D+/g, '') || 'X'}`,
          description: 'AI Explorer (Intro & AI Tools) followed by AI Creator (Python & AI Projects).',
          isActive: true,
          orderIndex: 1,
        });
      }
      const res = await seedOrderedAICourseRoadmap({
        classId: selectedClassId,
        className: selectedClassName,
        subjectId: targetSubjectId,
        subjectName: targetSubjectName,
        existingLessons: lessons,
        actor,
      });
      await onRefreshAll();
      setNotice(
        `Loaded ${res.createdLessons} ordered day-wise session${res.createdLessons === 1 ? '' : 's'} for ${selectedClassName} (Track 1: AI Explorer → Track 2: AI Creator)${res.skippedDays ? `. Kept ${res.skippedDays} existing day${res.skippedDays === 1 ? '' : 's'} untouched.` : '!'}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load roadmap.');
    } finally {
      setLoadingRoadmap(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Class & Subject Controls + Roadmap Loader */}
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

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={effectiveSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0B1B4A]"
          >
            {classSubjects.length === 0 ? (
              <option value="">Artificial Intelligence (Auto-create)</option>
            ) : (
              classSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.subjectName}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            onClick={() => void handleLoadRoadmap()}
            disabled={loadingRoadmap}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0B1B4A] text-white text-xs font-semibold rounded-lg hover:bg-[#132866] cursor-pointer disabled:opacity-60"
          >
            {loadingRoadmap ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {loadingRoadmap ? 'Loading Roadmap...' : 'Load 20-Day AI Explorer → AI Creator'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium px-4 py-3 rounded-xl">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium px-4 py-3 rounded-xl">
          {errorMsg}
        </div>
      )}

      {/* Two-Track Journey Summary */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white border border-sky-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold text-[#0284C7] uppercase tracking-wider flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" />
                Track 1 · Finish First
              </div>
              <h3 className="font-display text-lg font-bold text-[#0B1B4A] mt-0.5">
                AI Explorer
              </h3>
              <p className="text-xs text-slate-600">
                Basic Introduction → Basic to Advanced AI Tools
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border shrink-0 ${
                explorerFinished
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-sky-50 border-sky-200 text-[#0284C7]'
              }`}
            >
              {explorerFinished ? 'Completed ✓' : `${explorerCompleted}/${explorerItems.length} Done`}
            </span>
          </div>
          <div className="w-full h-2 bg-[#EEF4FB] rounded-full overflow-hidden">
            <div className="h-full bg-[#0284C7] rounded-full transition-all" style={{ width: `${explorerPct}%` }} />
          </div>
        </div>

        <div className="bg-white border border-orange-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold text-[#F15A29] uppercase tracking-wider flex items-center gap-1.5">
                <Code2 className="w-3.5 h-3.5" />
                Track 2 · Starts After AI Explorer
              </div>
              <h3 className="font-display text-lg font-bold text-[#0B1B4A] mt-0.5">
                AI Creator
              </h3>
              <p className="text-xs text-slate-600">
                Python Programming Foundations → Python + AI Projects
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border shrink-0 ${
                explorerFinished
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {explorerFinished ? (
                <>
                  <CheckCircle2 className="w-3 h-3" />
                  Unlocked ({creatorCompleted}/{creatorItems.length})
                </>
              ) : (
                <>
                  <Lock className="w-3 h-3" />
                  Finish Track 1 First
                </>
              )}
            </span>
          </div>
          <div className="w-full h-2 bg-orange-50 rounded-full overflow-hidden">
            <div className="h-full bg-[#F15A29] rounded-full transition-all" style={{ width: `${creatorPct}%` }} />
          </div>
        </div>
      </div>

      {/* Ordered Track & Stage Breakdown */}
      {currentLessons.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <Layers className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="font-display text-base font-bold text-[#0B1B4A]">
            No day-wise sessions for {selectedClassName} yet
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Click <strong>Load 20-Day AI Explorer → AI Creator</strong> above to generate the ordered syllabus: Basic Introduction → Basic to Advanced AI Tools → Python → AI Projects.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {COURSE_TRACKS.map((track) => {
            const trackItems = classified.filter((x) => x.track.trackId === track.id);
            const isCreatorLocked = track.id === 'ai_creator' && !explorerFinished;
            return (
              <div key={track.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div
                  className="h-1 w-full"
                  style={{ backgroundColor: track.accentHex }}
                />
                <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: track.accentHex }}
                    >
                      {track.badge}
                    </div>
                    <h2 className="font-display text-lg font-bold text-[#0B1B4A] mt-0.5">
                      {track.name} — {selectedClassName}
                    </h2>
                    <p className="text-xs text-slate-500">{track.subtitle}</p>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    {trackItems.length} day{trackItems.length === 1 ? '' : 's'} · {trackItems.length * 2} hrs total
                  </div>
                </div>

                {isCreatorLocked && (
                  <div className="px-6 py-3 bg-amber-50/70 border-b border-amber-200/80 text-xs text-amber-900 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    Finish all <strong>AI Explorer</strong> sessions ({explorerItems.length - explorerCompleted} remaining) before starting <strong>AI Creator (Python &amp; AI Projects)</strong> in class.
                  </div>
                )}

                <div className="divide-y divide-slate-100">
                  {track.stages.map((stage) => {
                    const stageItems = trackItems
                      .filter((x) => x.track.stageId === stage.id)
                      .sort((a, b) => a.lesson.dayNumber - b.lesson.dayNumber);
                    return (
                      <div key={stage.id} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-mono font-semibold text-slate-500">
                              Stage {stage.chapterNumber} · {stage.label}
                            </div>
                            <h3 className="font-display text-sm font-bold text-[#0B1B4A]">
                              {stage.chapterName}
                            </h3>
                          </div>
                          <span className="text-xs text-slate-500 tabular-nums">
                            {stageItems.length} day{stageItems.length === 1 ? '' : 's'}
                          </span>
                        </div>

                        {stageItems.length === 0 ? (
                          <div className="text-xs text-slate-400 italic py-2">
                            No days assigned to {stage.label} yet.
                          </div>
                        ) : (
                          <div className="grid sm:grid-cols-2 gap-2.5">
                            {stageItems.map(({ lesson: l }) => {
                              const tStatus = getLessonTeachingStatus(l);
                              const plan = getLessonSessionPlan(l);
                              const quizLabel = formatQuizBadge(l);
                              const notesReady = Boolean(l.hook || l.detailedExplanation || l.definition);
                              return (
                                <button
                                  key={l.id}
                                  type="button"
                                  onClick={() => onPreviewLesson(l.id)}
                                  className="text-left border border-slate-200 rounded-xl p-3.5 hover:border-[#0284C7] hover:bg-[#F8FBFF] transition-colors cursor-pointer flex items-start justify-between gap-3"
                                >
                                  <div className="min-w-0 space-y-1">
                                    <div className="text-[11px] font-mono text-[#0284C7] flex flex-wrap items-center gap-1.5">
                                      <span className="font-bold">Day {l.dayNumber} · 2 hrs</span>
                                      <span
                                        className={`font-sans font-semibold px-1.5 py-0.5 rounded ${
                                          tStatus === 'completed'
                                            ? 'bg-emerald-50 text-emerald-700'
                                            : 'bg-amber-50 text-amber-800'
                                        }`}
                                      >
                                        {tStatus === 'completed' ? 'Completed' : 'On-Process'}
                                      </span>
                                      {notesReady && (
                                        <span className="font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-[#0284C7]">
                                          Notes
                                        </span>
                                      )}
                                      {hasRealPracticalLab(l) && (
                                        <span className="font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                          Lab
                                        </span>
                                      )}
                                      {quizLabel !== 'Pending' && (
                                        <span className="font-mono text-[10px] text-slate-600">
                                          Quiz {quizLabel}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-sm font-medium text-[#0B1B4A] truncate">
                                      {l.title}
                                    </div>
                                    <div className="text-[11px] text-slate-500 flex items-start gap-1">
                                      <Clock className="w-3 h-3 mt-0.5 shrink-0 text-slate-400" />
                                      <span className="truncate">
                                        <span className="text-[#0284C7] font-medium">H1:</span> {plan.hour1.title} ·{' '}
                                        <span className="text-[#F15A29] font-medium">H2:</span> {plan.hour2.title}
                                      </span>
                                    </div>
                                  </div>
                                  <Presentation className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                                </button>
                              );
                            })}
                          </div>
                        )}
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
  );
}
