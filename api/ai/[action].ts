import { z } from 'zod';
import { extractSyllabusFromUpload } from '../../server/extractors.ts';
import {
  analyzeSyllabusWithAI,
  checkAssignmentAnswersWithAI,
  generateAssignmentWithAI,
  generateFullLessonWithAI,
  generatePptWithAI,
  generatePracticalFromTheoryWithAI,
  generateTwoLevelQuizWithAI,
  generateVideoScriptWithAI,
  generateWeeklyAssignmentWithAI,
  runQualityCheckWithAI,
  synthesizeSpeechWithAI,
  transformLessonWithAI,
} from '../../server/gemini.ts';
import { readPostBody, sendVercelError, type VercelReqLike, type VercelResLike } from './_utils.ts';

const WEEKDAY_INDEX: Record<string, number> = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

function formatTime12h(hhmm: string): string {
  const match = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return hhmm;
  let h = Number(match[1]);
  const m = match[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return m === '00' ? `${h} ${suffix}` : `${h}:${m} ${suffix}`;
}

function calcSessionHours(startTime: string, endTime: string): number {
  const s = startTime.match(/^(\d{1,2}):(\d{2})$/);
  const e = endTime.match(/^(\d{1,2}):(\d{2})$/);
  if (!s || !e) return 2;
  const mins = Number(e[1]) * 60 + Number(e[2]) - (Number(s[1]) * 60 + Number(s[2]));
  return mins > 0 ? Math.round((mins / 60) * 10) / 10 : 2;
}

function computeScheduleDates(
  count: number,
  classDays: string[],
  startDateStr: string | undefined,
  startTime: string,
  endTime: string
) {
  const validIndices = classDays
    .map((d) => WEEKDAY_INDEX[d])
    .filter((i): i is number => typeof i === 'number');
  const daySet = new Set(validIndices.length ? validIndices : [6, 0]);
  const timeLabel = `${formatTime12h(startTime)}–${formatTime12h(endTime)}`;
  const durationHours = calcSessionHours(startTime, endTime);

  const cursor = startDateStr ? new Date(`${startDateStr}T12:00:00Z`) : new Date();
  if (Number.isNaN(cursor.getTime())) {
    cursor.setTime(Date.now());
  }

  const out: Array<{
    scheduledDate: string;
    sessionDay: string;
    sessionTime: string;
    durationHours: number;
  }> = [];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const fullDayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  let safety = 0;
  while (out.length < count && safety < 1500) {
    const dow = cursor.getUTCDay();
    if (daySet.has(dow)) {
      const dd = String(cursor.getUTCDate()).padStart(2, '0');
      const mon = monthNames[cursor.getUTCMonth()];
      const yyyy = cursor.getUTCFullYear();
      out.push({
        scheduledDate: `${dayNames[dow]}, ${dd} ${mon} ${yyyy} · ${timeLabel}`,
        sessionDay: fullDayNames[dow],
        sessionTime: timeLabel,
        durationHours,
      });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety += 1;
  }
  return out;
}

const analyzeSchema = z.object({
  fileName: z.string().min(1).max(200),
  base64Data: z.string().min(1),
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  academicYear: z.string().min(1).max(32),
  teachingHoursPerWeek: z.number().int().min(1).max(40).default(4),
  targetDays: z.number().int().min(1).max(250).optional(),
  classDays: z.array(z.string()).min(1).max(7).default(['Saturday', 'Sunday']),
  startTime: z.string().max(16).default('16:00'),
  endTime: z.string().max(16).default('18:00'),
  startDate: z.string().max(20).optional(),
});

const assetSchema = z.object({
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  lesson: z.record(z.string(), z.unknown()),
});

const checkAssignmentSchema = z.object({
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  band: z.enum(['junior', 'senior']),
  lesson: z.record(z.string(), z.unknown()),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(24),
        section: z.string().min(1).max(48),
        prompt: z.string().min(1).max(800),
        hint: z.string().max(300).optional(),
        expectedAnswer: z.string().max(1500).optional(),
        studentAnswer: z.string().max(2500),
      })
    )
    .min(1)
    .max(30),
});

