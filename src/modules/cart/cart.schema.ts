import { z } from 'zod';

export const MAX_LINE_QUANTITY = 99;

const quantity = z.number().int().min(1).max(MAX_LINE_QUANTITY);

/** Only product and quantity: price always comes from the product, never the client. */
export const addCartItemBody = z.strictObject({
  productId: z.uuid(),
  quantity: quantity.default(1),
});

export const updateCartItemBody = z.strictObject({ quantity });

export type AddCartItemBody = z.infer<typeof addCartItemBody>;
export type UpdateCartItemBody = z.infer<typeof updateCartItemBody>;
