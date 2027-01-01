import { GoogleGenAI } from '@google/genai';

let cachedGeminiKey = '';
let cachedGeminiClient: GoogleGenAI | null = null;
let cachedAudioKey = '';
let cachedAudioClient: GoogleGenAI | null = null;

function resolveGeminiApiKey(): string {
  let key = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  // Strip accidental surrounding quotes or pasted "GEMINI_API_KEY=" prefix
  key = key.replace(/^GEMINI_API_KEY\s*=\s*/i, '').trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1).trim();
  }
  if (!key) {
    throw new Error(
      'GEMINI_API_KEY_MISSING: Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets (or your Vercel Project Settings > Environment Variables) and redeploy.'
    );
  }
  return key;
}

export function extractGeminiErrorDetails(
  err: unknown,
  fallbackMessage: string
): { status: number; message: string; isInvalidKey: boolean; isMissingKey: boolean; isQuota: boolean } {
  const rawMessage = err instanceof Error ? err.message : fallbackMessage;
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    statusCode?: number;
    status?: number;
    body?: string;
  };
  let parsedMessage = '';
  let reason = '';
  if (typeof errObj.body === 'string' && errObj.body.trim()) {
    try {
      const parsed = JSON.parse(errObj.body);
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      const inner = first?.error || first;
      if (typeof inner?.message === 'string') parsedMessage = inner.message;
      if (Array.isArray(inner?.details)) {
        const info = inner.details.find((d: { reason?: string }) => typeof d?.reason === 'string');
        if (info?.reason) reason = info.reason;
      }
      if (!reason && typeof inner?.status === 'string') reason = inner.status;
    } catch {
      parsedMessage = errObj.body.slice(0, 300);
    }
  }

  const combined = `${rawMessage} ${parsedMessage} ${reason}`;
  const isMissingKey =
    combined.includes('GEMINI_API_KEY_MISSING') ||
    combined.includes('Could not load the default credentials');
  const isInvalidKey =
    reason === 'API_KEY_INVALID' ||
    combined.includes('API_KEY_INVALID') ||
    combined.includes('API key not valid') ||
    combined.includes('PERMISSION_DENIED');
  const isQuota =
    errObj.statusCode === 429 ||
    errObj.status === 429 ||
    combined.includes('RESOURCE_EXHAUSTED') ||
    combined.includes('quota');

  if (isMissingKey) {
    return {
      status: 401,
      message:
        'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets (or Vercel Project Settings > Environment Variables) and redeploy.',
      isInvalidKey: false,
      isMissingKey: true,
      isQuota: false,
    };
  }
  if (isInvalidKey) {
    return {
      status: 401,
      message:
        'Your GEMINI_API_KEY was rejected as invalid. Copy a fresh key from https://aistudio.google.com/apikey, paste only the key value (no quotes or spaces) into Vercel Settings > Environment Variables, and redeploy.',
      isInvalidKey: true,
      isMissingKey: false,
      isQuota: false,
    };
  }
  if (isQuota) {
    return {
      status: 429,
      message: 'AI quota limit reached. Please wait a moment and try again.',
      isInvalidKey: false,
      isMissingKey: false,
      isQuota: true,
    };
  }

  const status =
    typeof errObj.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode < 600
      ? errObj.statusCode
      : typeof errObj.status === 'number' && errObj.status >= 400 && errObj.status < 600
        ? errObj.status
        : 500;
  const cleanMessage = parsedMessage || (rawMessage.includes('httpMeta') ? fallbackMessage : rawMessage) || fallbackMessage;
  return { status, message: cleanMessage, isInvalidKey: false, isMissingKey: false, isQuota: false };
}

export function getGeminiClient(): GoogleGenAI {
  const key = resolveGeminiApiKey();
  if (!cachedGeminiClient || cachedGeminiKey !== key) {
    cachedGeminiKey = key;
    cachedGeminiClient = new GoogleGenAI({
      apiKey: key,
      vertexai: false,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGeminiClient;
}

// TTS requires v1beta (SDK 3.0+ defaults to v1).
export function getAudioClient(): GoogleGenAI {
  const key = resolveGeminiApiKey();
  if (!cachedAudioClient || cachedAudioKey !== key) {
    cachedAudioKey = key;
    cachedAudioClient = new GoogleGenAI({
      apiKey: key,
      vertexai: false,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioClient;
}

const MODEL_NAME = 'gemini-3.5-flash-lite';
const TTS_MODEL_NAME = 'gemini-3.8-flash-lite-tts';

const CLASS_GUIDES: Record<string, string> = {
  '4': 'Class 4 (ages 9–10, Beginner): Use very simple everyday words, cheerful short stories, playful relatable examples (games, cartoons, family phone, pets, school), and very short sentences. NEVER use Class 8/9 or university jargon like "neural network backpropagation" or "stochastic gradient".',
  '5': 'Class 5 (ages 10–11, Beginner to Basic Intermediate): Use simple crisp definitions, familiar daily situations, slightly richer examples, and fun hands-on activities. Avoid dense jargon.',
  '6': 'Class 6 (ages 11–12, Intermediate Foundation): Use clear structured explanations, simple comparisons (e.g. humans vs machines), practical school/home examples, and logical steps.',
  '7': 'Class 7 (ages 12–13, Intermediate): Use deeper conceptual understanding, real-world system examples (maps, spam filters, smart sensors), and cause-and-effect reasoning questions.',
  '8': 'Class 8 (ages 13–14, Intermediate to Advanced School): Introduce proper technical vocabulary with clear plain-English meanings, mini case studies, structured problem-solving, and ethical awareness.',
  '9': 'Class 9 (ages 14–15, Advanced School): Provide strong technical clarity, real industry case studies, analytical reasoning, system thinking, limitations, and responsible innovation perspectives.',
  '10': 'Class 10 (ages 15–16, Senior School Foundation): Provide crisp technical accuracy, real-world architecture/system trade-offs, analytical evaluation, problem-solving scenarios, and ethics/governance reasoning.',
};

export function getClassGuide(className: string): string {
  const numMatch = className.match(/\d+/);
  const grade = numMatch ? numMatch[0] : '6';
  return CLASS_GUIDES[grade] || CLASS_GUIDES['6'];
}

function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  return trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function extractTextFromInteraction(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text;
  }
  if (Array.isArray(obj.steps)) {
    const chunks: string[] = [];
    for (const step of obj.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === 'text' && typeof block.text === 'string') {
            chunks.push(block.text);
          }
        }
      }
    }
    return chunks.join('');
  }
  return '';
}

function parseJsonResponse<T>(raw: string | undefined): T {
  const text = stripCodeFences(raw || '');
  if (!text) {
    throw new Error('The AI service returned an empty response. Please try again.');
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1)) as T;
      } catch (innerErr) {
        console.error('[AI JSON Parse Failed - sliced]', {
          length: text.length,
          head: text.slice(0, 300),
          tail: text.slice(-300),
          error: innerErr instanceof Error ? innerErr.message : String(innerErr),
        });
        throw new Error('Could not parse structured AI response. Please retry.');
      }
    }
    console.error('[AI JSON Parse Failed - no braces]', {
      length: text.length,
      head: text.slice(0, 300),
      tail: text.slice(-300),
    });
    throw new Error('Could not parse structured AI response. Please retry.');
  }
}

export interface AnalyzeSyllabusInput {
  fileName: string;
  fileType: string;
  textContent: string;
  base64Pdf?: string;
  className: string;
  subjectName: string;
  academicYear: string;
  teachingHoursPerWeek: number;
  targetDays?: number;
  classDays?: string[];
  startTime?: string;
  endTime?: string;
  sessionHours?: number;
  onProgress?: (charsReceived: number) => void;
}

