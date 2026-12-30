import { z } from 'zod';
import { runQualityCheckWithAI } from '../../server/gemini.ts';
import { readPostBody, sendVercelError, type VercelReqLike, type VercelResLike } from './_utils.ts';

const qualitySchema = z.object({
  className: z.string().min(1).max(60),
  lesson: z.record(z.string(), z.unknown()),
  ppt: z.record(z.string(), z.unknown()).nullable().optional(),
  assignment: z.record(z.string(), z.unknown()).nullable().optional(),
});

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  const bodyCheck = readPostBody(req, res);
  if (!bodyCheck.ok) return;

  const parsed = qualitySchema.safeParse(bodyCheck.body);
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
}
