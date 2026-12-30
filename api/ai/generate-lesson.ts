import { z } from 'zod';
import { generateFullLessonWithAI } from '../../server/gemini.ts';
import { readPostBody, sendVercelError, type VercelReqLike, type VercelResLike } from './_utils.ts';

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

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  const bodyCheck = readPostBody(req, res);
  if (!bodyCheck.ok) return;

  const parsed = generateLessonSchema.safeParse(bodyCheck.body);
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
}
