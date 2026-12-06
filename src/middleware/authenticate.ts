import type { RequestHandler } from 'express';
import { AppError } from '../shared/app-error.js';
import type { TokenService } from '../modules/auth/token.service.js';

/**
 * For public routes that show more to some callers (e.g. a seller's own inactive product):
 * no Authorization header → anonymous; a header that is present must be valid (else 401).
 */
export const optionalAuthenticate =
  (tokenService: TokenService): RequestHandler =>
  (req, res, next) => {
    if (!req.headers.authorization) {
      next();
      return;
    }
    authenticate(tokenService)(req, res, next);
  };

/** Verifies the `Authorization: Bearer <jwt>` access token and sets `req.user`. */
export const authenticate =
  (tokenService: TokenService): RequestHandler =>
  (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      next(AppError.unauthorized('Missing access token'));
      return;
    }

    try {
      req.user = tokenService.verifyAccessToken(header.slice('Bearer '.length).trim());
      next();
    } catch {
      // Expired, tampered, wrong algorithm or malformed: same answer for all of them.
      next(AppError.unauthorized('Invalid or expired access token'));
    }
  };