const SYLLABUS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    academicYear: { type: 'string' },
    className: { type: 'string' },
    subjectName: { type: 'string' },
    board: { type: 'string' },
    extractedSummary: { type: 'string' },
    recommendedTotalDays: { type: 'integer' },
    chapters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          chapterNumber: { type: 'integer' },
          chapterName: { type: 'string' },
          description: { type: 'string' },
          learningObjectives: { type: 'array', items: { type: 'string' } },
          expectedOutcomes: { type: 'array', items: { type: 'string' } },
          prerequisites: { type: 'string' },
          difficulty: { type: 'string' },
          estimatedDays: { type: 'integer' },
          topics: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                topicName: { type: 'string' },
                subtopics: { type: 'array', items: { type: 'string' } },
                dayCount: { type: 'integer' },
              },
              required: ['topicName', 'subtopics', 'dayCount'],
            },
          },
        },
        required: [
          'chapterNumber',
          'chapterName',
          'description',
          'learningObjectives',
          'expectedOutcomes',
          'prerequisites',
          'difficulty',
          'estimatedDays',
          'topics',
        ],
      },
    },
    dayWisePlan: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dayNumber: { type: 'integer' },
          chapterNumber: { type: 'integer' },
          chapterName: { type: 'string' },
          topicName: { type: 'string' },
          subtopic: { type: 'string' },
          lessonType: { type: 'string' },
          learningObjective: { type: 'string' },
        },
        required: [
          'dayNumber',
          'chapterNumber',
          'chapterName',
          'topicName',
          'subtopic',
          'lessonType',
          'learningObjective',
        ],
      },
    },
  },
  required: [
    'academicYear',
    'className',
    'subjectName',
    'board',
    'extractedSummary',
    'recommendedTotalDays',
    'chapters',
    'dayWisePlan',
  ],
};

export async function analyzeSyllabusWithAI(input: AnalyzeSyllabusInput) {
  const classGuide = getClassGuide(input.className);
  const daysList = input.classDays?.length ? input.classDays.join(' and ') : 'Saturday and Sunday';
  const timeRange = `${input.startTime || '4:00 PM'} to ${input.endTime || '6:00 PM'}`;
  const sessionHrs = input.sessionHours ?? 2;
  const totalWeeklyHrs = input.teachingHoursPerWeek || (input.classDays?.length || 2) * sessionHrs;
  const maxSessionsHint = input.targetDays ? Math.min(Math.max(input.targetDays, 1), 60) : 32;

  const systemInstruction = `You are an expert school curriculum planner designing a day-wise curriculum strictly aligned to an uploaded official syllabus.
TARGET LEVEL: ${classGuide}
WEEKLY CLASS SCHEDULE: ${daysList}, from ${timeRange} (${sessionHrs} hours per class, ${totalWeeklyHrs} hours per week).
CRITICAL RULES:
1. Treat the uploaded syllabus as the SINGLE SOURCE OF TRUTH. Do NOT invent random chapters that are not present in the syllabus.
2. Preserve chapter numbering/order faithfully (if the PDF covers multiple classes/levels, organize concisely into main chapters/modules totaling at most ${maxSessionsHint} sessions unless explicitly smaller).
3. Calculate a practical session-by-session plan where EVERY "Day" corresponds to ONE ${sessionHrs}-hour live class (${daysList}, ${timeRange})${input.targetDays ? ` (target around ${input.targetDays} total sessions)` : ` (keep dayWisePlan concise, max ${maxSessionsHint} total sessions so the JSON finishes cleanly)`}.
4. Scope each ${sessionHrs}-hour session thoughtfully so students comfortably cover the concept story, explanation, hands-on activity, and recap within ${timeRange}.
5. Keep EVERY text field crisp and concise: max 1 short sentence for descriptions/objectives/summaries, max 2–3 short bullets per chapter, max 4 short subtopics per topic.
6. Include Revision/Activity and Assessment sessions at the end of chapters where helpful.
7. Output ONLY a single valid, complete JSON object strictly matching the schema. No markdown fences or extra commentary.`;

  const promptText = `Analyze this syllabus for ${input.className} — ${input.subjectName} (Academic Year: ${input.academicYear}, File: ${input.fileName}).
Schedule: ${input.classDays?.length || 2} classes every week on ${daysList}, timing ${timeRange} (${sessionHrs} hrs each, ${totalWeeklyHrs} hrs/week).
Extract concisely:
- academicYear, className, subjectName, board (if mentioned, else "School Curriculum")
- extractedSummary (1–2 concise sentences including the weekend class pacing)
- recommendedTotalDays (total number of ${sessionHrs}-hour class sessions, matching dayWisePlan.length)
- chapters: array with chapterNumber (integer >= 1), chapterName, description (1 short sentence), learningObjectives (2–3 short bullets), expectedOutcomes (2–3 short bullets), prerequisites (brief phrase), difficulty, estimatedDays (integer >= 1), topics (topicName, subtopics (max 4 short items), dayCount (integer >= 1))
- dayWisePlan: ordered array starting Day 1 (max ${maxSessionsHint} items) with dayNumber (integer >= 1), chapterNumber (integer >= 1), chapterName, topicName, subtopic, lessonType ("concept" | "revision" | "activity" | "assessment"), learningObjective (1 short sentence).
${input.textContent ? `\nOFFICIAL SYLLABUS CONTENT:\n${input.textContent.slice(0, 45000)}` : ''}`;

  const multimodalInput = input.base64Pdf
    ? [
        {
          type: 'document' as const,
          mime_type: 'application/pdf',
          data: input.base64Pdf,
        },
        {
          type: 'text' as const,
          text: promptText,
        },
      ]
    : promptText;

  // Attempt 1: Streaming with live progress updates
  try {
    const stream = await getGeminiClient().interactions.create({
      model: MODEL_NAME,
      system_instruction: systemInstruction,
      input: multimodalInput,
      generation_config: { thinking_level: 'minimal' },
      stream: true,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SYLLABUS_RESPONSE_SCHEMA,
      },
    });

    let outputText = '';
    for await (const event of stream) {
      if (event.event_type === 'error') {
        const errPayload = (event as { error?: { message?: string } }).error;
        throw new Error(errPayload?.message || 'AI stream returned an error.');
      }
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        outputText += event.delta.text;
        input.onProgress?.(outputText.length);
      } else if (event.event_type === 'interaction.completed' && !outputText.trim()) {
        outputText = extractTextFromInteraction((event as { interaction?: unknown }).interaction);
      }
    }

    return parseJsonResponse<Record<string, unknown>>(outputText);
  } catch (firstErr) {
    const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
    if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
      throw firstErr;
    }
    console.warn('[AI Analyze Syllabus] Stream attempt failed, retrying non-streamed:', msg);
  }

  // Attempt 2: Non-streamed fallback with tighter compactness hint
  const retryPrompt = `${promptText}\n\nIMPORTANT: Return ONLY one complete, closed JSON object strictly matching the schema. Keep the plan super concise (max 24 dayWisePlan items and short phrases) so the JSON closes completely.`;
  const retryInput = input.base64Pdf
    ? [
        {
          type: 'document' as const,
          mime_type: 'application/pdf',
          data: input.base64Pdf,
        },
        {
          type: 'text' as const,
          text: retryPrompt,
        },
      ]
    : retryPrompt;

  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: systemInstruction,
    input: retryInput,
    generation_config: { thinking_level: 'minimal' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: SYLLABUS_RESPONSE_SCHEMA,
    },
  });

  const fallbackText = extractTextFromInteraction(interaction);
  return parseJsonResponse<Record<string, unknown>>(fallbackText);
}

