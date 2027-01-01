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

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'your', 'what', 'when',
  'where', 'which', 'how', 'why', 'who', 'are', 'was', 'were', 'can', 'will',
  'into', 'about', 'have', 'has', 'had', 'not', 'but', 'you', 'one', 'two',
  'give', 'name', 'list', 'write', 'explain', 'describe', 'example', 'examples',
  'today', 'lesson', 'class', 'topic', 'using', 'used', 'does', 'did',
]);

function significantWords(text: string): Set<string> {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
  );
}

function collectTierPrompts(tier?: AssignmentTier | null): string[] {
  if (!tier) return [];
  return [
    ...(tier.remember || []).map((q) => q.prompt),
    ...(tier.understand || []).map((q) => q.prompt),
    ...(tier.apply || []).map((q) => q.prompt),
    ...(tier.think || []).map((q) => q.prompt),
  ].filter(Boolean);
}

/**
 * Counts how many Senior (Std 7–10) questions match or closely overlap (>= 60% shared key words)
 * with any Junior (Std 4–6) question.
 */
export function countOverlappingPrompts(assignment?: Assignment | null): number {
  if (!assignment || !hasTwoLevelAssignment(assignment)) return 0;
  const juniorSets = collectTierPrompts(assignment.junior).map((p) => ({
    raw: p.trim().toLowerCase(),
    words: significantWords(p),
  }));
  const seniorPrompts = collectTierPrompts(assignment.senior);

  let overlaps = 0;
  for (const sp of seniorPrompts) {
    const raw = sp.trim().toLowerCase();
    const sWords = significantWords(sp);
    const matches = juniorSets.some((j) => {
      if (j.raw === raw) return true;
      if (j.words.size === 0 || sWords.size === 0) return false;
      let shared = 0;
      for (const w of sWords) {
        if (j.words.has(w)) shared += 1;
      }
      const union = j.words.size + sWords.size - shared;
      return union > 0 && shared / union >= 0.6;
    });
    if (matches) overlaps += 1;
  }
  return overlaps;
}

export function hasDistinctTwoLevelQuestions(assignment?: Assignment | null): boolean {
  if (!hasTwoLevelAssignment(assignment)) return false;
  return countOverlappingPrompts(assignment) === 0;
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
