import type { RequestHandler } from 'express';
import { AppError } from '../shared/app-error.js';
import type { RoleName } from '../shared/constants.js';

/**
 * Allows the request when the authenticated user holds ANY of the given roles.
 * Must run after `authenticate`. Ownership checks live in services, not here.
 */
export const authorize =
  (...allowed: RoleName[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) {
      next(AppError.unauthorized());
      return;
    }
    const permitted = req.user.roles.some((role) => allowed.includes(role));
    next(permitted ? undefined : AppError.forbidden('You do not have permission to do this'));
  };
