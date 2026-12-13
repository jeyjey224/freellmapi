import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const asyncH =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown): RequestHandler =>
  (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res, next))
      .catch(next);
  };

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new HttpError(400, 'invalid_request', 'The request was not valid.', { issues: r.error.issues.slice(0, 8).map((i) => ({ path: i.path.join('.'), message: i.message })) });
  }
  return r.data;
}

export function errorMiddleware(log: (msg: string, err: unknown) => void) {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    if (res.headersSent) return;
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.extra } });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({ error: { code: 'invalid_request', message: 'The request was not valid.' } });
      return;
    }
    const e = err as { type?: string; status?: number; code?: string };
    if (e?.type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'too_large', message: 'The request body is too large.' } });
      return;
    }
    if (e?.type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'bad_json', message: 'The request body is not valid JSON.' } });
      return;
    }
    if (e?.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: { code: 'too_large', message: 'The file is larger than the 12 MB limit.' } });
      return;
    }
    if (typeof e?.code === 'string' && e.code.startsWith('LIMIT_')) {
      res.status(400).json({ error: { code: 'bad_upload', message: 'The upload was not accepted.' } });
      return;
    }
    log('unhandled', err);
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong on our side.' } });
  };
}

export const j = <T>(s: string | null | undefined, fallback: T): T => {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};
