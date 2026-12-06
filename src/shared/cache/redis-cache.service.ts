import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { CacheService } from './cache.service.js';

export interface RedisCacheOptions {
  /** Prefix for every key, e.g. "cache:". */
  prefix: string;
  defaultTtlSeconds: number;
  /** Up to this fraction of the TTL is added at random so keys do not expire together. */
  jitterRatio?: number;
  /** How long a rebuild lock is held at most. */
  lockTtlMs?: number;
  /** How long a caller waits for another caller's rebuild before loading itself. */
  lockWaitMs?: number;
}

/** Deletes the lock only if we still own it (it may have expired and been re-taken). */
const RELEASE_LOCK = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;

const SCAN_BATCH = 200;
const POLL_MS = 25;

export class RedisCacheService implements CacheService {
  private readonly jitterRatio: number;
  private readonly lockTtlMs: number;
  private readonly lockWaitMs: number;

  constructor(
    private readonly redis: Redis,
    private readonly logger: Logger,
    private readonly options: RedisCacheOptions,
  ) {
    this.jitterRatio = options.jitterRatio ?? 0.1;
    this.lockTtlMs = options.lockTtlMs ?? 5_000;
    this.lockWaitMs = options.lockWaitMs ?? 1_000;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const raw = await this.safely('get', () => this.redis.get(this.k(key)));
    return raw == null ? undefined : (JSON.parse(raw) as T);
  }

  async set(key: string, value: unknown, ttlSeconds = this.options.defaultTtlSeconds) {
    const ttl = ttlSeconds + Math.floor(Math.random() * ttlSeconds * this.jitterRatio);
    await this.safely('set', () => this.redis.set(this.k(key), JSON.stringify(value), 'EX', ttl));
  }

  async del(...keys: string[]) {
    if (keys.length === 0) return;
    await this.safely('del', () => this.redis.del(...keys.map((key) => this.k(key))));
  }

  async delByPrefix(prefix: string) {
    await this.safely('delByPrefix', async () => {
      let cursor = '0';
      do {
        const [next, keys] = await this.redis.scan(
          cursor,
          'MATCH',
          `${this.escapeGlob(this.k(prefix))}*`,
          'COUNT',
          SCAN_BATCH,
        );
        if (keys.length) await this.redis.unlink(...keys);
        cursor = next;
      } while (cursor !== '0');
    });
  }

  async wrap<T>(key: string, loader: () => Promise<T>, ttlSeconds?: number): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== undefined) return cached;

    // Stampede protection: only the lock holder rebuilds; the rest wait briefly for it.
    const lockKey = this.k(`lock:${key}`);
    const token = randomUUID();
    const acquired = await this.safely('lock', () =>
      this.redis.set(lockKey, token, 'PX', this.lockTtlMs, 'NX'),
    );

    if (acquired === 'OK') {
      try {
        const value = await loader();
        if (value != null) await this.set(key, value, ttlSeconds);
        return value;
      } finally {
        await this.safely('unlock', () => this.redis.eval(RELEASE_LOCK, 1, lockKey, token));
      }
    }

    // `undefined` means Redis is down: skip waiting and go straight to the source.
    if (acquired !== undefined) {
      for (let waited = 0; waited < this.lockWaitMs; waited += POLL_MS) {
        await sleep(POLL_MS);
        const value = await this.get<T>(key);
        if (value !== undefined) return value;
      }
    }
    return loader();
  }

  async version(namespace: string): Promise<number> {
    const raw = await this.safely('version', () => this.redis.get(this.k(`ver:${namespace}`)));
    return raw == null ? 0 : Number(raw);
  }

  async bumpVersion(...namespaces: string[]) {
    if (namespaces.length === 0) return;
    await this.safely('bumpVersion', () => {
      const tx = this.redis.multi();
      for (const ns of namespaces) tx.incr(this.k(`ver:${ns}`));
      return tx.exec();
    });
  }

  private k(key: string): string {
    return this.options.prefix + key;
  }

  private escapeGlob(value: string): string {
    return value.replace(/[*?[\]\\]/g, '\\$&');
  }

  /** Fail open: a Redis error is logged and treated as "no result". */
  private async safely<T>(op: string, fn: () => Promise<T>): Promise<T | undefined> {
    try {
      return await fn();
    } catch (err) {
      this.logger.warn({ op, err: (err as Error).message }, 'Cache unavailable, failing open');
      return undefined;
    }
  }
}