const generateLessonSchema = z.object({
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  syllabusContext: z.string().max(10000).default(''),
  chapterName: z.string().min(1).max(180),
  dayNumber: z.number().int().min(1).max(365),
  topicName: z.string().min(1).max(200),
  subtopic: z.string().max(240).default(''),
  learningObjective: z.string().max(600).optional(),
});

const pptSchema = z.object({
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  lesson: z.record(z.string(), z.unknown()),
  chapterName: z.string().max(180).optional(),
  chapterTopics: z.array(z.string().max(240)).max(40).optional(),
  mode: z.enum(['day', 'chapter']).optional(),
});

const weeklyAssignmentSchema = z.object({
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  weekLabel: z.string().min(1).max(80).default('Sunday Whole-Week Assignment'),
  lessons: z.array(z.record(z.string(), z.unknown())).min(1).max(14),
});

const qualitySchema = z.object({
  className: z.string().min(1).max(60),
  lesson: z.record(z.string(), z.unknown()),
  ppt: z.record(z.string(), z.unknown()).nullable().optional(),
  assignment: z.record(z.string(), z.unknown()).nullable().optional(),
});

const transformSchema = z.object({
  action: z.enum(['simplify', 'detail', 'change_examples', 'more_examples', 'regenerate_section']),
  className: z.string().min(1).max(60),
  lesson: z.record(z.string(), z.unknown()),
  selectedSection: z.string().max(60).optional(),
  instruction: z.string().max(500).optional(),
});

const ttsSchema = z.object({
  text: z.string().min(1).max(800),
  speaker: z.enum(['Chiku', 'Anaya']),
});