export interface LessonGenerationParams {
  className: string;
  subjectName: string;
  syllabusContext: string;
  chapterName: string;
  dayNumber: number;
  topicName: string;
  subtopic: string;
  learningObjective?: string;
}

export async function generateFullLessonWithAI(params: LessonGenerationParams) {
  const classGuide = getClassGuide(params.className);
  const systemInstruction = `You are a master school educator designing a complete daily lesson for ${params.className}.
LEVEL GUIDE: ${classGuide}
ABSOLUTE PEDAGOGICAL RULE — STORY BEHIND EVERY TOPIC & AI TOOL:
NEVER start the lesson directly with the main topic title, AI tool name, or textbook definition!
First tell the real-world story, relatable student situation, or origin backstory behind WHY this topic or AI tool exists (for example, the problem people or students faced before it was created).
ALWAYS follow this exact sequence:
Real-world Hook -> Short Relatable Story / Backstory Behind the Topic or AI Tool -> Thinking Question -> Reveal & Connect to Concept/Tool -> Simple Definition -> Detailed Explanation -> Simpler Analogy Explanation ("Let's make it simpler") -> Key Features -> Real-life Examples (mentioning real AI tools where relevant with simple stories) -> Analogy -> Real-world Applications -> Common Misconceptions -> Key Terms -> Key Takeaways -> Recap (5-6 concise points) -> Think About It (2-3 questions).
ALSO include:
- practicalActivity: A concrete hands-on classroom/home practical lab DIRECTLY built from today's exact theory topics, key features, and real-life examples above (title, objective, durationMinutes, materials, steps referencing the exact topic/examples taught, expectedOutcome), PLUS a "sessionPlan" breaking the 2-hour class into:
  - hour1: { title, focus, subtopics (2-4 concise sub-topics covered in Hour 1 — concept, story, definition & examples), durationMinutes: 60 }
  - hour2: { title, focus, subtopics (2-4 concise items covered in Hour 2 — practical lab, topic-based assignment, Basic & Advanced quiz review), durationMinutes: 60 }
- quizQuestions: EXACTLY 10 multiple-choice quiz questions divided into TWO levels:
  - 5 BASIC level questions (id "B1".."B5", level "basic"): directly based on today's exact topics, sub-topics, definitions, and examples.
  - 5 ADVANCED level questions (id "A1".."A5", level "advanced"): a little higher level suited for Class 8, 9 & 10 students (real-world scenarios, multi-step reasoning, limitations/trade-offs, comparing concepts, debugging/evaluating outputs).
  Each question has: id, level ("basic" or "advanced"), question, options (4 choices), correctIndex (0-3), short explanation.
Stay strictly aligned with the syllabus topic. Use vivid, culturally relatable school-age names and situations.`;

  const prompt = `Create the complete Day ${params.dayNumber} 2-hour session lesson (Theory + Hands-on Practical + 2-Hour Session Plan + 10-question 2-Level Quiz: 5 Basic + 5 Advanced).
Class: ${params.className}
Subject: ${params.subjectName}
Chapter: ${params.chapterName}
Topic: ${params.topicName}
Sub-topic: ${params.subtopic || params.topicName}
Learning Objective: ${params.learningObjective || `Understand ${params.topicName} clearly through real-life examples.`}
Syllabus Context: ${params.syllabusContext.slice(0, 3000)}`;

  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: systemInstruction,
    input: prompt,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          learningObjective: { type: 'string' },
          hook: { type: 'string' },
          story: { type: 'string' },
          thinkingQuestion: { type: 'string' },
          conceptIntro: { type: 'string' },
          definition: { type: 'string' },
          simplerExplanation: { type: 'string' },
          detailedExplanation: { type: 'string' },
          keyFeatures: {
            type: 'array',
            items: {
              type: 'object',
              properties: { title: { type: 'string' }, description: { type: 'string' } },
              required: ['title', 'description'],
            },
          },
          examples: {
            type: 'array',
            items: {
              type: 'object',
              properties: { title: { type: 'string' }, description: { type: 'string' } },
              required: ['title', 'description'],
            },
          },
          analogy: { type: 'string' },
          applications: { type: 'array', items: { type: 'string' } },
          misconceptions: {
            type: 'array',
            items: {
              type: 'object',
              properties: { myth: { type: 'string' }, truth: { type: 'string' } },
              required: ['myth', 'truth'],
            },
          },
          keyTerms: {
            type: 'array',
            items: {
              type: 'object',
              properties: { term: { type: 'string' }, definition: { type: 'string' } },
              required: ['term', 'definition'],
            },
          },
          takeaways: { type: 'array', items: { type: 'string' } },
          recap: { type: 'array', items: { type: 'string' } },
          thinkAboutIt: { type: 'array', items: { type: 'string' } },
          practicalActivity: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              objective: { type: 'string' },
              durationMinutes: { type: 'integer' },
              materials: { type: 'array', items: { type: 'string' } },
              steps: { type: 'array', items: { type: 'string' } },
              expectedOutcome: { type: 'string' },
              sessionPlan: {
                type: 'object',
                properties: {
                  hour1: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      focus: { type: 'string' },
                      subtopics: { type: 'array', items: { type: 'string' } },
                      durationMinutes: { type: 'integer' },
                    },
                    required: ['title', 'focus', 'subtopics', 'durationMinutes'],
                  },
                  hour2: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      focus: { type: 'string' },
                      subtopics: { type: 'array', items: { type: 'string' } },
                      durationMinutes: { type: 'integer' },
                    },
                    required: ['title', 'focus', 'subtopics', 'durationMinutes'],
                  },
                },
                required: ['hour1', 'hour2'],
              },
            },
            required: ['title', 'objective', 'durationMinutes', 'materials', 'steps', 'expectedOutcome', 'sessionPlan'],
          },
          quizQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                level: { type: 'string', enum: ['basic', 'advanced'] },
                question: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctIndex: { type: 'integer' },
                explanation: { type: 'string' },
              },
              required: ['id', 'level', 'question', 'options', 'correctIndex', 'explanation'],
            },
          },
        },
        required: [
          'title',
          'learningObjective',
          'hook',
          'story',
          'thinkingQuestion',
          'conceptIntro',
          'definition',
          'simplerExplanation',
          'detailedExplanation',
          'keyFeatures',
          'examples',
          'analogy',
          'applications',
          'misconceptions',
          'keyTerms',
          'takeaways',
          'recap',
          'thinkAboutIt',
          'practicalActivity',
          'quizQuestions',
        ],
      },
    },
  });

  return parseJsonResponse<Record<string, unknown>>(interaction.output_text);
}

export async function transformLessonWithAI(params: {
  action: 'simplify' | 'detail' | 'change_examples' | 'more_examples' | 'regenerate_section';
  className: string;
  lesson: Record<string, unknown>;
  selectedSection?: string;
  instruction?: string;
}) {
  const classGuide = getClassGuide(params.className);
  const actionMap = {
    simplify: 'Rewrite hook, story, definition, simplerExplanation, detailedExplanation, and analogy using much simpler everyday words suitable for younger learners while keeping complete accuracy.',
    detail: 'Expand detailedExplanation, keyFeatures, examples, applications, and keyTerms with richer explanations, comparisons, and depth appropriate for this class.',
    change_examples: 'Replace hook, story, analogy, examples, and applications with brand-new, fresh, memorable real-world scenarios that do NOT repeat the existing ones.',
    more_examples: 'Keep the existing theory intact and add 3–4 more age-appropriate, concrete examples and real-world applications.',
    regenerate_section: `Regenerate ONLY the section "${params.selectedSection || 'story'}"${params.instruction ? ` with instruction: ${params.instruction}` : ''}. Return only that field in the JSON object.`,
  };

  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: `You are refining an educational lesson for ${params.className}. ${classGuide}\nTask: ${actionMap[params.action]}\nAlways maintain real-life-first pedagogy and never start directly with textbook jargon.`,
    input: JSON.stringify(params.lesson),
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
    },
  });

  return parseJsonResponse<Record<string, unknown>>(interaction.output_text);
}

