interface VercelResLike {
  status: (code: number) => VercelResLike;
  json: (body: unknown) => void;
}

export default function handler(_req: unknown, res: VercelResLike) {
  res.status(200).json({ status: 'ok' });
}
