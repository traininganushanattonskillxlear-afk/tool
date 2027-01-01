import type {
  AnswerKey,
  AnswerKeyItem,
  Assignment,
  AssignmentBand,
  AssignmentTier,
} from '../types/curriculum.ts';

export interface AssignmentApiResult {
  difficulty?: string;
  remember?: Assignment['remember'];
  understand?: Assignment['understand'];
  apply?: Assignment['apply'];
  think?: Assignment['think'];
  creativeActivity?: Assignment['creativeActivity'];
  answers?: AnswerKeyItem[];
  gradingNotes?: string;
  junior?: AssignmentTier & { answers?: AnswerKeyItem[]; gradingNotes?: string };
  senior?: AssignmentTier & { answers?: AnswerKeyItem[]; gradingNotes?: string };
}

/**
 * Extracts a numeric standard/grade (e.g. 4..10) from strings like "Class 6",
 * "Std 8", "class_7", "9th", or a raw number.
 */
export function parseStandardNumber(value?: string | number | null): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value >= 1 && value <= 12 ? Math.round(value) : null;
  }
  const text = String(value || '').trim();
  if (!text) return null;
  const match = text.match(/(?:class|std|standard|grade)[\s_-]*(\d{1,2})/i) || text.match(/\b(\d{1,2})\b/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 1 && num <= 12 ? num : null;
}

/**
 * Maps any standard/class to one of the two assignment levels:
 * - Std 4–6  -> 'junior'
 * - Std 7–10 -> 'senior'
 */
export function getAssignmentBandForClass(value?: string | number | null): AssignmentBand {
  const num = parseStandardNumber(value);
  if (num !== null && num >= 7) return 'senior';
  return 'junior';
}

export function getAssignmentBandLabel(band: AssignmentBand): string {
  return band === 'junior' ? 'Std 4–6 (Junior)' : 'Std 7–10 (Senior)';
}

export function getAssignmentBandShortLabel(band: AssignmentBand): string {
  return band === 'junior' ? 'Std 4–6' : 'Std 7–10';
}

export function getAssignmentBandSlug(band: AssignmentBand): string {
  return band === 'junior' ? 'Std_4-6_Junior' : 'Std_7-10_Senior';
}

function tierHasQuestions(tier?: AssignmentTier | null): boolean {
  if (!tier) return false;
  return Boolean(
    (tier.remember && tier.remember.length > 0) ||
      (tier.understand && tier.understand.length > 0) ||
      (tier.apply && tier.apply.length > 0) ||
      (tier.think && tier.think.length > 0)
  );
}

export function hasTwoLevelAssignment(assignment?: Assignment | null): boolean {
  if (!assignment) return false;
  return tierHasQuestions(assignment.junior) && tierHasQuestions(assignment.senior);
}

/**
 * Resolves a single band's Assignment + AnswerKey view from a two-level or legacy document.
 * Always keeps Questions and Answers strictly separable.
 */
export function resolveAssignmentForBand(
  assignment: Assignment,
  answerKey: AnswerKey | null | undefined,
  band: AssignmentBand
): {
  assignment: Assignment;
  answerKey: AnswerKey | null;
  band: AssignmentBand;
  bandLabel: string;
  bandSlug: string;
  isDedicatedTier: boolean;
} {
  const tier = band === 'junior' ? assignment.junior : assignment.senior;
  const isDedicatedTier = tierHasQuestions(tier);

  const resolvedAssignment: Assignment = isDedicatedTier && tier
    ? {
        ...assignment,
        difficulty: tier.difficulty || assignment.difficulty,
        remember: tier.remember || [],
        understand: tier.understand || [],
        apply: tier.apply || [],
        think: tier.think || [],
        creativeActivity: tier.creativeActivity || assignment.creativeActivity,
      }
    : assignment;

  let resolvedAnswerKey: AnswerKey | null = null;
  if (answerKey) {
    const bandAnswers = band === 'junior' ? answerKey.juniorAnswers : answerKey.seniorAnswers;
    const bandNotes = band === 'junior' ? answerKey.juniorGradingNotes : answerKey.seniorGradingNotes;
    if (bandAnswers && bandAnswers.length > 0) {
      resolvedAnswerKey = {
        ...answerKey,
        answers: bandAnswers,
        gradingNotes: bandNotes || answerKey.gradingNotes,
      };
    } else if (answerKey.answers && answerKey.answers.length > 0) {
      resolvedAnswerKey = {
        ...answerKey,
        answers: answerKey.answers,
        gradingNotes: answerKey.gradingNotes,
      };
    }
  }

  return {
    assignment: resolvedAssignment,
    answerKey: resolvedAnswerKey,
    band,
    bandLabel: getAssignmentBandLabel(band),
    bandSlug: getAssignmentBandSlug(band),
    isDedicatedTier,
  };
}