export async function generatePptWithAI(params: {
  className: string;
  subjectName: string;
  chapterName?: string;
  chapterTopics?: string[];
  mode?: 'day' | 'chapter';
  lesson: Record<string, unknown>;
}) {
  const classGuide = getClassGuide(params.className);
  const isChapterMode = params.mode === 'chapter' || Boolean(params.chapterTopics?.length);
  const scopeLabel = isChapterMode
    ? `CHAPTER-WISE deck for "${params.chapterName || String(params.lesson.chapterName || params.lesson.title || 'Chapter')}"`
    : `LESSON deck for Day ${String(params.lesson.dayNumber || 1)}: "${String(params.lesson.title || '')}"`;

  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: `You create rich, visually structured, classroom-ready PowerPoint decks for NATTON SkillX Junior (${scopeLabel}).
LEVEL GUIDE: ${classGuide}

CRITICAL PEDAGOGICAL & STRUCTURAL RULES:
1. Always open with the REAL-WORLD STORY / problem BEFORE revealing the textbook definition!
2. Include **detailed, clear, student-friendly definitions** (NOT vague one-word lines).
3. Include **vivid, relatable real-world examples** (with everyday AI tools or school/home stories).
4. Include **5 interactive classroom questions (Q1–Q5)** strictly based on the definitions and examples taught earlier in THIS deck. DO NOT show or hint the answers on the question slides! Tell students: "Answers will be revealed at the end of the slides."
5. Put **ALL answers (A1–A5)** ONLY on the FINAL **Answer Key** slides at the very end of the deck, matching Q1–Q5 exactly with brief friendly explanations!
6. Generate EXACTLY 16 slides with these exact \`layoutType\` values:
   - Slide 1 (\`layoutType: "cover"\`): Chapter/Topic Title, Class, Subject, NATTON SkillX Junior overview & 3-line agenda.
   - Slide 2 (\`layoutType: "story"\`): The Story Behind It — relatable everyday situation/problem (do NOT start with textbook definition!).
   - Slide 3 (\`layoutType: "definition"\`): Detailed Definition — full clear formal definition + plain-English explanation + what it means for students.
   - Slide 4 (\`layoutType: "concept"\`): How It Works — step-by-step breakdown & key features.
   - Slide 5 (\`layoutType: "example"\`): Detailed Example 1 — relatable real-life scenario clearly showing the definition in action.
   - Slide 6 (\`layoutType: "example"\`): Detailed Example 2 — second real-world example (mentioning a real AI tool or everyday tech with a tiny story!).
   - Slide 7 (\`layoutType: "question"\`): Ask the Class (Part 1) — Q1 and Q2 strictly testing Slide 3's definition and Slides 5–6's examples. NO answers on this slide!
   - Slide 8 (\`layoutType: "definition"\`): Key Terms & Deeper Definitions — 3–4 important terms from the chapter with crisp, detailed definitions.
   - Slide 9 (\`layoutType: "example"\`): More Real-World Applications & Chapter Examples — 3–4 concrete applications across daily life/school/jobs.
   - Slide 10 (\`layoutType: "concept"\`): Myths vs Facts — 3 common misconceptions busted clearly.
   - Slide 11 (\`layoutType: "question"\`): Ask the Class (Part 2) — Q3 and Q4 application/concept questions based on the chapter definitions & examples. NO answers on this slide!
   - Slide 12 (\`layoutType: "question"\`): Bonus Challenge Question — Q5 thoughtful real-world scenario question for group discussion. NO answer on this slide!
   - Slide 13 (\`layoutType: "recap"\`): Chapter Recap & Key Takeaways — 4–5 crisp memory points.
   - Slide 14 (\`layoutType: "activity"\`): Hands-on Activity & Daily Assignment — clear student challenge.
   - Slide 15 (\`layoutType: "answer_key"\`): Answer Key (Part 1: Q1 & Q2) — write "A1: ..." and "A2: ..." with clear, friendly explanations matching Slide 7 exactly!
   - Slide 16 (\`layoutType: "answer_key"\`): Answer Key (Part 2: Q3, Q4 & Q5) — write "A3: ...", "A4: ...", and "A5: ..." with clear, friendly explanations matching Slides 11–12 exactly!
7. For EVERY slide, set \`imageKey\` to the single most topic-relevant cartoon illustration from:
   - Topic visuals (prefer these whenever the slide discusses that topic!):
     - "vision" (computer vision, pixels, cameras, photos, face unlock, object detection)
     - "speech" (voice, sound waves, microphones, smart speakers, captions, language/NLP)
     - "ml_data" (machine learning, training data, datasets, sorting, labels, patterns, classification)
     - "robotics" (robots, drones, sensors, automation, motors, self-driving)
     - "genai" (generative AI, prompts, chatbots, creative art/writing/music AI)
     - "ethics" (AI safety, privacy, fairness, bias, responsible AI, deepfakes, security)
   - General classroom visuals: "story", "definition", "concept", "examples", "question", "activity".
   Pick "question" on Ask the Class slides and match every topic slide to its closest cartoon illustration.`,
    input: JSON.stringify({
      className: params.className,
      subjectName: params.subjectName,
      chapterName: params.chapterName || params.lesson.chapterName,
      chapterTopics: params.chapterTopics || [],
      mode: isChapterMode ? 'chapter' : 'day',
      lesson: params.lesson,
    }),
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          slides: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                slideNumber: { type: 'integer' },
                title: { type: 'string' },
                layoutType: { type: 'string' },
                bullets: { type: 'array', items: { type: 'string' } },
                visualCue: { type: 'string' },
                speakerNotes: { type: 'string' },
                takeaway: { type: 'string' },
                imageKey: {
                  type: 'string',
                  enum: [
                    'vision',
                    'speech',
                    'ml_data',
                    'robotics',
                    'genai',
                    'ethics',
                    'story',
                    'definition',
                    'concept',
                    'examples',
                    'question',
                    'activity',
                  ],
                },
              },
              required: [
                'slideNumber',
                'title',
                'layoutType',
                'bullets',
                'visualCue',
                'speakerNotes',
                'takeaway',
                'imageKey',
              ],
            },
          },
        },
        required: ['slides'],
      },
    },
  });

  return parseJsonResponse<{ slides: Array<Record<string, unknown>> }>(
    interaction.output_text
  );
}

