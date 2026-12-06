import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError } from '../shared/app-error.js';
import { logger } from '../shared/logger.js';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound('Route not found'));
};

/**
 * Central error handler. Known AppErrors are returned as-is; everything else becomes a
 * generic 500 so stack traces, SQL errors and internal messages never reach clients.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, ...(err.details && { details: err.details }) },
    });
    return;
  }

  // Malformed JSON or oversized body from express.json()
  const status = typeof err?.status === 'number' ? err.status : undefined;
  if (status === 400 || status === 413) {
    res.status(status).json({
      error: {
        code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST',
        message: status === 413 ? 'Payload too large' : 'Malformed request body',
      },
    });
    return;
  }

  logger.error({ err, method: req.method, url: req.originalUrl }, 'Unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
};
