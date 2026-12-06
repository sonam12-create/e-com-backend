/**
 * Cache-aside abstraction. Services depend on this interface only, never on Redis.
 *
 * Every method fails open: if the backing store is unavailable, reads behave as a miss,
 * writes and deletes are skipped, and `wrap` simply calls the loader.
 */
export interface CacheService {
  get<T>(key: string): Promise<T | undefined>;
  /** `ttlSeconds` defaults to the configured TTL; a small random jitter is always added. */
  set(key: string, value: unknown, ttlSeconds?: number): Promise<void>;
  del(...keys: string[]): Promise<void>;
  /** Deletes every key starting with `prefix` (incremental SCAN, never KEYS). */
  delByPrefix(prefix: string): Promise<void>;
  /**
   * Returns the cached value or loads, stores and returns it. Concurrent misses on the same
   * key are collapsed: one caller rebuilds while the others briefly wait for its result.
   * `undefined` and `null` results are not cached.
   */
  wrap<T>(key: string, loader: () => Promise<T>, ttlSeconds?: number): Promise<T>;
  /** Current version of a namespace; embed it in keys so a bump invalidates them all. */
  version(namespace: string): Promise<number>;
  bumpVersion(...namespaces: string[]): Promise<void>;
}
