import { z } from 'zod';
import { extractGeminiErrorDetails, generatePptWithAI } from '../../server/gemini.ts';

interface VercelReqLike {
  method?: string;
  body?: unknown;
}

interface VercelResLike {
  status: (code: number) => VercelResLike;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

const pptSchema = z.object({
  className: z.string().min(1).max(60),
  subjectName: z.string().min(1).max(100),
  lesson: z.record(z.string(), z.unknown()),
  chapterName: z.string().max(180).optional(),
  chapterTopics: z.array(z.string().max(240)).max(40).optional(),
  mode: z.enum(['day', 'chapter']).optional(),
});

export default async function handler(req: VercelReqLike, res: VercelResLike) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  let rawBody = req.body;
  if (typeof rawBody === 'string') {
    try {
      rawBody = JSON.parse(rawBody);
    } catch {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
  }

  const parsed = pptSchema.safeParse(rawBody);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid PPT generation request.' });
    return;
  }

  try {
    const ppt = await generatePptWithAI(parsed.data);
    res.status(200).json(ppt);
  } catch (err) {
    const info = extractGeminiErrorDetails(err, 'Failed to generate PPT content.');
    if (!info.isMissingKey && !info.isInvalidKey && !info.isQuota) {
      console.error('[Vercel API Error] generate-ppt:', err);
    }
    res.status(info.status).json({ error: info.message });
  }
}
