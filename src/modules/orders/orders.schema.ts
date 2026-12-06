import { z } from 'zod';
import { ORDER_STATUSES, OrderStatus } from '../../shared/constants.js';
import { paginationQuery } from '../../shared/pagination.js';

/** No prices, totals or userId from the client: all derived server-side. */
export const createOrderBody = z.strictObject({
  /** Saved address to ship to; defaults to the user's default address. */
  addressId: z.uuid().optional(),
});

/** Client-chosen retry key for POST /orders, e.g. a UUID. */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const idempotencyKey = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,128}$/, 'must be 8-128 characters of A-Z, a-z, 0-9, _ or -');

export const listOrdersQuery = paginationQuery.extend({
  status: z.enum(ORDER_STATUSES).optional(),
});

/** Forward-only fulfilment statuses. Cancelling has its own endpoint. */
export const updateOrderStatusBody = z.strictObject({
  status: z.enum([OrderStatus.PAID, OrderStatus.SHIPPED, OrderStatus.DELIVERED]),
});

export type CreateOrderBody = z.infer<typeof createOrderBody>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuery>;
export type UpdateOrderStatusBody = z.infer<typeof updateOrderStatusBody>;