export async function generateVideoScriptWithAI(params: {
  className: string;
  subjectName: string;
  lesson: Record<string, unknown>;
}) {
  const classGuide = getClassGuide(params.className);
  const existingQuizQuestions = Array.isArray(params.lesson.quizQuestions)
    ? (params.lesson.quizQuestions as Array<{ question?: string }>)
        .map((q) => String(q?.question || '').trim())
        .filter(Boolean)
    : [];

  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: `You are an award-winning YouTube kids' animated storytelling scriptwriter (like StoryBots & Peekaboo Kidz) creating a rich, warm, story-driven animated video episode for Indian school students (Class ${params.className}) strictly based on the lesson's exact TOPIC and SUB-TOPICS — DO NOT rush or force everything into 30 seconds!
Starring ONLY TWO mascots:
- "Chiku" (Robot Teacher & Storyteller · Male Voice): Warm, expressive narrator who tells the story vividly, builds curiosity, introduces every sub-topic as a fun story chapter, and explains clearly in complete sentences.
- "Anaya" (Student · Female Voice): Curious, bright Indian schoolgirl who lives the story, asks wonder-filled questions, reacts naturally, and answers challenges excitedly.

DO NOT include any other characters (no grandmother, no Ajji, no third character).

LEVEL GUIDE: ${classGuide}

YOUTUBE ANIMATED STORYTELLING RULES:
1. Length is DYNAMIC based on the lesson's topic and sub-topics (typically 8–11 rich storytelling scenes). Estimate durationMinutes accurately from the sum of durationSec.
2. Tell an actual STORY from start to finish — NEVER read dry textbook definitions! Use storytelling transitions like "One bright morning...", "Suddenly...", "That's when Chiku smiled and showed...", "Wait a second!", "And here is the amazing secret...".
3. Every scene MUST contain a COMPLETE, natural, grammatically finished sentence ending with ".", "?", or "!".
4. On all storytelling scenes (intro, student wonder, story hook, sub-topic story chapters, happy-ending recap), set onScreenText to the EXACT SAME complete sentence as narration so the story board matches the spoken subtitle word-for-word!
5. Follow this exact YouTube storytelling episode arc anchored strictly to the lesson's exact topic, hook, story, examples, and sub-topics:
   - Scene 1 (speaker: "Chiku", stage: "Story Opening", pose: "wave", durationSec: 7): Warm YouTube-style opening introducing the mystery or relatable story hook behind today's topic.
   - Scene 2 (speaker: "Anaya", stage: "Anaya Wonders", pose: "point", durationSec: 6): Anaya reacts with curiosity and asks a "how" or "why" question directly about the story hook.
   - Scene 3 (speaker: "Chiku", stage: "The Story Unfolds", pose: "demo", durationSec: 8): Narrate the main story backstory connecting the everyday problem to today's main topic.
   - Next 2–4 scenes (alternating Chiku narrating the story chapter + Anaya reacting when helpful): Give EACH key sub-topic from the lesson its OWN animated story chapter scene (stage: "Story Chapter: <exact sub-topic name>"), weaving in relatable real-life examples from the lesson!
   - Fill in the Blanks scene (speaker: "Chiku", stage: "Pause & Guess · Blanks", pose: "show", durationSec: 9):
     * narration: One complete story-linked Fill-in-the-Blanks sentence containing exactly "______" for the missing keyword!
     * onScreenText: MUST start with "BLANK: <exact missing word or short phrase>"
     * visualDescription: "Mid-story Fill in the Blanks challenge. Anaya reveals the answer after countdown."
   - Bonus Video Quiz scene (speaker: "Chiku", stage: "Bonus Story Quiz", pose: "show", durationSec: 10):
     * Create a BRAND-NEW, story-linked multiple-choice question STRICTLY DIFFERENT from every question in existingQuizQuestions!
     * narration: The complete MCQ question sentence only.
     * onScreenText: "Bonus Story Quiz"
     * visualDescription: MUST strictly follow: "OPTIONS: A) <opt1> | B) <opt2> | C) <opt3> | D) <opt4> | ANSWER: <A/B/C/D>"
   - Final scene (speaker: "Chiku", stage: "Happy Ending & Recap", pose: "celebrate", durationSec: 8): Celebratory YouTube outro summarizing the moral/lesson takeaway from the story and cheering Anaya on to try her assignment and Basic & Advanced quizzes!
6. Set voiceoverTone to "YouTube Animated Storytelling · Male Narrator & Teacher (Chiku) + Female Student (Anaya)".`,
    input: JSON.stringify({
      className: params.className,
      subjectName: params.subjectName,
      existingQuizQuestions,
      lesson: {
        dayNumber: params.lesson.dayNumber,
        title: params.lesson.title,
        topicName: params.lesson.topicName,
        subtopic: params.lesson.subtopic,
        learningObjective: params.lesson.learningObjective,
        hook: params.lesson.hook,
        story: params.lesson.story,
        definition: params.lesson.definition,
        simplerExplanation: params.lesson.simplerExplanation,
        examples: params.lesson.examples,
        keyTerms: params.lesson.keyTerms,
        recap: params.lesson.recap,
        practicalActivity: params.lesson.practicalActivity,
      },
    }),
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          durationMinutes: { type: 'number' },
          voiceoverTone: { type: 'string' },
          scenes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                sceneNumber: { type: 'integer' },
                stage: { type: 'string' },
                durationSec: { type: 'integer' },
                speaker: { type: 'string', enum: ['Anaya', 'Chiku'] },
                pose: { type: 'string', enum: ['wave', 'point', 'show', 'run', 'demo', 'celebrate'] },
                visualDescription: { type: 'string' },
                narration: { type: 'string' },
                onScreenText: { type: 'string' },
              },
              required: [
                'sceneNumber',
                'stage',
                'durationSec',
                'speaker',
                'pose',
                'visualDescription',
                'narration',
                'onScreenText',
              ],
            },
          },
        },
        required: ['durationMinutes', 'voiceoverTone', 'scenes'],
      },
    },
  });

  return parseJsonResponse<Record<string, unknown>>(interaction.output_text);
}

