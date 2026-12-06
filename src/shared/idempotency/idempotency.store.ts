import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

export type IdempotencyRecord<T> =
  { state: 'pending'; fingerprint: string } | { state: 'done'; fingerprint: string; response: T };

/**
 * Remembers the outcome of a request for a client-chosen key so a retry is answered with
 * the original response instead of being executed twice.
 */
export interface IdempotencyStore {
  /**
   * Atomically claims `key`. Returns `null` when this caller now owns it, or the existing
   * record when the key was used before. Throws when the store is unavailable.
   */
  begin<T>(key: string, fingerprint: string): Promise<IdempotencyRecord<T> | null>;
  /** Stores the successful response for replays. */
  complete(key: string, fingerprint: string, response: unknown): Promise<void>;
  /** Frees the key after a failed attempt so the client may retry with it. */
  release(key: string): Promise<void>;
}

export class RedisIdempotencyStore implements IdempotencyStore {
  constructor(
    private readonly redis: Redis,
    private readonly logger: Logger,
    private readonly options: { prefix: string; ttlSeconds: number },
  ) {}

  async begin<T>(key: string, fingerprint: string): Promise<IdempotencyRecord<T> | null> {
    const k = this.k(key);
    // The pending marker lives as long as a finished record: if the process dies after the
    // order commits but before `complete`, retries see "in progress", never a second order.
    const pending: IdempotencyRecord<T> = { state: 'pending', fingerprint };
    const claimed = await this.redis.set(
      k,
      JSON.stringify(pending),
      'EX',
      this.options.ttlSeconds,
      'NX',
    );
    if (claimed === 'OK') return null;
    const raw = await this.redis.get(k);
    // Released between our SET and GET: treat as in progress, the client can retry.
    return raw ? (JSON.parse(raw) as IdempotencyRecord<T>) : pending;
  }

  async complete(key: string, fingerprint: string, response: unknown): Promise<void> {
    const record: IdempotencyRecord<unknown> = { state: 'done', fingerprint, response };
    try {
      await this.redis.set(this.k(key), JSON.stringify(record), 'EX', this.options.ttlSeconds);
    } catch (err) {
      // The key stays "pending", which still blocks duplicates.
      this.logger.warn({ err: (err as Error).message }, 'Could not store idempotent response');
    }
  }

  async release(key: string): Promise<void> {
    try {
      await this.redis.del(this.k(key));
    } catch (err) {
      this.logger.warn({ err: (err as Error).message }, 'Could not release idempotency key');
    }
  }

  private k(key: string): string {
    return this.options.prefix + key;
  }
}
