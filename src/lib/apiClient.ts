import type {
  AnswerKey,
  Assignment,
  Lesson,
  PptContent,
  PracticalActivity,
  QualityReport,
  QuizQuestion,
  SyllabusAnalysisResult,
  VideoContent,
  WeeklyWorksheet,
} from '../types/curriculum.ts';
import {
  clientDownloadAssignmentPdf,
  clientDownloadLessonZip,
  clientDownloadPptxDeck,
  clientDownloadQuizPdf,
  clientDownloadTheoryPdf,
  clientDownloadWeeklyWorksheetPdf,
} from './clientExporters.ts';
import { buildLocalPptSlides } from './localPptBuilder.ts';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status}).`);
  }
  return data as T;
}

export async function apiAnalyzeSyllabus(
  params: {
    fileName: string;
    base64Data: string;
    className: string;
    subjectName: string;
    academicYear: string;
    teachingHoursPerWeek: number;
    targetDays?: number;
    classDays?: string[];
    startTime?: string;
    endTime?: string;
    startDate?: string;
  },
  onStatus?: (message: string) => void
): Promise<{
  fileType: string;
  extractedContent: string;
  analysis: SyllabusAnalysisResult;
}> {
  const res = await fetch('/api/ai/analyze-syllabus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const contentType = res.headers.get('Content-Type') || '';
  if (!res.ok || !contentType.includes('application/x-ndjson')) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Request failed (${res.status}).`);
    }
    return data as {
      fileType: string;
      extractedContent: string;
      analysis: SyllabusAnalysisResult;
    };
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Streaming response unavailable in this browser.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let finalData: {
    fileType: string;
    extractedContent: string;
    analysis: SyllabusAnalysisResult;
  } | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let event: {
        type?: string;
        message?: string;
        error?: string;
        data?: {
          fileType: string;
          extractedContent: string;
          analysis: SyllabusAnalysisResult;
        };
      };
      try {
        event = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (event.type === 'heartbeat') continue;
      if (event.type === 'status' && event.message) {
        onStatus?.(event.message);
      } else if (event.type === 'error') {
        throw new Error(event.error || 'Syllabus analysis failed.');
      } else if (event.type === 'done' && event.data) {
        finalData = event.data;
      }
    }
  }

  if (buffer.trim()) {
    try {
      const event = JSON.parse(buffer.trim());
      if (event.type === 'error') {
        throw new Error(event.error || 'Syllabus analysis failed.');
      }
      if (event.type === 'done' && event.data) {
        finalData = event.data;
      }
    } catch (err) {
      if (err instanceof Error && !err.message.includes('JSON')) {
        throw err;
      }
    }
  }

  if (!finalData) {
    throw new Error('Syllabus analysis ended unexpectedly. Please try again.');
  }
  return finalData;
}

export async function apiGenerateLesson(params: {
  className: string;
  subjectName: string;
  syllabusContext: string;
  chapterName: string;
  dayNumber: number;
  topicName: string;
  subtopic: string;
  learningObjective?: string;
}) {
  return postJson<{ lesson: Partial<Lesson> }>('/api/ai/generate-lesson', params);
}

export async function apiTransformLesson(params: {
  action: 'simplify' | 'detail' | 'change_examples' | 'more_examples' | 'regenerate_section';
  className: string;
  lesson: Partial<Lesson>;
  selectedSection?: string;
  instruction?: string;
}) {
  return postJson<{ updates: Partial<Lesson> }>('/api/ai/transform-lesson', params);
}