/**
 * Builds normalized two-level Firestore payloads for Assignment and AnswerKey.
 * Mirrors the active class's band (or junior) into legacy top-level fields so older views keep working.
 */
export function buildTwoLevelAssignmentPayload(params: {
  lessonId: string;
  classId: string;
  className: string;
  result: AssignmentApiResult;
}): {
  assignment: Omit<Assignment, 'updatedAt'>;
  answerKey: Omit<AnswerKey, 'updatedAt'>;
} {
  const { lessonId, classId, className, result } = params;
  const primaryBand = getAssignmentBandForClass(className);

  const stripTier = (
    raw: (AssignmentTier & { answers?: AnswerKeyItem[]; gradingNotes?: string }) | undefined,
    stdRange: string,
    defaultDiff: string
  ): AssignmentTier | undefined => {
    if (!raw) return undefined;
    return {
      difficulty: raw.difficulty || defaultDiff,
      stdRange,
      remember: Array.isArray(raw.remember) ? raw.remember : [],
      understand: Array.isArray(raw.understand) ? raw.understand : [],
      apply: Array.isArray(raw.apply) ? raw.apply : [],
      think: Array.isArray(raw.think) ? raw.think : [],
      creativeActivity: raw.creativeActivity || {
        title: 'Hands-On Exploration',
        instructions: 'Review today’s topic and share one example you found.',
        deliverable: 'Short notebook note or drawing.',
      },
    };
  };

  const juniorTier = stripTier(result.junior, 'Std 4–6', 'Easy · Std 4–6 (Junior)');
  const seniorTier = stripTier(result.senior, 'Std 7–10', 'Moderate–Challenge · Std 7–10 (Senior)');

  const legacyFallbackTier: AssignmentTier = {
    difficulty: result.difficulty || 'Standard',
    stdRange: getAssignmentBandShortLabel(primaryBand),
    remember: result.remember || [],
    understand: result.understand || [],
    apply: result.apply || [],
    think: result.think || [],
    creativeActivity: result.creativeActivity || {
      title: 'Topic Practice Activity',
      instructions: 'Review today’s lesson and apply the key concept.',
      deliverable: 'Short written response or sketch.',
    },
  };

  const primaryTier =
    (primaryBand === 'senior' ? seniorTier || juniorTier : juniorTier || seniorTier) ||
    legacyFallbackTier;

  const juniorAnswers = Array.isArray(result.junior?.answers) ? result.junior!.answers! : undefined;
  const juniorGradingNotes = result.junior?.gradingNotes;
  const seniorAnswers = Array.isArray(result.senior?.answers) ? result.senior!.answers! : undefined;
  const seniorGradingNotes = result.senior?.gradingNotes;

  const primaryAnswers =
    (primaryBand === 'senior'
      ? seniorAnswers || juniorAnswers
      : juniorAnswers || seniorAnswers) ||
    (Array.isArray(result.answers) ? result.answers : []);

  const primaryNotes =
    (primaryBand === 'senior'
      ? seniorGradingNotes || juniorGradingNotes
      : juniorGradingNotes || seniorGradingNotes) ||
    result.gradingNotes;

  const assignment: Omit<Assignment, 'updatedAt'> = {
    lessonId,
    classId,
    status: 'published',
    difficulty: primaryTier.difficulty,
    level: juniorTier && seniorTier ? 'both' : primaryBand,
    remember: primaryTier.remember,
    understand: primaryTier.understand,
    apply: primaryTier.apply,
    think: primaryTier.think,
    creativeActivity: primaryTier.creativeActivity,
    ...(juniorTier ? { junior: juniorTier } : {}),
    ...(seniorTier ? { senior: seniorTier } : {}),
  };

  const answerKey: Omit<AnswerKey, 'updatedAt'> = {
    lessonId,
    answers: primaryAnswers,
    ...(primaryNotes ? { gradingNotes: primaryNotes } : {}),
    ...(juniorAnswers?.length ? { juniorAnswers } : {}),
    ...(juniorGradingNotes ? { juniorGradingNotes } : {}),
    ...(seniorAnswers?.length ? { seniorAnswers } : {}),
    ...(seniorGradingNotes ? { seniorGradingNotes } : {}),
  };

  return { assignment, answerKey };
}
