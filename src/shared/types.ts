import type { RoleName } from './constants.js';

/** The caller identity taken from a verified access token. */
export interface AuthUser {
  id: string;
  roles: RoleName[];
}

/** Client details stored with a refresh token (for auditing sessions). */
export interface ClientMeta {
  userAgent: string | null;
  ip: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by the `authenticate` middleware. */
      user?: AuthUser;
    }
  }
}
