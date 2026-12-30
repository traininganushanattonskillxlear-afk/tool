import { z } from 'zod';
import { extractGeminiErrorDetails, synthesizeSpeechWithAI } from '../../server/gemini.ts';

interface VercelReqLike {
  method?: string;
  body?: unknown;
}

interface VercelResLike {
  status: (code: number) => VercelResLike;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

const ttsSchema = z.object({
  text: z.string().min(1).max(800),
  speaker: z.enum(['Chiku', 'Anaya']),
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

  const parsed = ttsSchema.safeParse(rawBody);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid TTS request payload.' });
    return;
  }

  try {
    const result = await synthesizeSpeechWithAI(parsed.data);
    res.status(200).json(result);
  } catch (err) {
    const info = extractGeminiErrorDetails(err, 'Failed to synthesize voiceover audio.');
    if (!info.isMissingKey && !info.isInvalidKey && !info.isQuota) {
      console.error('[Vercel API Error] tts:', err);
    }
    res.status(info.status).json({ error: info.message });
  }
}
