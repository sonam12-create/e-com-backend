import type { RateLimitRule } from '../middleware/rate-limiter.js';

export interface RateLimitConfig {
  /** Every request except /health and /docs, per client IP. */
  global: RateLimitRule;
  /** Per client IP + email: slows password guessing without locking the account out. */
  login: RateLimitRule;
  register: RateLimitRule;
  /** Per client IP. */
  refresh: RateLimitRule;
  /** POST /orders, per user. */
  checkout: RateLimitRule;
}

const MINUTE = 60_000;

export const DEFAULT_RATE_LIMITS: RateLimitConfig = {
  global: { limit: 100, windowMs: MINUTE },
  login: { limit: 5, windowMs: 15 * MINUTE },
  register: { limit: 5, windowMs: 15 * MINUTE },
  refresh: { limit: 10, windowMs: MINUTE },
  checkout: { limit: 10, windowMs: MINUTE },
};
