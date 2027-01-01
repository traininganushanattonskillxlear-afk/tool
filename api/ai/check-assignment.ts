import { z } from 'zod';
import { checkAssignmentAnswersWithAI } from '../../server/gemini.ts';
import { readPostBody, sendVercelError, type VercelReqLike, type VercelResLike } from './_utils.ts';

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

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  const bodyCheck = readPostBody(req, res);
  if (!bodyCheck.ok) return;

  const parsed = checkAssignmentSchema.safeParse(bodyCheck.body);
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
}
