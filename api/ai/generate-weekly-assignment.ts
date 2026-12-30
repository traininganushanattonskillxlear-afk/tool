import { z } from 'zod';
import { generateWeeklyAssignmentWithAI } from '../../server/gemini.ts';
import { readPostBody, sendVercelError, type VercelReqLike, type VercelResLike } from './_utils.ts';

const weeklyAssignmentSchema = z.object({
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  weekLabel: z.string().min(1).max(80).default('Sunday Whole-Week Assignment'),
  lessons: z.array(z.record(z.string(), z.unknown())).min(1).max(14),
});

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  const bodyCheck = readPostBody(req, res);
  if (!bodyCheck.ok) return;

  const parsed = weeklyAssignmentSchema.safeParse(bodyCheck.body);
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
}