export async function apiGeneratePpt(params: {
  className: string;
  subjectName: string;
  chapterName?: string;
  chapterTopics?: string[];
  mode?: 'day' | 'chapter';
  lesson: Partial<Lesson>;
}) {
  const res = await fetch('/api/ai/generate-ppt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (res.status === 404) {
    return buildLocalPptSlides(params);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status}).`);
  }
  return data as { slides: PptContent['slides'] };
}

export async function apiGenerateVideo(params: {
  className: string;
  subjectName: string;
  lesson: Partial<Lesson>;
}) {
  return postJson<{
    video: { durationMinutes: number; voiceoverTone: string; scenes: VideoContent['scenes'] };
  }>('/api/ai/generate-video', params);
}

export async function apiGenerateAssignment(params: {
  className: string;
  subjectName: string;
  lesson: Partial<Lesson>;
}) {
  type TierResponse = {
    difficulty: string;
    remember: Assignment['remember'];
    understand: Assignment['understand'];
    apply: Assignment['apply'];
    think: Assignment['think'];
    creativeActivity: Assignment['creativeActivity'];
    answers: AnswerKey['answers'];
    gradingNotes: string;
  };
  return postJson<{
    result: TierResponse & {
      junior?: TierResponse;
      senior?: TierResponse;
    };
  }>('/api/ai/generate-assignment', params);
}

export async function apiRunQualityCheck(params: {
  className: string;
  lesson: Partial<Lesson>;
  ppt?: PptContent | null;
  assignment?: Assignment | null;
}) {
  return postJson<{ report: QualityReport }>('/api/ai/quality-check', params);
}

export async function apiCheckAssignment(params: {
  className: string;
  subjectName: string;
  band: 'junior' | 'senior';
  lesson: Partial<Lesson>;
  items: Array<{
    id: string;
    section: string;
    prompt: string;
    hint?: string;
    expectedAnswer?: string;
    studentAnswer: string;
  }>;
}) {
  return postJson<{
    evaluation: {
      band: 'junior' | 'senior';
      checkedAt: string;
      totalQuestions: number;
      correctCount: number;
      partialCount: number;
      wrongCount: number;
      unansweredCount: number;
      scorePercent: number;
      overallFeedback: string;
      results: Array<{
        id: string;
        section: string;
        status: 'correct' | 'partial' | 'wrong' | 'unanswered';
        feedback: string;
        correctAnswer: string;
      }>;
    };
  }>('/api/ai/check-assignment', params);
}

export async function downloadTheoryPdf(lesson: Lesson, className: string, subjectName: string) {
  return clientDownloadTheoryPdf(lesson, className, subjectName);
}

export async function apiGenerateTwoLevelQuiz(params: {
  className: string;
  subjectName: string;
  lesson: Partial<Lesson>;
}) {
  return postJson<{ quizQuestions: QuizQuestion[] }>('/api/ai/generate-quiz', params);
}

export async function downloadQuizPdf(
  lesson: Lesson,
  className: string,
  subjectName: string,
  includeAnswers = false,
  levelFilter: 'all' | 'basic' | 'advanced' = 'all'
) {
  return clientDownloadQuizPdf(lesson, className, subjectName, includeAnswers, levelFilter);
}

export async function downloadAssignmentPdf(
  lesson: Lesson,
  assignment: Assignment,
  className: string,
  subjectName: string,
  answerKey?: AnswerKey | null,
  includeQuestionsWithAnswers = false,
  bandLabel?: string,
  bandSlug?: string
) {
  return clientDownloadAssignmentPdf(
    lesson,
    assignment,
    className,
    subjectName,
    answerKey ?? null,
    includeQuestionsWithAnswers,
    bandLabel,
    bandSlug
  );
}

export async function apiGeneratePractical(params: {
  className: string;
  subjectName: string;
  lesson: Partial<Lesson>;
}) {
  return postJson<{ practicalActivity: PracticalActivity }>('/api/ai/generate-practical', params);
}

export async function apiGenerateWeeklyAssignment(params: {
  className: string;
  subjectName: string;
  weekLabel: string;
  lessons: Array<Partial<Lesson>>;
}) {
  return postJson<{ worksheet: WeeklyWorksheet }>('/api/ai/generate-weekly-assignment', params);
}

export async function downloadWeeklyWorksheetPdf(
  worksheet: WeeklyWorksheet,
  className: string,
  subjectName: string
) {
  return clientDownloadWeeklyWorksheetPdf(worksheet, className, subjectName);
}

export async function downloadPptxDeck(
  lesson: Lesson,
  ppt: PptContent,
  className: string,
  subjectName: string
) {
  return clientDownloadPptxDeck(lesson, ppt, className, subjectName);
}

export async function downloadLessonZip(params: {
  lesson: Lesson;
  className: string;
  subjectName: string;
  ppt?: PptContent | null;
  assignment?: Assignment | null;
  answerKey?: AnswerKey | null;
  video?: VideoContent | null;
  includeQuizAnswers?: boolean;
}) {
  return clientDownloadLessonZip(params);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma !== -1 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}
