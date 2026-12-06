import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { User } from '../../entities/index.js';
import { AppError } from '../../shared/app-error.js';
import { BCRYPT_ROUNDS } from '../../shared/constants.js';
import { logger } from '../../shared/logger.js';
import type { ClientMeta } from '../../shared/types.js';
import { rolesOf, toUserDto, type UserDto } from '../users/users.dto.js';
import type { UsersRepository } from '../users/users.repository.js';
import type { RefreshTokenRepository } from './auth.repository.js';
import type { LoginInput, RegisterInput } from './auth.schema.js';
import type { TokenService } from './token.service.js';

export interface AuthSession {
  user: UserDto;
  accessToken: string;
  /** Raw refresh token for the httpOnly cookie. */
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

/** One message for unknown email, wrong password and inactive account (no user enumeration). */
const INVALID_CREDENTIALS = 'Invalid email or password';
const INVALID_SESSION = 'Invalid or expired session';

export class AuthService {
  /** Compared against when the email is unknown, so both paths cost one bcrypt check. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UsersRepository,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly tokens: TokenService,
  ) {}

  async register(input: RegisterInput, meta: ClientMeta): Promise<AuthSession> {
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const user = await this.users.createWithRoles(
      { email: input.email, passwordHash, name: input.name },
      [input.role],
    );
    return this.startSession(user, randomUUID(), meta);
  }

  async login(input: LoginInput, meta: ClientMeta): Promise<AuthSession> {
    const user = await this.users.findByEmailWithPassword(input.email);
    const hash = user?.passwordHash ?? (await this.getDummyHash());
    const passwordOk = await bcrypt.compare(input.password, hash);

    if (!user || !passwordOk || !user.isActive) {
      throw AppError.unauthorized(INVALID_CREDENTIALS);
    }
    return this.startSession(user, randomUUID(), meta);
  }

  /**
   * Rotates a refresh token. Presenting a token that was already used (revoked) means it
   * was stolen or replayed, so the whole family (login session) is revoked.
   */
  async refresh(rawToken: string | undefined, meta: ClientMeta): Promise<AuthSession> {
    if (!rawToken) throw AppError.unauthorized(INVALID_SESSION);

    const stored = await this.refreshTokens.findByHash(this.tokens.hashRefreshToken(rawToken));
    if (!stored) throw AppError.unauthorized(INVALID_SESSION);

    if (stored.revokedAt) {
      await this.revokeFamilyForReuse(stored.familyId, stored.userId);
      throw AppError.unauthorized(INVALID_SESSION);
    }
    if (stored.expiresAt.getTime() <= Date.now()) {
      throw AppError.unauthorized(INVALID_SESSION);
    }
    if (!stored.user.isActive) {
      await this.refreshTokens.revokeFamily(stored.familyId);
      throw AppError.unauthorized(INVALID_SESSION);
    }

    const next = this.tokens.issueRefreshToken();
    const rotated = await this.refreshTokens.rotate(stored.id, {
      userId: stored.userId,
      tokenHash: next.hash,
      familyId: stored.familyId,
      expiresAt: next.expiresAt,
      ...meta,
    });
    if (!rotated) {
      // Lost a race against another request using the same token: treat as reuse.
      await this.revokeFamilyForReuse(stored.familyId, stored.userId);
      throw AppError.unauthorized(INVALID_SESSION);
    }

    return {
      user: toUserDto(stored.user),
      accessToken: this.tokens.signAccessToken({ id: stored.user.id, roles: rolesOf(stored.user) }),
      refreshToken: next.token,
      refreshTokenExpiresAt: next.expiresAt,
    };
  }

  /** Idempotent: an unknown or already revoked token is simply ignored. */
  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const stored = await this.refreshTokens.findByHash(this.tokens.hashRefreshToken(rawToken));
    if (stored) await this.refreshTokens.revoke(stored.id);
  }

  async me(userId: string): Promise<UserDto> {
    const user = await this.users.findById(userId);
    if (!user || !user.isActive) throw AppError.unauthorized();
    return toUserDto(user);
  }

  private async startSession(user: User, familyId: string, meta: ClientMeta): Promise<AuthSession> {
    const refresh = this.tokens.issueRefreshToken();
    await this.refreshTokens.create({
      userId: user.id,
      tokenHash: refresh.hash,
      familyId,
      expiresAt: refresh.expiresAt,
      ...meta,
    });
    return {
      user: toUserDto(user),
      accessToken: this.tokens.signAccessToken({ id: user.id, roles: rolesOf(user) }),
      refreshToken: refresh.token,
      refreshTokenExpiresAt: refresh.expiresAt,
    };
  }

  private async revokeFamilyForReuse(familyId: string, userId: string): Promise<void> {
    const revoked = await this.refreshTokens.revokeFamily(familyId);
    logger.warn({ userId, familyId, revoked }, 'Refresh token reuse detected; family revoked');
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= bcrypt.hash('dummy-password-for-timing', BCRYPT_ROUNDS);
    return this.dummyHash;
  }
}
