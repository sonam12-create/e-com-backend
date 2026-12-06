import { Column, Entity, Index, JoinColumn, ManyToOne, type Relation } from 'typeorm';
import { BaseModel } from './base.entity.js';
import type { User } from './user.entity.js';

@Entity('refresh_tokens')
export class RefreshToken extends BaseModel {
  @Index('IDX_refresh_tokens_user_id')
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  /** SHA-256 hex of the opaque token. The raw token is never stored. */
  @Column({ type: 'char', length: 64, unique: true })
  tokenHash: string;

  /** All tokens descended from one login share a family; reuse revokes the family. */
  @Index('IDX_refresh_tokens_family_id')
  @Column({ type: 'uuid' })
  familyId: string;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  replacedByTokenId: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  userAgent: string | null;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ip: string | null;

  @ManyToOne('User', (user: User) => user.refreshTokens, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;
}
