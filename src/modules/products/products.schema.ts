import { z } from 'zod';
import { moneyInput, toCents } from '../../shared/money.js';
import { paginationQuery } from '../../shared/pagination.js';
import { NON_EMPTY_MESSAGE, nonEmpty } from '../../shared/schemas.js';

export const PRODUCT_SORTS = ['newest', 'price_asc', 'price_desc', 'name'] as const;

export const listProductsQuery = paginationQuery
  .extend({
    categoryId: z.uuid().optional(),
    sellerId: z.uuid().optional(),
    minPrice: moneyInput.optional(),
    maxPrice: moneyInput.optional(),
    search: z.string().trim().min(1).max(100).optional(),
    sort: z.enum(PRODUCT_SORTS).default('newest'),
  })
  .refine((q) => !q.minPrice || !q.maxPrice || toCents(q.minPrice) <= toCents(q.maxPrice), {
    path: ['minPrice'],
    message: 'minPrice must not exceed maxPrice',
  });

const stock = z.number().int().min(0).max(1_000_000);

/** sellerId is never accepted from the client: it is the authenticated seller. */
export const createProductBody = z.strictObject({
  categoryId: z.uuid(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).default(''),
  price: moneyInput,
  stock,
  isActive: z.boolean().default(true),
});

export const updateProductBody = z
  .strictObject({
    categoryId: z.uuid().optional(),
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(5000).optional(),
    price: moneyInput.optional(),
    stock: stock.optional(),
    isActive: z.boolean().optional(),
  })
  .refine(nonEmpty, NON_EMPTY_MESSAGE);

export type ListProductsQuery = z.infer<typeof listProductsQuery>;
export type CreateProductBody = z.infer<typeof createProductBody>;
export type UpdateProductBody = z.infer<typeof updateProductBody>;
