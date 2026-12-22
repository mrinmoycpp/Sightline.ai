import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from './logger';

export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'error', public details?: unknown) {
    super(message);
  }
}

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown;

export function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: 'Validation failed', code: 'validation_error', details: err.flatten() });
    return;
  }
  const status = (err as { status?: number })?.status;
  if (status && status < 500) {
    res.status(status).json({ error: (err as Error).message, code: 'bad_request' });
    return;
  }
  logger.error('unhandled_error', { message: (err as Error)?.message, stack: (err as Error)?.stack?.split('\n').slice(0, 5) });
  res.status(500).json({ error: 'Internal server error', code: 'internal_error' });
}
