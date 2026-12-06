import type { CookieOptions, Request, Response } from 'express';
import type { ClientMeta } from '../../shared/types.js';
import type { AuthService, AuthSession } from './auth.service.js';
import type { LoginInput, RegisterInput } from './auth.schema.js';

export interface RefreshCookieConfig {
  name: string;
  /** Cookie is only sent to these routes. */
  path: string;
  secure: boolean;
}

export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly cookie: RefreshCookieConfig,
    private readonly accessTtlSeconds: number,
  ) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const session = await this.authService.register(req.body as RegisterInput, clientMeta(req));
    this.sendSession(res.status(201), session);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const session = await this.authService.login(req.body as LoginInput, clientMeta(req));
    this.sendSession(res, session);
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    try {
      const session = await this.authService.refresh(this.readCookie(req), clientMeta(req));
      this.sendSession(res, session);
    } catch (err) {
      res.clearCookie(this.cookie.name, this.cookieOptions());
      throw err;
    }
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    await this.authService.logout(this.readCookie(req));
    res.clearCookie(this.cookie.name, this.cookieOptions());
    res.status(204).end();
  };

  me = async (req: Request, res: Response): Promise<void> => {
    res.json({ user: await this.authService.me(req.user!.id) });
  };

  private sendSession(res: Response, session: AuthSession): void {
    res.cookie(this.cookie.name, session.refreshToken, {
      ...this.cookieOptions(),
      expires: session.refreshTokenExpiresAt,
    });
    res.json({
      user: session.user,
      accessToken: session.accessToken,
      tokenType: 'Bearer',
      expiresIn: this.accessTtlSeconds,
    });
  }

  private readCookie(req: Request): string | undefined {
    const value: unknown = req.cookies?.[this.cookie.name];
    return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : undefined;
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.cookie.secure,
      sameSite: 'strict',
      path: this.cookie.path,
    };
  }
}

function clientMeta(req: Request): ClientMeta {
  return {
    userAgent: req.get('user-agent')?.slice(0, 255) ?? null,
    ip: req.ip?.slice(0, 45) ?? null,
  };
}
