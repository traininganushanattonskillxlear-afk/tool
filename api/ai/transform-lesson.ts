import { z } from 'zod';
import { transformLessonWithAI } from '../../server/gemini.ts';
import { readPostBody, sendVercelError, type VercelReqLike, type VercelResLike } from './_utils.ts';

const transformSchema = z.object({
  action: z.enum(['simplify', 'detail', 'change_examples', 'more_examples', 'regenerate_section']),
  className: z.string().min(1).max(60),
  lesson: z.record(z.string(), z.unknown()),
  selectedSection: z.string().max(60).optional(),
  instruction: z.string().max(500).optional(),
});

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  const bodyCheck = readPostBody(req, res);
  if (!bodyCheck.ok) return;

  const parsed = transformSchema.safeParse(bodyCheck.body);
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
}
