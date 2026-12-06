/** Names of the rows seeded into the `roles` table. A user can hold several roles. */
export const RoleName = {
  CUSTOMER: 'customer',
  SELLER: 'seller',
  ADMIN: 'admin',
} as const;
export type RoleName = (typeof RoleName)[keyof typeof RoleName];
export const ROLE_NAMES = Object.values(RoleName);

export const OrderStatus = {
  PENDING: 'pending',
  PAID: 'paid',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];
export const ORDER_STATUSES = Object.values(OrderStatus);

export const BCRYPT_ROUNDS = 12;
