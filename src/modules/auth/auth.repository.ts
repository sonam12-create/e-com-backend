import { IsNull, type DataSource, type Repository } from 'typeorm';
import { RefreshToken } from '../../entities/index.js';
import type { ClientMeta } from '../../shared/types.js';

export interface NewRefreshToken extends ClientMeta {
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
}

/** All refresh-token persistence. */
export class RefreshTokenRepository {
  private readonly tokens: Repository<RefreshToken>;

  constructor(private readonly dataSource: DataSource) {
    this.tokens = dataSource.getRepository(RefreshToken);
  }

  create(data: NewRefreshToken): Promise<RefreshToken> {
    return this.tokens.save(this.tokens.create(data));
  }

  /** Loads the token with its user and the user's roles. */
  findByHash(tokenHash: string): Promise<RefreshToken | null> {
    return this.tokens.findOne({
      where: { tokenHash },
      relations: { user: { userRoles: { role: true } } },
    });
  }

  /**
   * Replaces `currentId` with a new token in one transaction. The old token is revoked with
   * a conditional UPDATE (`revoked_at IS NULL`), so if two requests race with the same token
   * only one wins; the loser gets `null` and is treated as token reuse.
   */
  async rotate(currentId: string, next: NewRefreshToken): Promise<RefreshToken | null> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RefreshToken);
      const created = await repo.save(repo.create(next));
      const result = await repo.update(
        { id: currentId, revokedAt: IsNull() },
        { revokedAt: new Date(), replacedByTokenId: created.id },
      );
      if (!result.affected) {
        await repo.delete(created.id);
        return null;
      }
      return created;
    });
  }

  async revoke(id: string): Promise<void> {
    await this.tokens.update({ id, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  /** Ends every session of a user (e.g. when an admin deactivates the account). */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.tokens.update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  /** Revokes every still-active token of a login session (used on reuse detection). */
  async revokeFamily(familyId: string): Promise<number> {
    const result = await this.tokens.update(
      { familyId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    return result.affected ?? 0;
  }
}
