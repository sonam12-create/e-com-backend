import { z } from 'zod';

export const MAX_PAGE_SIZE = 50;

/** `?page=&limit=` for every list endpoint (limit capped at 50). */
export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});

export type PageQuery = z.infer<typeof paginationQuery>;

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number };
}

export function paginate<T>(data: T[], total: number, { page, limit }: PageQuery): Paginated<T> {
  return { data, meta: { page, limit, total } };
}

export const skipFor = ({ page, limit }: PageQuery): number => (page - 1) * limit;
