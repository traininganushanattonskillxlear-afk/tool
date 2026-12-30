import { getLessonSessionPlan, getLessonTeachingStatus } from './sessionPlanUtils.ts';
import { getLessonWeekendLabel } from './weekendPrep.ts';
import type { Lesson } from '../types/curriculum.ts';

export const OFFICIAL_BATCH_GROUP_NAME = 'Nattonskillx offline batch';
export const OFFICIAL_TEACHER_PHONE = '9035066863';
export const OFFICIAL_TEACHER_WA_E164 = '919035066863';

function getLessonSubtopicsList(lesson: Lesson): string[] {
  const fromField = (lesson.subtopic || '')
    .split(/[,;\n|•]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromField.length > 0) return fromField;

  const plan = getLessonSessionPlan(lesson);
  const fromPlan = [
    ...(plan.hour1.subtopics || []),
    ...(plan.hour2.subtopics || []),
  ]
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromPlan.length > 0) return Array.from(new Set(fromPlan));

  const fromFeatures = (lesson.keyFeatures || []).map((f) => f.title.trim()).filter(Boolean);
  return fromFeatures;
}

export function buildSingleCoveredTopicWhatsAppUrl(
  lesson: Lesson,
  classNameLabel?: string,
  subjectNameLabel?: string
): string {
  const weekend = getLessonWeekendLabel(lesson);
  const plan = getLessonSessionPlan(lesson);
  const topicName = (lesson.topicName || lesson.title || '').trim();
  const subtopics = getLessonSubtopicsList(lesson);
  const summary =
    lesson.learningObjective ||
    lesson.recap?.[0] ||
    lesson.conceptIntro ||
    lesson.definition ||
    `Completed ${lesson.title}.`;

  const lines = [
    `*${OFFICIAL_BATCH_GROUP_NAME}* — Topic Covered Update`,
    `━━━━━━━━━━━━━━━━━━`,
    `Day ${lesson.dayNumber} (${weekend})${lesson.scheduledDate ? ` · ${lesson.scheduledDate}` : ''}`,
    classNameLabel || subjectNameLabel
      ? `Class: ${[classNameLabel, subjectNameLabel].filter(Boolean).join(' · ')}`
      : '',
    `Topic Name: *${topicName}*`,
    lesson.title && lesson.title.trim() !== topicName ? `Lesson Title: ${lesson.title}` : '',
    subtopics.length > 0
      ? `Sub-topics Covered:\n${subtopics.map((st) => `  - ${st}`).join('\n')}`
      : `Sub-topics Covered: ${lesson.title}`,
    `Hour 1: ${plan.hour1.title}`,
    `Hour 2: ${plan.hour2.title}`,
    `Summary: ${summary}`,
    `Status: Covered ✓ (Please complete the Day ${lesson.dayNumber} assignment & Basic/Advanced quiz.)`,
  ].filter(Boolean);

  return `https://wa.me/${OFFICIAL_TEACHER_WA_E164}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildAllCoveredTopicsWhatsAppUrl(
  lessons: Lesson[],
  classNameLabel?: string
): string {
  const covered = [...lessons]
    .filter((l) => getLessonTeachingStatus(l) === 'completed')
    .sort((a, b) => a.dayNumber - b.dayNumber || a.title.localeCompare(b.title));

  if (covered.length === 0) {
    const emptyMsg = [
      `*${OFFICIAL_BATCH_GROUP_NAME}* — Class Update`,
      classNameLabel ? `Class: ${classNameLabel}` : '',
      `Today's syllabus update will be shared once topics are marked Covered.`,
    ]
      .filter(Boolean)
      .join('\n');
    return `https://wa.me/${OFFICIAL_TEACHER_WA_E164}?text=${encodeURIComponent(emptyMsg)}`;
  }

  const lines = [
    `*${OFFICIAL_BATCH_GROUP_NAME}* — Covered Topics Summary`,
    classNameLabel ? `Class: ${classNameLabel}` : '',
    `Total Covered: ${covered.length} session${covered.length === 1 ? '' : 's'}`,
    `━━━━━━━━━━━━━━━━━━`,
    ...covered.map((l) => {
      const weekend = getLessonWeekendLabel(l);
      const topicName = (l.topicName || l.title || '').trim();
      const subtopics = getLessonSubtopicsList(l);
      const subBlock =
        subtopics.length > 0 ? `\n  Sub-topics: ${subtopics.join(', ')}` : '';
      return `• Day ${l.dayNumber} (${weekend}) — Topic: *${topicName}* [Covered ✓]${subBlock}`;
    }),
    ``,
    `Students: Please revise all covered topics and sub-topics and finish the day-wise assignments & quizzes.`,
  ].filter((ln) => ln !== '');

  return `https://wa.me/${OFFICIAL_TEACHER_WA_E164}?text=${encodeURIComponent(lines.join('\n'))}`;
}
