import { User } from './user.entity.js';
import { Role } from './role.entity.js';
import { UserRole } from './user-role.entity.js';
import { Address } from './address.entity.js';
import { RefreshToken } from './refresh-token.entity.js';
import { Category } from './category.entity.js';
import { Product } from './product.entity.js';
import { Cart } from './cart.entity.js';
import { CartItem } from './cart-item.entity.js';
import { Order } from './order.entity.js';
import { OrderItem } from './order-item.entity.js';
export { ShippingAddress } from './shipping-address.embedded.js';

export {
  User,
  Role,
  UserRole,
  Address,
  RefreshToken,
  Category,
  Product,
  Cart,
  CartItem,
  Order,
  OrderItem,
};

/** Explicit list (no globs): works the same under tsx, compiled JS and Jest ESM. */
export const entities = [
  User,
  Role,
  UserRole,
  Address,
  RefreshToken,
  Category,
  Product,
  Cart,
  CartItem,
  Order,
  OrderItem,
];
