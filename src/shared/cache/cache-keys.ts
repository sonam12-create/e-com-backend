import { createHash } from 'node:crypto';
import type { CacheService } from './cache.service.js';

/** Namespaces whose version is embedded in list keys: bumping one invalidates every list. */
export const CacheNamespace = {
  PRODUCTS: 'products',
  CATEGORIES: 'categories',
} as const;

/** Stable short hash of validated query params (key order and undefined values ignored). */
const hashQuery = (query: object): string => {
  const sorted = Object.entries(query)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex').slice(0, 32);
};

export const cacheKeys = {
  product: (id: string) => `product:${id}`,
  /** Every product detail key starts with this (used when a category is renamed). */
  productPrefix: 'product:',
  productList: (version: number, query: object) => `products:v${version}:${hashQuery(query)}`,
  category: (id: string) => `category:${id}`,
  categoryList: (version: number, query: object) => `categories:v${version}:${hashQuery(query)}`,
};

/** Call after any write that changes product data or stock (never inside a DB transaction). */
export async function invalidateProducts(cache: CacheService, productIds: string[]): Promise<void> {
  await cache.del(...[...new Set(productIds)].map(cacheKeys.product));
  await cache.bumpVersion(CacheNamespace.PRODUCTS);
}
