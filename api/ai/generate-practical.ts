import { z } from 'zod';
import { generatePracticalFromTheoryWithAI } from '../../server/gemini.ts';
import { readPostBody, sendVercelError, type VercelReqLike, type VercelResLike } from './_utils.ts';

const assetSchema = z.object({
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  lesson: z.record(z.string(), z.unknown()),
});

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  const bodyCheck = readPostBody(req, res);
  if (!bodyCheck.ok) return;

  const parsed = assetSchema.safeParse(bodyCheck.body);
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
}
