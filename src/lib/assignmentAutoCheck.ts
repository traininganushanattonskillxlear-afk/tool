import type {
  AssignmentAutoCheckResult,
  AssignmentBand,
  AssignmentQuestionCheck,
  AssignmentTier,
} from '../types/curriculum.ts';

export const AUTO_CHECK_META_KEY = '_autoCheck';

export interface AssignmentCheckItemInput {
  id: string;
  section: string;
  prompt: string;
  hint?: string;
  expectedAnswer?: string;
  studentAnswer: string;
}

export function normalizeQuestionKey(id: string): string {
  return String(id || '')
    .replace(/^(junior|senior)_/i, '')
    .trim()
    .toLowerCase();
}

export function getStudentAnswerForQuestion(
  responses: Record<string, string> | undefined,
  questionId: string,
  band: AssignmentBand,
  isRestrictedStudent: boolean
): string {
  if (!responses) return '';
  if (isRestrictedStudent) {
    return String(responses[questionId] ?? responses[`${band}_${questionId}`] ?? '').trim();
  }
  return String(responses[`${band}_${questionId}`] ?? responses[questionId] ?? '').trim();
}

export function collectAssignmentCheckItems(
  assignment: AssignmentTier,
  responses: Record<string, string> | undefined,
  band: AssignmentBand,
  isRestrictedStudent: boolean
): AssignmentCheckItemInput[] {
  const sections: Array<[string, AssignmentTier['remember']]> = [
    ['A. Remember', assignment.remember || []],
    ['B. Understand', assignment.understand || []],
    ['C. Apply', assignment.apply || []],
    ['D. Think', assignment.think || []],
  ];

  const items: AssignmentCheckItemInput[] = [];
  for (const [sectionLabel, list] of sections) {
    for (const q of list) {
      if (!q?.id || !q?.prompt) continue;
      items.push({
        id: String(q.id).trim(),
        section: sectionLabel,
        prompt: String(q.prompt).trim(),
        hint: q.hint ? String(q.hint).trim() : undefined,
        studentAnswer: getStudentAnswerForQuestion(responses, q.id, band, isRestrictedStudent),
      });
    }
  }

  if (assignment.creativeActivity?.title || assignment.creativeActivity?.instructions) {
    items.push({
      id: 'C1',
      section: 'E. Creative Activity',
      prompt: [assignment.creativeActivity.title, assignment.creativeActivity.instructions]
        .filter(Boolean)
        .join(' — '),
      hint: assignment.creativeActivity.deliverable || undefined,
      studentAnswer: getStudentAnswerForQuestion(responses, 'C1', band, isRestrictedStudent),
    });
  }

  return items;
}

export function computeResponseSignature(band: AssignmentBand, items: AssignmentCheckItemInput[]): string {
  const payload = items
    .map((it) => `${normalizeQuestionKey(it.id)}:${it.studentAnswer.replace(/\s+/g, ' ').trim()}`)
    .join('|');
  // Compact deterministic hash suitable for Firestore map string storage
  let hash = 5381;
  const src = `${band}::${payload}`;
  for (let i = 0; i < src.length; i += 1) {
    hash = ((hash << 5) + hash + src.charCodeAt(i)) | 0;
  }
  return `${band}_${(hash >>> 0).toString(36)}`;
}

export function hasAnyWrittenAnswer(items: AssignmentCheckItemInput[]): boolean {
  return items.some((it) => it.studentAnswer.trim().length > 0);
}

export function parseAutoCheckResult(
  responses?: Record<string, unknown>
): AssignmentAutoCheckResult | null {
  const raw = responses?.[AUTO_CHECK_META_KEY];
  if (!raw) return null;
  try {
    const parsed = (
      typeof raw === 'string' ? JSON.parse(raw) : raw
    ) as AssignmentAutoCheckResult;
    if (!parsed || !Array.isArray(parsed.results)) return null;
    if (typeof parsed.scorePercent !== 'number' || !Number.isFinite(parsed.scorePercent)) {
      const total = parsed.totalQuestions || parsed.results.length;
      const correct = parsed.correctCount ?? parsed.results.filter((r) => r.status === 'correct').length;
      const partial = parsed.partialCount ?? parsed.results.filter((r) => r.status === 'partial').length;
      parsed.totalQuestions = total;
      parsed.correctCount = correct;
      parsed.partialCount = partial;
      parsed.scorePercent = total > 0 ? Math.round(((correct + partial * 0.5) / total) * 100) : 0;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function serializeAutoCheckResult(result: AssignmentAutoCheckResult): string {
  // Keep compact to stay well below Firestore document size limits
  const trimmed: AssignmentAutoCheckResult = {
    ...result,
    overallFeedback: String(result.overallFeedback || '').slice(0, 500),
    results: result.results.map((r) => ({
      id: String(r.id || '').slice(0, 20),
      section: String(r.section || '').slice(0, 40),
      status: r.status,
      feedback: String(r.feedback || '').slice(0, 400),
      correctAnswer: String(r.correctAnswer || '').slice(0, 700),
    })),
  };
  return JSON.stringify(trimmed);
}

export function lookupCheckForQuestion(
  autoCheck: AssignmentAutoCheckResult | null,
  questionId: string
): AssignmentQuestionCheck | null {
  if (!autoCheck?.results?.length) return null;
  const key = normalizeQuestionKey(questionId);
  return (
    autoCheck.results.find((r) => normalizeQuestionKey(r.id) === key) || null
  );
}

export function getAssignmentScoreBadgeClass(scorePercent: number): string {
  if (scorePercent >= 80) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (scorePercent >= 50) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  return 'bg-red-50 text-red-700 border-red-200';
}

export function getAssignmentScoreTextClass(scorePercent: number): string {
  if (scorePercent >= 80) return 'text-emerald-700';
  if (scorePercent >= 50) return 'text-amber-700';
  return 'text-red-700';
}

export interface StudentAssignmentScoreStats {
  submittedCount: number;
  checkedCount: number;
  pendingCheckCount: number;
  avgScorePercent: number | null;
  totalCorrect: number;
  totalPartial: number;
  totalWrong: number;
  totalQuestions: number;
}

export function computeStudentAssignmentScoreStats(
  progressRecords: Array<{ assignmentSubmitted?: boolean; assignmentResponses?: Record<string, string> }>
): StudentAssignmentScoreStats {
  let submittedCount = 0;
  let checkedCount = 0;
  let scoreSum = 0;
  let totalCorrect = 0;
  let totalPartial = 0;
  let totalWrong = 0;
  let totalQuestions = 0;

  for (const p of progressRecords) {
    if (p.assignmentSubmitted) submittedCount += 1;
    const autoCheck = parseAutoCheckResult(p.assignmentResponses);
    if (!autoCheck) continue;
    if (typeof autoCheck.scorePercent === 'number' && Number.isFinite(autoCheck.scorePercent)) {
      checkedCount += 1;
      scoreSum += autoCheck.scorePercent;
    }
    totalCorrect += autoCheck.correctCount || 0;
    totalPartial += autoCheck.partialCount || 0;
    totalWrong += autoCheck.wrongCount || 0;
    totalQuestions += autoCheck.totalQuestions || 0;
  }

  return {
    submittedCount,
    checkedCount,
    pendingCheckCount: Math.max(0, submittedCount - checkedCount),
    avgScorePercent: checkedCount > 0 ? Math.round(scoreSum / checkedCount) : null,
    totalCorrect,
    totalPartial,
    totalWrong,
    totalQuestions,
  };
}

