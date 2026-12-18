import { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodError } from 'zod';

export function param(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] || '';
  return v || '';
}

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: err.message,
      code: err.code,
      details: err.details
    });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
    });
    return;
  }
  const pgErr = err as { code?: string; message?: string; detail?: string };
  if (pgErr && pgErr.code === '23505') {
    res.status(409).json({
      error: 'Duplicate record conflict',
      code: 'UNIQUE_VIOLATION',
      details: pgErr.detail || pgErr.message
    });
    return;
  }
  if (pgErr && pgErr.code === '23503') {
    res.status(400).json({
      error: 'Referenced record does not exist or cannot be removed',
      code: 'FOREIGN_KEY_VIOLATION',
      details: pgErr.detail || pgErr.message
    });
    return;
  }
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    code: 'INTERNAL_ERROR'
  });
}
