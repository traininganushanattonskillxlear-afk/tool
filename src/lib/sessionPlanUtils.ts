import type {
  Lesson,
  PracticalActivity,
  QuizQuestion,
  TeachingProgressStatus,
  TwoHourSessionPlan,
} from '../types/curriculum.ts';

/**
 * Returns true if the class label corresponds to higher grades (Class 8, 9, 10 or above).
 */
export function isHigherGradeClass(className?: string): boolean {
  if (!className) return false;
  const match = className.match(/\d+/);
  if (!match) return false;
  const num = Number(match[0]);
  return Number.isFinite(num) && num >= 8;
}

/**
 * Reads the teacher's Completed / On-Process status stored safely inside `practicalActivity.teachingStatus`.
 */
export function getLessonTeachingStatus(lesson: Lesson): TeachingProgressStatus {
  return lesson.practicalActivity?.teachingStatus === 'completed' ? 'completed' : 'on_process';
}

/**
 * Distinguishes a real generated Practical Lab from metadata-only `practicalActivity` containers.
 */
export function hasRealPracticalLab(lesson: Lesson): boolean {
  return Boolean(lesson.practicalActivity?.steps && lesson.practicalActivity.steps.length > 0);
}

/**
 * Splits a lesson's subtopic string into clean individual items.
 */
function parseSubtopicList(subtopic?: string, fallback?: string): string[] {
  const raw = (subtopic || '').trim();
  if (!raw) return fallback ? [fallback] : [];
  const parts = raw
    .split(/[,;|\n•]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.slice(0, 6) : [raw];
}

/**
 * Returns the explicit 2-hour session plan saved on the lesson, or builds a sensible topic-aligned
 * default from the lesson's chapter, topic, sub-topics, examples, and lab/assignment focus.
 */
export function getLessonSessionPlan(lesson: Lesson): TwoHourSessionPlan {
  const saved = lesson.practicalActivity?.sessionPlan;
  if (
    saved &&
    saved.hour1 &&
    saved.hour2 &&
    (saved.hour1.title?.trim() || saved.hour1.focus?.trim())
  ) {
    return {
      hour1: {
        title: saved.hour1.title?.trim() || `Hour 1: ${lesson.topicName || lesson.title}`,
        focus: saved.hour1.focus?.trim() || '',
        subtopics: Array.isArray(saved.hour1.subtopics) ? saved.hour1.subtopics.filter(Boolean) : [],
        durationMinutes: Number(saved.hour1.durationMinutes) || 60,
      },
      hour2: {
        title: saved.hour2.title?.trim() || 'Hour 2: Practice, Assignment & 2-Level Quiz',
        focus: saved.hour2.focus?.trim() || '',
        subtopics: Array.isArray(saved.hour2.subtopics) ? saved.hour2.subtopics.filter(Boolean) : [],
        durationMinutes: Number(saved.hour2.durationMinutes) || 60,
      },
    };
  }

  const mainTopic = (lesson.topicName || lesson.title || 'Today’s Topic').trim();
  const parsedSubs = parseSubtopicList(lesson.subtopic, mainTopic);
  const exampleTitles = (lesson.examples || [])
    .map((ex) => ex.title?.trim())
    .filter(Boolean)
    .slice(0, 3);
  const labTitle = hasRealPracticalLab(lesson)
    ? lesson.practicalActivity?.title || 'Guided Practical Activity'
    : `Hands-On Practice on ${mainTopic}`;

  return {
    hour1: {
      title: `Concept & Core Topics: ${mainTopic}`,
      focus:
        lesson.learningObjective?.trim() ||
        `Introduce ${mainTopic} with real-life story, clear definitions, key features, and classroom examples.`,
      subtopics: parsedSubs.length > 0 ? parsedSubs : [mainTopic, 'Key Concepts & Examples'],
      durationMinutes: 60,
    },
    hour2: {
      title: 'Practical Lab, Topic Assignment & 2-Level Quiz',
      focus: `Apply ${mainTopic} through ${labTitle}, complete the topic-based assignment, and attempt both Basic and Advanced (Class 8–10) quiz levels.`,
      subtopics: [
        ...exampleTitles.slice(0, 2),
        'Topic-Based Assignment',
        'Quiz: Basic + Advanced (Class 8–10)',
      ],
      durationMinutes: 60,
    },
  };
}

/**
 * Safely updates `teachingStatus` and/or `sessionPlan` inside `practicalActivity` without
 * erasing any existing Practical Lab fields.
 */
export function withSessionMeta(
  existing: PracticalActivity | undefined,
  patch: {
    teachingStatus?: TeachingProgressStatus;
    sessionPlan?: TwoHourSessionPlan;
  }
): PracticalActivity {
  const base: PracticalActivity = existing
    ? { ...existing }
    : {
        title: '',
        objective: '',
        durationMinutes: 120,
        materials: [],
        steps: [],
        expectedOutcome: '',
      };
  if (patch.teachingStatus !== undefined) {
    base.teachingStatus = patch.teachingStatus;
  }
  if (patch.sessionPlan !== undefined) {
    base.sessionPlan = patch.sessionPlan;
  }
  return base;
}

/**
 * Preserves existing `teachingStatus` and `sessionPlan` when regenerating the Practical Lab.
 */
export function mergePracticalPreservingMeta(
  existing: PracticalActivity | undefined,
  nextLab: PracticalActivity | undefined
): PracticalActivity | undefined {
  if (!nextLab) return existing;
  return {
    ...nextLab,
    ...(existing?.teachingStatus ? { teachingStatus: existing.teachingStatus } : {}),
    ...(nextLab.sessionPlan || existing?.sessionPlan
      ? { sessionPlan: nextLab.sessionPlan || existing?.sessionPlan }
      : {}),
  };
}

/**
 * Groups a lesson's quiz questions into Basic (topics & sub-topics) and Advanced (Class 8–10).
 * Legacy questions without a `level` field are treated as Basic.
 */
export function getQuizByLevel(lesson: Lesson): {
  basic: QuizQuestion[];
  advanced: QuizQuestion[];
  all: QuizQuestion[];
  hasTwoLevels: boolean;
} {
  const all = Array.isArray(lesson.quizQuestions) ? lesson.quizQuestions : [];
  const basic = all.filter((q) => q.level !== 'advanced');
  const advanced = all.filter((q) => q.level === 'advanced');
  return {
    basic,
    advanced,
    all,
    hasTwoLevels: basic.length > 0 && advanced.length > 0,
  };
}

/**
 * Formats a compact quiz badge string for Admin tables (e.g. `B:5 · A:5`, `5 Qs`, or `Pending`).
 */
export function formatQuizBadge(lesson: Lesson): string {
  const { basic, advanced, all } = getQuizByLevel(lesson);
  if (all.length === 0) return 'Pending';
  if (advanced.length > 0) return `B:${basic.length} · A:${advanced.length}`;
  return `${all.length} Qs`;
}