export async function generateAssignmentWithAI(params: {
  className: string;
  subjectName: string;
  lesson: Record<string, unknown>;
}) {
  const tierSchema = {
    type: 'object',
    properties: {
      difficulty: { type: 'string' },
      remember: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, prompt: { type: 'string' }, hint: { type: 'string' } },
          required: ['id', 'prompt'],
        },
      },
      understand: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, prompt: { type: 'string' }, hint: { type: 'string' } },
          required: ['id', 'prompt'],
        },
      },
      apply: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, prompt: { type: 'string' }, hint: { type: 'string' } },
          required: ['id', 'prompt'],
        },
      },
      think: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, prompt: { type: 'string' }, hint: { type: 'string' } },
          required: ['id', 'prompt'],
        },
      },
      creativeActivity: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          instructions: { type: 'string' },
          deliverable: { type: 'string' },
        },
        required: ['title', 'instructions', 'deliverable'],
      },
      answers: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            questionId: { type: 'string' },
            section: { type: 'string' },
            answer: { type: 'string' },
            explanation: { type: 'string' },
          },
          required: ['questionId', 'section', 'answer'],
        },
      },
      gradingNotes: { type: 'string' },
    },
    required: [
      'difficulty',
      'remember',
      'understand',
      'apply',
      'think',
      'creativeActivity',
      'answers',
      'gradingNotes',
    ],
  };

  const isSeniorPrimary = /(?:7|8|9|10)/.test(params.className);
  const classGuide = getClassGuide(params.className);

  const extractTierPrompts = (tier: Record<string, unknown>): string[] => {
    const list: string[] = [];
    for (const key of ['remember', 'understand', 'apply', 'think']) {
      const arr = Array.isArray(tier[key]) ? (tier[key] as Array<{ prompt?: string }>) : [];
      for (const item of arr) {
        if (item?.prompt) list.push(String(item.prompt).trim());
      }
    }
    return list;
  };

  const stopWords = new Set([
    'the', 'and', 'for', 'that', 'with', 'this', 'from', 'your', 'what', 'when',
    'where', 'which', 'how', 'why', 'who', 'are', 'was', 'were', 'can', 'will',
    'into', 'about', 'have', 'has', 'had', 'not', 'but', 'you', 'one', 'two',
    'give', 'name', 'list', 'write', 'explain', 'describe', 'example', 'examples',
    'today', 'lesson', 'class', 'topic', 'using', 'used', 'does', 'did',
  ]);
  const toWordSet = (s: string) =>
    new Set(
      s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !stopWords.has(w))
    );

  const hasOverlap = (junior: Record<string, unknown>, senior: Record<string, unknown>): string[] => {
    const jPrompts = extractTierPrompts(junior).map((p) => ({ raw: p.toLowerCase(), words: toWordSet(p) }));
    const sPrompts = extractTierPrompts(senior);
    const overlapping: string[] = [];
    for (const sp of sPrompts) {
      const raw = sp.toLowerCase();
      const sWords = toWordSet(sp);
      const isTooSimilar = jPrompts.some((j) => {
        if (j.raw === raw) return true;
        if (j.words.size === 0 || sWords.size === 0) return false;
        let shared = 0;
        for (const w of sWords) if (j.words.has(w)) shared += 1;
        const union = j.words.size + sWords.size - shared;
        return union > 0 && shared / union >= 0.5;
      });
      if (isTooSimilar) overlapping.push(sp);
    }
    return overlapping;
  };

  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: `You design TWO COMPLETELY DIFFERENT daily 2-hour class assignments strictly anchored to today's exact TOPIC, SUB-TOPICS, Hour 1 concepts, and Hour 2 practical activity.
BASE CLASS GUIDE: ${classGuide}

CRITICAL ZERO-OVERLAP RULE:
- Every single question in "junior" (Std 4–6) and "senior" (Std 7–10) MUST be COMPLETELY DIFFERENT in wording, concept angle, context, and scenario!
- NEVER copy, repeat, or lightly reword a Std 4–6 question for Std 7–10.
- Even the creativeActivity title and task MUST be completely different for both levels.
- Do NOT put any answers inside question prompts or hints — keep Questions and Answers strictly separated.

1. "junior" — Level 1 for **Std 4–6 (ages 9–12)**:
   - Friendly everyday vocabulary, concrete school/home/toy/cartoon examples, simple curiosity prompts, short helpful hints.
   - Difficulty label: "Std 4–6 · Junior (Easy & Fun)".
   - Produce: remember (EXACTLY 2: R1, R2 — basic definitions/spotting examples), understand (EXACTLY 2: U1, U2 — simple why/how in daily life), apply (EXACTLY 2: A1, A2 — kid-friendly sorting/matching/drawing tasks), think (EXACTLY 1: T1 — imaginative "what if" question), creativeActivity (fun hands-on craft/drawing/story activity), answers (R1..T1 + C1), and gradingNotes.

2. "senior" — Level 2 for **Std 7–10 (ages 12–16)**:
   - Completely DIFFERENT questions using analytical reasoning, technical cause-and-effect, trade-offs, limitations/bias/errors, data/system design, and real-world industry or community case studies tied to the same topic & sub-topics.
   - Difficulty label: "Std 7–10 · Senior (Analytical & Applied)".
   - Produce: remember (EXACTLY 2: R1, R2 — key principles/components/terminology NOT asked in junior), understand (EXACTLY 2: U1, U2 — compare approaches, mechanisms, or failure cases NOT asked in junior), apply (EXACTLY 2: A1, A2 — real-world scenario problem solving/design tasks NOT asked in junior), think (EXACTLY 1: T1 — critical evaluation, ethics, or trade-off question NOT asked in junior), creativeActivity (mini case study, blueprint, flow diagram, or prototype challenge), answers (R1..T1 + C1), and gradingNotes.`,
    input: JSON.stringify({
      className: params.className,
      subjectName: params.subjectName,
      lesson: params.lesson,
    }),
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          junior: tierSchema,
          senior: tierSchema,
        },
        required: ['junior', 'senior'],
      },
    },
  });

  const parsed = parseJsonResponse<{
    junior: Record<string, unknown>;
    senior: Record<string, unknown>;
  }>(interaction.output_text);

  let finalSenior = parsed.senior;
  const overlapping = hasOverlap(parsed.junior, finalSenior);
  if (overlapping.length > 0) {
    // Automatically regenerate Senior (Std 7–10) tier with explicit forbidden list so all 7 questions + activity are 100% distinct
    const juniorPrompts = extractTierPrompts(parsed.junior);
    const retry = await getGeminiClient().interactions.create({
      model: MODEL_NAME,
      system_instruction: `You are writing the **Std 7–10 (Senior)** assignment for a 2-hour class lesson.
STRICT RULE: Every single question (R1, R2, U1, U2, A1, A2, T1) and the creativeActivity MUST be 100% DIFFERENT from the Std 4–6 (Junior) questions listed in "forbiddenJuniorQuestions".
Do NOT repeat, paraphrase, or ask about the same scenario or wording. Use deeper analytical reasoning, technical concepts, failure cases, comparisons, real-world case studies, and system/design thinking appropriate for Classes 7–10.
Keep Questions and Answers strictly separated.`,
      input: JSON.stringify({
        className: 'Class 7-10 (Senior)',
        subjectName: params.subjectName,
        lesson: params.lesson,
        forbiddenJuniorQuestions: juniorPrompts,
        forbiddenJuniorActivityTitle: (parsed.junior.creativeActivity as { title?: string } | undefined)?.title || '',
      }),
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: tierSchema,
      },
    });
    finalSenior = parseJsonResponse<Record<string, unknown>>(retry.output_text);
  }

  const primary = isSeniorPrimary ? finalSenior : parsed.junior;
  return {
    ...primary,
    junior: parsed.junior,
    senior: finalSenior,
  };
}

export async function generateTwoLevelQuizWithAI(params: {
  className: string;
  subjectName: string;
  lesson: Record<string, unknown>;
}) {
  const classGuide = getClassGuide(params.className);
  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: `You are an expert school assessment designer creating a TWO-LEVEL multiple-choice quiz for a 2-hour class lesson.
BASE CLASS GUIDE: ${classGuide}
Produce EXACTLY 10 multiple-choice questions inside "quizQuestions":
1. FIRST 5 QUESTIONS — BASIC LEVEL (id: "B1".."B5", level: "basic"):
   - Strictly aligned to today's exact TOPIC, SUB-TOPICS, definitions, key terms, and classroom examples.
   - Accessible recall, concept clarity, and direct example recognition.
2. NEXT 5 QUESTIONS — ADVANCED LEVEL (id: "A1".."A5", level: "advanced"):
   - Pitched slightly HIGHER for Classes 8, 9 & 10 students (ages 13–16).
   - Focus on analytical thinking, real-world scenario problem solving, comparing approaches, identifying limitations/bias/errors, or predicting outcomes in new situations related to the same topic.
   - Each question must still connect cleanly to the day's topic so students can stretch beyond memorization.
Every question MUST have: id, level ("basic" or "advanced"), question, options (EXACTLY 4 crisp choices), correctIndex (0–3), and a concise explanation.`,
    input: JSON.stringify({
      className: params.className,
      subjectName: params.subjectName,
      topicName: params.lesson.topicName || params.lesson.title,
      subtopic: params.lesson.subtopic || '',
      learningObjective: params.lesson.learningObjective || '',
      definition: params.lesson.definition || '',
      detailedExplanation: String(params.lesson.detailedExplanation || '').slice(0, 4000),
      examples: params.lesson.examples || [],
      keyTerms: params.lesson.keyTerms || [],
      practicalActivity: params.lesson.practicalActivity || null,
    }),
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          quizQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                level: { type: 'string', enum: ['basic', 'advanced'] },
                question: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctIndex: { type: 'integer' },
                explanation: { type: 'string' },
              },
              required: ['id', 'level', 'question', 'options', 'correctIndex', 'explanation'],
            },
          },
        },
        required: ['quizQuestions'],
      },
    },
  });

  return parseJsonResponse<{ quizQuestions: Array<Record<string, unknown>> }>(interaction.output_text);
}

