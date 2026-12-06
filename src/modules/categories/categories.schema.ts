import { z } from 'zod';
import { paginationQuery } from '../../shared/pagination.js';
import { NON_EMPTY_MESSAGE, nonEmpty } from '../../shared/schemas.js';

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens');

export const listCategoriesQuery = paginationQuery.extend({
  search: z.string().trim().min(1).max(100).optional(),
});

export const createCategoryBody = z.strictObject({
  name: z.string().trim().min(1).max(100),
  /** Optional: derived from the name when omitted. */
  slug: slug.optional(),
});

export const updateCategoryBody = z
  .strictObject({ name: z.string().trim().min(1).max(100).optional(), slug: slug.optional() })
  .refine(nonEmpty, NON_EMPTY_MESSAGE);

export type ListCategoriesQuery = z.infer<typeof listCategoriesQuery>;
export type CreateCategoryBody = z.infer<typeof createCategoryBody>;
export type UpdateCategoryBody = z.infer<typeof updateCategoryBody>;

export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}
