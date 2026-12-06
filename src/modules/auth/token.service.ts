import { createHmac, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ROLE_NAMES } from '../../shared/constants.js';
import type { AuthUser } from '../../shared/types.js';

export interface TokenConfig {
  accessSecret: string;
  refreshSecret: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
}

export interface IssuedRefreshToken {
  /** Raw value: goes to the client cookie only, never to the DB or logs. */
  token: string;
  /** What the DB stores. */
  hash: string;
  expiresAt: Date;
}

const ALGORITHM = 'HS256';
const accessClaims = z.object({ sub: z.uuid(), roles: z.array(z.enum(ROLE_NAMES)).min(1) });

export class TokenService {
  constructor(private readonly config: TokenConfig) {}

  get accessTtlSeconds(): number {
    return this.config.accessTtlSeconds;
  }

  signAccessToken(user: AuthUser): string {
    return jwt.sign({ roles: user.roles }, this.config.accessSecret, {
      subject: user.id,
      expiresIn: this.config.accessTtlSeconds,
      algorithm: ALGORITHM,
    });
  }

  /** Throws on a bad signature, wrong algorithm, expiry or unexpected claims. */
  verifyAccessToken(token: string): AuthUser {
    const payload = jwt.verify(token, this.config.accessSecret, { algorithms: [ALGORITHM] });
    const claims = accessClaims.parse(payload);
    return { id: claims.sub, roles: claims.roles };
  }

  /** 256-bit random opaque token. */
  issueRefreshToken(): IssuedRefreshToken {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.refreshTtlDays * 24 * 60 * 60 * 1000);
    return { token, hash: this.hashRefreshToken(token), expiresAt };
  }

  /**
   * SHA-256 keyed with the refresh secret (HMAC). A leaked database alone cannot be used to
   * check guessed tokens.
   */
  hashRefreshToken(token: string): string {
    return createHmac('sha256', this.config.refreshSecret).update(token).digest('hex');
  }
}
