import type { Lesson, StudentProgress } from '../types/curriculum.ts';

export interface OverallCourseCompletion {
  totalDays: number;
  completedDays: number;
  remainingDays: number;
  pct: number;
  isCompleted: boolean;
}

export function isLessonPublishedForCourse(lesson: Lesson): boolean {
  return (
    lesson.status === 'published' ||
    lesson.status === 'ready' ||
    lesson.status === 'updated'
  );
}

/**
 * Resolves the overall course lessons for a student's class.
 * Falls back to deduplicated published lessons when a standard (e.g. Std 7–9)
 * shares the core uploaded curriculum, matching StudentPortal.tsx.
 */
export function getCourseLessonsForClass(
  lessons: Lesson[],
  classId?: string | null
): Lesson[] {
  const visible = lessons.filter(isLessonPublishedForCourse);
  const exact = classId
    ? visible
        .filter((l) => l.classId === classId)
        .sort((a, b) => a.dayNumber - b.dayNumber || a.title.localeCompare(b.title))
    : [];

  if (exact.length > 0) return exact;

  const dedup = new Map<string, Lesson>();
  const sorted = [...visible].sort(
    (a, b) => a.dayNumber - b.dayNumber || a.title.localeCompare(b.title)
  );
  for (const l of sorted) {
    const key = `${l.dayNumber}_${l.title.trim().toLowerCase()}`;
    if (!dedup.has(key)) dedup.set(key, l);
  }
  return Array.from(dedup.values());
}

export function isLessonProgressComplete(progress?: StudentProgress | null): boolean {
  if (!progress) return false;
  if (progress.status === 'completed') return true;
  return Boolean(
    progress.theoryCompleted ||
      progress.assignmentSubmitted ||
      typeof progress.score === 'number'
  );
}

/**
 * Computes overall course completion across all course days (AI Explorer + AI Creator).
 * Certificates unlock ONLY when all days are completed — never for individual assignments.
 */
export function computeOverallCourseCompletion(
  courseLessons: Lesson[],
  progressRecords: StudentProgress[]
): OverallCourseCompletion {
  const progressByLessonId = new Map<string, StudentProgress>();
  for (const p of progressRecords) {
    progressByLessonId.set(p.lessonId, p);
  }

  const totalDays = courseLessons.length;
  let completedDays = 0;
  for (const lesson of courseLessons) {
    if (isLessonProgressComplete(progressByLessonId.get(lesson.id))) {
      completedDays += 1;
    }
  }

  const remainingDays = Math.max(0, totalDays - completedDays);
  const pct = totalDays > 0 ? Math.round((completedDays / totalDays) * 100) : 0;
  const isCompleted = totalDays > 0 && completedDays >= totalDays;

  return {
    totalDays,
    completedDays,
    remainingDays,
    pct,
    isCompleted,
  };
}