export async function runQualityCheckWithAI(params: {
  className: string;
  lesson: Record<string, unknown>;
  ppt?: Record<string, unknown> | null;
  assignment?: Record<string, unknown> | null;
}) {
  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: `You are a senior curriculum quality reviewer checking a daily lesson for ${params.className} BEFORE publishing.
Evaluate exactly these 8 criteria:
1. Curriculum Alignment
2. Age Appropriateness
3. Technical Accuracy
4. Example Relevance
5. PPT Consistency
6. Assignment Consistency
7. Difficulty Level
8. Student-Friendly Language`,
    input: JSON.stringify(params),
    generation_config: { thinking_level: 'minimal' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          overallReady: { type: 'boolean' },
          summary: { type: 'string' },
          checks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                passed: { type: 'boolean' },
                note: { type: 'string' },
              },
              required: ['label', 'passed', 'note'],
            },
          },
        },
        required: ['overallReady', 'summary', 'checks'],
      },
    },
  });

  return parseJsonResponse<Record<string, unknown>>(interaction.output_text);
}

export async function generatePracticalFromTheoryWithAI(params: {
  className: string;
  subjectName: string;
  lesson: Record<string, unknown>;
}) {
  const classGuide = getClassGuide(params.className);
  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: `You are an expert school lab instructor designing a hands-on Practical Activity directly based on the lesson's THEORY, TOPICS, and REAL-LIFE EXAMPLES.
LEVEL GUIDE: ${classGuide}
CRITICAL RULES:
1. Ground every step directly in the exact topics, definitions, and examples provided in the lesson JSON.
2. Explicitly reference at least 2 of the lesson's real-life examples inside the lab steps!
3. Keep materials safe, easy to find in a classroom or home, and instructions clear and numbered.
4. Output valid JSON matching the schema.`,
    input: JSON.stringify({
      className: params.className,
      subjectName: params.subjectName,
      topicName: params.lesson.topicName || params.lesson.title,
      subtopic: params.lesson.subtopic || '',
      definition: params.lesson.definition || '',
      detailedExplanation: params.lesson.detailedExplanation || '',
      keyFeatures: params.lesson.keyFeatures || [],
      examples: params.lesson.examples || [],
      applications: params.lesson.applications || [],
    }),
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          objective: { type: 'string' },
          durationMinutes: { type: 'integer' },
          materials: { type: 'array', items: { type: 'string' } },
          steps: { type: 'array', items: { type: 'string' } },
          expectedOutcome: { type: 'string' },
        },
        required: ['title', 'objective', 'durationMinutes', 'materials', 'steps', 'expectedOutcome'],
      },
    },
  });

  return parseJsonResponse<Record<string, unknown>>(interaction.output_text);
}

export async function generateWeeklyAssignmentWithAI(params: {
  className: string;
  subjectName: string;
  weekLabel: string;
  lessons: Array<Record<string, unknown>>;
}) {
  const classGuide = getClassGuide(params.className);
  const interaction = await getGeminiClient().interactions.create({
    model: MODEL_NAME,
    system_instruction: `You create a SINGLE Sunday Whole-Week Practice Worksheet (QUESTIONS ONLY — ABSOLUTELY NO ANSWERS!) for NATTON SkillX Junior.
LEVEL GUIDE: ${classGuide}
CRITICAL RULES:
1. Cover ALL lessons/topics/examples/practicals/quizzes provided in the week's lessons array in ONE unified document.
2. STRICTLY QUESTIONS ONLY! Do NOT include any answers, hints, solutions, answer keys, or bolded correct options anywhere in the JSON!
3. Generate balanced, fun, school-exam-style question types:
   - mcqs: EXACTLY 6 Multiple Choice Questions (id: "MCQ1".."MCQ6", question, 4 plausible options — NO indicator of which is right!).
   - fillInTheBlanks: EXACTLY 6 Fill in the Blanks sentences (id: "FIB1".."FIB6", prompt containing "________").
   - wordBank: 6 shuffled words/phrases matching the fill-in-the-blanks (do NOT keep them in question order!).
   - trueFalse: EXACTLY 5 True or False statements (id: "TF1".."TF5", statement).
   - matchFollowing: EXACTLY 5 Match the Following pairs (id: "M1".."M5", columnA, columnB — shuffle columnB so rows do NOT align directly!).
   - shortQuestions: EXACTLY 3 Short Answer Questions (id: "SQ1".."SQ3", prompt).
   - applicationQuestions: EXACTLY 2 Application / Real-Life Example Questions grounded in the week's examples & practical lab (id: "AQ1".."AQ2", prompt).
4. totalMarks should equal 30.`,
    input: JSON.stringify({
      className: params.className,
      subjectName: params.subjectName,
      weekLabel: params.weekLabel,
      lessons: params.lessons.map((l) => ({
        dayNumber: l.dayNumber,
        chapterName: l.chapterName,
        title: l.title,
        topicName: l.topicName,
        subtopic: l.subtopic,
        definition: l.definition,
        examples: l.examples,
        keyTerms: l.keyTerms,
        practicalActivity: l.practicalActivity,
        quizQuestions: Array.isArray(l.quizQuestions)
          ? l.quizQuestions.map((q) => (typeof q === 'object' && q ? (q as Record<string, unknown>).question : q))
          : [],
      })),
    }),
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          weekLabel: { type: 'string' },
          topicsCovered: { type: 'array', items: { type: 'string' } },
          totalMarks: { type: 'integer' },
          instructions: { type: 'string' },
          wordBank: { type: 'array', items: { type: 'string' } },
          mcqs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                question: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
              },
              required: ['id', 'question', 'options'],
            },
          },
          fillInTheBlanks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                prompt: { type: 'string' },
              },
              required: ['id', 'prompt'],
            },
          },
          trueFalse: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                statement: { type: 'string' },
              },
              required: ['id', 'statement'],
            },
          },
          matchFollowing: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                columnA: { type: 'string' },
                columnB: { type: 'string' },
              },
              required: ['id', 'columnA', 'columnB'],
            },
          },
          shortQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                prompt: { type: 'string' },
              },
              required: ['id', 'prompt'],
            },
          },
          applicationQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                prompt: { type: 'string' },
              },
              required: ['id', 'prompt'],
            },
          },
        },
        required: [
          'title',
          'weekLabel',
          'topicsCovered',
          'totalMarks',
          'instructions',
          'wordBank',
          'mcqs',
          'fillInTheBlanks',
          'trueFalse',
          'matchFollowing',
          'shortQuestions',
          'applicationQuestions',
        ],
      },
    },
  });

  return parseJsonResponse<Record<string, unknown>>(interaction.output_text);
}

