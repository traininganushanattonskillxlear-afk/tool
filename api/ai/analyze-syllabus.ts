import { z } from 'zod';
import { extractSyllabusFromUpload } from '../../server/extractors.ts';
import { analyzeSyllabusWithAI } from '../../server/gemini.ts';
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

  const out: Array<{ scheduledDate: string; sessionDay: string; sessionTime: string; durationHours: number }> = [];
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

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  const bodyCheck = readPostBody(req, res);
  if (!bodyCheck.ok) return;

  const parsed = analyzeSchema.safeParse(bodyCheck.body);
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
}
