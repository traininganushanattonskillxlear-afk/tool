import { extractGeminiErrorDetails } from '../../server/gemini.ts';

export interface VercelReqLike {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  on?: (event: string, listener: () => void) => void;
}

export interface VercelResLike {
  status: (code: number) => VercelResLike;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
  write?: (chunk: string) => void;
  end?: () => void;
  flushHeaders?: () => void;
  writableEnded?: boolean;
}

export function readPostBody(req: VercelReqLike, res: VercelResLike): { ok: true; body: unknown } | { ok: false } {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return { ok: false };
  }
  let rawBody = req.body;
  if (typeof rawBody === 'string') {
    try {
      rawBody = JSON.parse(rawBody);
    } catch {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return { ok: false };
    }
  }
  return { ok: true, body: rawBody };
}

export function sendVercelError(
  res: VercelResLike,
  err: unknown,
  fallbackMessage: string,
  routeLabel: string
) {
  const info = extractGeminiErrorDetails(err, fallbackMessage);
  if (!info.isMissingKey && !info.isInvalidKey && !info.isQuota) {
    console.error(`[Vercel API Error] ${routeLabel}:`, err);
  }
  res.status(info.status).json({ error: info.message });
}
