import { z } from 'zod';
import { generatePptWithAI } from '../../server/gemini.ts';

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
    const message = err instanceof Error ? err.message : 'Failed to generate PPT content.';
    if (
      message.includes('GEMINI_API_KEY_MISSING') ||
      message.includes('Could not load the default credentials') ||
      message.includes('API_KEY_INVALID') ||
      message.includes('PERMISSION_DENIED')
    ) {
      res.status(401).json({
        error:
          'Gemini API key is missing or invalid on Vercel. Add GEMINI_API_KEY in Vercel Project Settings > Environment Variables and redeploy.',
      });
      return;
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'AI quota limit reached. Please retry in a few moments.',
      });
      return;
    }
    console.error('[Vercel API Error] generate-ppt:', err);
    res.status(500).json({ error: message || 'Failed to generate PPT content.' });
  }
}
