import type { Response } from 'supertest';

export const REFRESH_COOKIE = 'refresh_token';

/** Returns the raw refresh-token value from a Set-Cookie header, if present. */
export function refreshCookieFrom(res: Response): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | string | undefined;
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookie = cookies.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
  return cookie?.split(';')[0]!.slice(REFRESH_COOKIE.length + 1);
}

/** Full Set-Cookie string for the refresh token (to inspect its attributes). */
export function rawRefreshCookie(res: Response): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | string | undefined;
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return cookies.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
}

export const asCookie = (token: string) => `${REFRESH_COOKIE}=${token}`;