export async function synthesizeSpeechWithAI(params: {
  text: string;
  speaker: 'Chiku' | 'Anaya';
}): Promise<{ audioBase64: string; mimeType: string }> {
  const cleanText = params.text.replace(/\s+/g, ' ').trim().slice(0, 800);
  if (!cleanText) {
    throw new Error('Empty text cannot be synthesized.');
  }

  const isTeacher = params.speaker === 'Chiku';
  const interaction = await getAudioClient().interactions.create({
    model: TTS_MODEL_NAME,
    input: [
      {
        type: 'text',
        text: cleanText,
        annotations: [
          {
            type: 'speech_metadata',
            style: isTeacher
              ? 'Warm, friendly, clear male school teacher explaining a concept gently to students'
              : 'Bright, cheerful, curious young female student answering clearly in class',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'en-IN',
          voice: isTeacher ? 'Charon' : 'Kore',
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('TTS service did not return audio data.');
  }
  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
  };
}

export interface AutoCheckItemInput {
  id: string;
  section: string;
  prompt: string;
  hint?: string;
  expectedAnswer?: string;
  studentAnswer: string;
}

export interface AutoCheckQuestionOutput {
  id: string;
  section: string;
  status: 'correct' | 'partial' | 'wrong' | 'unanswered';
  feedback: string;
  correctAnswer: string;
}

export interface AutoCheckResultOutput {
  band: 'junior' | 'senior';
  checkedAt: string;
  totalQuestions: number;
  correctCount: number;
  partialCount: number;
  wrongCount: number;
  unansweredCount: number;
  scorePercent: number;
  overallFeedback: string;
  results: AutoCheckQuestionOutput[];
}

export async function checkAssignmentAnswersWithAI(params: {
  className: string;
  subjectName: string;
  band: 'junior' | 'senior';
  lesson: Record<string, unknown>;
  items: AutoCheckItemInput[];
}): Promise<AutoCheckResultOutput> {
  const { className, subjectName, band, lesson, items } = params;
  const bandLabel = band === 'senior' ? 'Std 7–10 (Senior)' : 'Std 4–6 (Junior)';
  const safeItems = items.slice(0, 30).map((it) => ({
    id: String(it.id || '').trim().slice(0, 24),
    section: String(it.section || '').trim().slice(0, 48),
    prompt: String(it.prompt || '').trim().slice(0, 800),
    hint: it.hint ? String(it.hint).trim().slice(0, 300) : '',
    expectedAnswer: it.expectedAnswer ? String(it.expectedAnswer).trim().slice(0, 1500) : '',
    studentAnswer: String(it.studentAnswer || '').trim().slice(0, 2000),
  }));
  const lessonSummary = [
    `Title: ${String(lesson.title || '')}`,
    lesson.subtopic ? `Sub-topic: ${String(lesson.subtopic)}` : '',
    lesson.definition ? `Definition: ${String(lesson.definition).slice(0, 900)}` : '',
    lesson.simplerExplanation ? `Explanation: ${String(lesson.simplerExplanation).slice(0, 1000)}` : '',
    lesson.detailedExplanation ? `Key Notes: ${String(lesson.detailedExplanation).slice(0, 1600)}` : '',
    Array.isArray(lesson.takeaways) && lesson.takeaways.length
      ? `Key Takeaways: ${lesson.takeaways.slice(0, 8).map(String).join(' | ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `You are a friendly, accurate school teacher grading a student's submitted assignment for ${className} (${bandLabel}) in ${subjectName}.

Use the lesson notes below as the ground truth:
${lessonSummary}

Evaluate EVERY question below carefully and fairly:
- When "expectedAnswer" is provided for a question, treat it as the OFFICIAL EXACT ANSWER KEY and grade the student's answer directly against it.
- Accept correct meaning written in the student's own age-appropriate words (do not penalize minor spelling/grammar mistakes if the concept matches the answer key/lesson).
- Mark "correct" when the answer accurately answers the question.
- Mark "partial" when the answer has part of the right idea but misses an important detail or example.
- Mark "wrong" when the answer is incorrect, off-topic, or shows a misconception.
- Mark "unanswered" when studentAnswer is empty or blank.
- For EVERY question, provide "correctAnswer" with the exact, direct, unambiguous model answer (if "expectedAnswer" is non-empty, return that exact answer cleanly). Never give vague hints like "review the notes".
- Provide short, encouraging, specific "feedback" (1-2 sentences) explaining why the student's answer is right or what they missed.
- For Creative Activity (C1), judge effort and relevance to the task kindly and provide a clear exact sample answer.

Questions & Student Answers:
${JSON.stringify(safeItems, null, 2)}

Return ONLY valid JSON matching the requested schema.`;

  const interaction = await getGeminiClient().interactions.create({
    model: 'gemini-helium',
    input: prompt,
    system_instruction:
      'You are an encouraging, fair school evaluator. Always return accurate, age-appropriate feedback and clear model answers for every question.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          overallFeedback: {
            type: 'string',
            description: 'A warm 1-2 sentence overall summary for the student highlighting strengths and next focus.',
          },
          results: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                status: {
                  type: 'string',
                  enum: ['correct', 'partial', 'wrong', 'unanswered'],
                },
                feedback: { type: 'string' },
                correctAnswer: { type: 'string' },
              },
              required: ['id', 'status', 'feedback', 'correctAnswer'],
            },
          },
        },
        required: ['overallFeedback', 'results'],
      },
    },
  });

  const parsed = parseJsonResponse<{
    overallFeedback?: string;
    results?: Array<{
      id?: string;
      status?: string;
      feedback?: string;
      correctAnswer?: string;
    }>;
  }>(extractTextFromInteraction(interaction));

  const aiMap = new Map<string, { status: string; feedback: string; correctAnswer: string }>();
  for (const row of parsed.results || []) {
    const key = String(row?.id || '').trim().toLowerCase();
    if (key) {
      aiMap.set(key, {
        status: String(row?.status || '').toLowerCase(),
        feedback: String(row?.feedback || '').trim(),
        correctAnswer: String(row?.correctAnswer || '').trim(),
      });
    }
  }

  let correctCount = 0;
  let partialCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;

  const finalResults: AutoCheckQuestionOutput[] = safeItems.map((it) => {
    const match = aiMap.get(it.id.toLowerCase());
    if (!it.studentAnswer) {
      unansweredCount += 1;
      return {
        id: it.id,
        section: it.section,
        status: 'unanswered',
        feedback: match?.feedback || 'No answer was written yet. Review the exact correct answer below and try again!',
        correctAnswer:
          it.expectedAnswer ||
          match?.correctAnswer ||
          'Please review the lesson notes and write your answer.',
      };
    }

    const rawStatus = match?.status || 'partial';
    const status: AutoCheckQuestionOutput['status'] =
      rawStatus === 'correct'
        ? 'correct'
        : rawStatus === 'wrong'
          ? 'wrong'
          : 'partial';

    if (status === 'correct') correctCount += 1;
    else if (status === 'partial') partialCount += 1;
    else wrongCount += 1;

    return {
      id: it.id,
      section: it.section,
      status,
      feedback:
        match?.feedback ||
        (status === 'correct'
          ? 'Great job! Your answer is correct.'
          : 'Compare your response with the exact correct answer below.'),
      correctAnswer:
        it.expectedAnswer ||
        match?.correctAnswer ||
        'Please review the lesson notes for the model answer.',
    };
  });

  const totalQuestions = finalResults.length;
  const scorePercent =
    totalQuestions > 0
      ? Math.round(((correctCount + partialCount * 0.5) / totalQuestions) * 100)
      : 0;

  return {
    band,
    checkedAt: new Date().toISOString(),
    totalQuestions,
    correctCount,
    partialCount,
    wrongCount,
    unansweredCount,
    scorePercent,
    overallFeedback:
      String(parsed.overallFeedback || '').trim() ||
      `You got ${correctCount} out of ${totalQuestions} correct (${scorePercent}%). Review any highlighted answers below!`,
    results: finalResults,
  };
}