function extractAction(req: VercelReqLike): string {
  const q = req.query?.action;
  if (typeof q === 'string' && q.trim()) return q.trim().toLowerCase();
  if (Array.isArray(q) && typeof q[0] === 'string' && q[0].trim()) {
    return q[0].trim().toLowerCase();
  }
  const url = String(req.url || '').split('?')[0];
  const match = url.match(/\/api\/ai\/([^/]+)\/?$/i);
  return match ? decodeURIComponent(match[1]).trim().toLowerCase() : '';
}

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  const bodyCheck = readPostBody(req, res);
  if (!bodyCheck.ok) return;

  const action = extractAction(req);
  const body = bodyCheck.body;

  switch (action) {
    case 'analyze-syllabus': {
      const parsed = analyzeSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid syllabus upload payload.', details: parsed.error.flatten() });
        return;
      }
      try {
        const extracted = await extractSyllabusFromUpload(parsed.data.fileName, parsed.data.base64Data);
        const sessionHours = calcSessionHours(parsed.data.startTime, parsed.data.endTime);
        const computedWeeklyHours = Math.max(1, Math.round(parsed.data.classDays.length * sessionHours));

        const analysis = await analyzeSyllabusWithAI({
          fileName: parsed.data.fileName,
          fileType: extracted.fileType,
          textContent: extracted.textContent,
          base64Pdf: extracted.base64Pdf,
          className: parsed.data.className,
          subjectName: parsed.data.subjectName,
          academicYear: parsed.data.academicYear,
          teachingHoursPerWeek: computedWeeklyHours,
          targetDays: parsed.data.targetDays,
          classDays: parsed.data.classDays,
          startTime: formatTime12h(parsed.data.startTime),
          endTime: formatTime12h(parsed.data.endTime),
          sessionHours,
        });

        const plan = Array.isArray((analysis as { dayWisePlan?: unknown[] }).dayWisePlan)
          ? (analysis as { dayWisePlan: Array<Record<string, unknown>> }).dayWisePlan
          : [];
        const scheduleSlots = computeScheduleDates(
          plan.length,
          parsed.data.classDays,
          parsed.data.startDate,
          parsed.data.startTime,
          parsed.data.endTime
        );
        const enrichedPlan = plan.map((item, idx) => ({
          ...item,
          ...(scheduleSlots[idx] || {}),
        }));

        res.status(200).json({
          fileType: extracted.fileType,
          extractedContent: extracted.textContent.slice(0, 55000),
          analysis: {
            ...analysis,
            dayWisePlan: enrichedPlan,
          },
        });
      } catch (err) {
        sendVercelError(res, err, 'Failed to analyze the uploaded syllabus.', 'analyze-syllabus');
      }
      return;
    }

    case 'check-assignment': {
      const parsed = checkAssignmentSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid assignment check request.' });
        return;
      }
      try {
        const evaluation = await checkAssignmentAnswersWithAI(parsed.data);
        res.status(200).json({ evaluation });
      } catch (err) {
        sendVercelError(res, err, 'Failed to auto-check assignment answers.', 'check-assignment');
      }
      return;
    }

    case 'generate-assignment': {
      const parsed = assetSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid assignment generation request.' });
        return;
      }
      try {
        const result = await generateAssignmentWithAI(parsed.data);
        res.status(200).json({ result });
      } catch (err) {
        sendVercelError(res, err, 'Failed to generate daily assignment.', 'generate-assignment');
      }
      return;
    }

    case 'generate-lesson': {
      const parsed = generateLessonSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid lesson generation request.' });
        return;
      }
      try {
        const lesson = await generateFullLessonWithAI(parsed.data);
        res.status(200).json({ lesson });
      } catch (err) {
        sendVercelError(res, err, 'Failed to generate daily lesson.', 'generate-lesson');
      }
      return;
    }

    case 'generate-ppt': {
      const parsed = pptSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid PPT generation request.' });
        return;
      }
      try {
        const ppt = await generatePptWithAI(parsed.data);
        res.status(200).json(ppt);
      } catch (err) {
        sendVercelError(res, err, 'Failed to generate PPT content.', 'generate-ppt');
      }
      return;
    }

    case 'generate-practical': {
      const parsed = assetSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid practical generation request.' });
        return;
      }
      try {
        const practicalActivity = await generatePracticalFromTheoryWithAI(parsed.data);
        res.status(200).json({ practicalActivity });
      } catch (err) {
        sendVercelError(res, err, 'Failed to generate practical lab from theory.', 'generate-practical');
      }
      return;
    }

    case 'generate-quiz': {
      const parsed = assetSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid quiz generation request.' });
        return;
      }
      try {
        const data = await generateTwoLevelQuizWithAI(parsed.data);
        res.status(200).json(data);
      } catch (err) {
        sendVercelError(res, err, 'Failed to generate 2-level quiz.', 'generate-quiz');
      }
      return;
    }

    case 'generate-video': {
      const parsed = assetSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid video script generation request.' });
        return;
      }
      try {
        const video = await generateVideoScriptWithAI(parsed.data);
        res.status(200).json({ video });
      } catch (err) {
        sendVercelError(res, err, 'Failed to generate video script.', 'generate-video');
      }
      return;
    }

    case 'generate-weekly-assignment': {
      const parsed = weeklyAssignmentSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid weekly assignment request.' });
        return;
      }
      try {
        const worksheet = await generateWeeklyAssignmentWithAI(parsed.data);
        res.status(200).json({ worksheet });
      } catch (err) {
        sendVercelError(res, err, 'Failed to generate Sunday weekly assignment.', 'generate-weekly-assignment');
      }
      return;
    }

    case 'quality-check': {
      const parsed = qualitySchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid quality check request.' });
        return;
      }
      try {
        const report = await runQualityCheckWithAI(parsed.data);
        res.status(200).json({ report });
      } catch (err) {
        sendVercelError(res, err, 'Failed to run quality check.', 'quality-check');
      }
      return;
    }

    case 'transform-lesson': {
      const parsed = transformSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid lesson transform request.' });
        return;
      }
      try {
        const updates = await transformLessonWithAI(parsed.data);
        res.status(200).json({ updates });
      } catch (err) {
        sendVercelError(res, err, 'Failed to refine lesson content.', 'transform-lesson');
      }
      return;
    }

    case 'tts': {
      const parsed = ttsSchema.safeParse(body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid TTS request payload.' });
        return;
      }
      try {
        const result = await synthesizeSpeechWithAI(parsed.data);
        res.status(200).json(result);
      } catch (err) {
        sendVercelError(res, err, 'Failed to synthesize voiceover audio.', 'tts');
      }
      return;
    }

    default:
      res.status(404).json({ error: `Unknown AI endpoint: ${action || '(missing)'}` });
  }
}
